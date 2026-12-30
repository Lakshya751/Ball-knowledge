/**
 * PostgresRepository against a recording fake of the supabase-js query
 * builder (no live database). Verifies query shapes, pagination, chunking,
 * row mapping and constraint handling.
 */
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  chunk,
  fetchAll,
  IN_CHUNK,
  mapPlay,
  PAGE_SIZE,
  PostgresRepository,
  toIso,
} from "@/lib/repo/postgres";
import { recomputeDay } from "@/lib/game/service";

interface Call {
  table: string;
  ops: Array<[string, unknown[]]>;
}
type Reply = { data: unknown; error: { message: string; code?: string } | null };

/** Fake client: every builder method is recorded; awaiting asks `respond`. */
function fakeClient(respond: (call: Call) => Reply) {
  const calls: Call[] = [];
  const builder = (call: Call): unknown =>
    new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === "then") {
            return (ok: (v: Reply) => unknown, fail: (e: unknown) => unknown) =>
              Promise.resolve()
                .then(() => respond(call))
                .then(ok, fail);
          }
          return (...args: unknown[]) => {
            call.ops.push([prop, args]);
            return builder(call);
          };
        },
      },
    );
  const client = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      return builder(call);
    },
    rpc(name: string, args?: unknown) {
      const call: Call = { table: `rpc:${name}`, ops: [["rpc", [args]]] };
      calls.push(call);
      return builder(call);
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const op = (call: Call, name: string) => call.ops.find(([n]) => n === name)?.[1];
const repoWith = (respond: (call: Call) => Reply) => {
  const fake = fakeClient(respond);
  return { repo: new PostgresRepository({ url: "http://x", serviceRoleKey: "k" }, fake.client), calls: fake.calls };
};
const ok = (data: unknown): Reply => ({ data, error: null });

describe("postgres helpers", () => {
  it("chunk and toIso", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(toIso("2027-01-01T10:00:00.123456+00:00")).toBe("2027-01-01T10:00:00.123Z");
  });

  it("fetchAll pages until a short page", async () => {
    const pages: Array<[number, number]> = [];
    const rows = await fetchAll(
      async (from, to) => {
        pages.push([from, to]);
        const n = from === 0 ? 3 : 1;
        return { data: Array.from({ length: n }, (_, i) => from + i), error: null };
      },
      "test",
      3,
    );
    expect(pages).toEqual([
      [0, 2],
      [3, 5],
    ]);
    expect(rows).toEqual([0, 1, 2, 3]);
  });

  it("maps rows to domain objects", () => {
    expect(
      mapPlay({
        id: "p",
        device_id: "d",
        date: "2027-01-01",
        started_at: "2027-01-01T00:00:00+00:00",
        finished_at: null,
        total_score: null,
      }),
    ).toEqual({ id: "p", deviceId: "d", date: "2027-01-01", startedAt: "2027-01-01T00:00:00.000Z", finishedAt: null, totalScore: null });
  });
});

describe("PostgresRepository", () => {
  it("chunks large id lists and preserves input order", async () => {
    const ids = Array.from({ length: IN_CHUNK * 2 + 5 }, (_, i) => `player:p${i}`);
    const { repo, calls } = repoWith((call) => {
      const part = op(call, "in")![1] as string[];
      return ok(
        part.map((id) => ({ id, kind: "player", canonical_name: id, normalized_name: id, wikidata_id: null, popularity: "12.5" })),
      );
    });
    const entities = await repo.getEntities([...ids].reverse());
    expect(calls).toHaveLength(3);
    expect(entities[0].id).toBe(ids[ids.length - 1]);
    expect(entities[0].popularity).toBe(12.5);
  });

  it("paginates prompt answers", async () => {
    const { repo, calls } = repoWith((call) => {
      const [from] = op(call, "range") as [number, number];
      const n = from === 0 ? PAGE_SIZE : 7;
      return ok(Array.from({ length: n }, (_, i) => ({ prompt_id: "q", entity_id: `e${from + i}`, prior_weight: "2" })));
    });
    const answers = await repo.getPromptAnswers("q");
    expect(answers).toHaveLength(PAGE_SIZE + 7);
    expect(answers[0]).toEqual({ promptId: "q", entityId: "e0", priorWeight: 2 });
    expect(calls).toHaveLength(2);
    expect(op(calls[0], "eq")).toEqual(["prompt_id", "q"]);
  });

  it("getOrCreatePlay inserts-if-absent on (device_id, date) then reads", async () => {
    const row = { id: "11111111-1111-1111-1111-111111111111", device_id: "dev", date: "2027-01-01", started_at: "2027-01-01T00:00:00+00:00", finished_at: null, total_score: null };
    const { repo, calls } = repoWith((call) => (op(call, "upsert") ? ok(null) : ok(row)));
    const play = await repo.getOrCreatePlay("dev", "2027-01-01");
    expect(play.id).toBe(row.id);
    expect(op(calls[0], "upsert")).toEqual([
      { device_id: "dev", date: "2027-01-01" },
      { onConflict: "device_id,date", ignoreDuplicates: true },
    ]);
  });

  it("getPlay treats a malformed uuid as not found without querying", async () => {
    const { repo, calls } = repoWith(() => ok(null));
    expect(await repo.getPlay("not-a-uuid")).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("startPrompt is insert-if-absent and returns the stored start", async () => {
    const { repo, calls } = repoWith((call) =>
      op(call, "upsert") ? ok(null) : ok({ started_at: "2027-01-01T10:00:00+00:00" }),
    );
    expect(await repo.startPrompt("p", "q", "2027-01-01T10:00:05.000Z")).toBe("2027-01-01T10:00:00.000Z");
    expect(op(calls[0], "upsert")?.[1]).toEqual({ onConflict: "play_id,prompt_id", ignoreDuplicates: true });
  });

  it("maps the one-correct-per-prompt unique violation", async () => {
    const { repo } = repoWith(() => ({ data: null, error: { message: "duplicate key", code: "23505" } }));
    await expect(
      repo.addSubmission({ playId: "p", promptId: "q", rawInput: "x", entityId: "e", isCorrect: true, points: 1, tier: "tap-in", msElapsed: 1 }),
    ).rejects.toThrow(/already has a correct submission/);
  });

  it("surfaces other errors", async () => {
    const { repo } = repoWith(() => ({ data: null, error: { message: "boom" } }));
    await expect(repo.getSchedule("2027-01-01")).rejects.toThrow(/getSchedule failed: boom/);
  });

  it("finishPlay sets the total, and finished_at only if unset", async () => {
    const row = { id: "11111111-1111-1111-1111-111111111111", device_id: "d", date: "2027-01-01", started_at: "2027-01-01T00:00:00Z", finished_at: "2027-01-01T01:00:00Z", total_score: 50 };
    const { repo, calls } = repoWith((call) => (op(call, "update") ? ok(null) : ok(row)));
    const play = await repo.finishPlay(row.id, 50, "2027-01-01T02:00:00.000Z");
    expect(play.totalScore).toBe(50);
    expect(op(calls[0], "update")).toEqual([{ total_score: 50 }]);
    expect(op(calls[1], "update")).toEqual([{ finished_at: "2027-01-01T02:00:00.000Z" }]);
    expect(op(calls[1], "is")).toEqual(["finished_at", null]);
  });

  it("reads live counts from answer_tallies", async () => {
    const { repo, calls } = repoWith(() => ok([{ prompt_id: "q", entity_id: "e", count: "3" }]));
    expect(await repo.getAnswerCounts("q")).toEqual([{ promptId: "q", entityId: "e", count: 3 }]);
    expect(calls[0].table).toBe("answer_tallies");
  });

  it("finds entities by normalized name across entities and aliases", async () => {
    const { repo } = repoWith((call) =>
      ok(call.table === "entities" ? [{ id: "player:a" }] : [{ entity_id: "player:a" }, { entity_id: "player:b" }]),
    );
    expect(await repo.findEntityIdsByName("ronaldo")).toEqual(["player:a", "player:b"]);
  });

  it("recomputeDay uses the bulk finalize RPC", async () => {
    const { repo, calls } = repoWith((call) => {
      switch (call.table) {
        case "rpc:refresh_answer_counts":
          return ok(null);
        case "rpc:finalize_day":
          return ok(42);
        case "daily_schedule":
          return ok([{ date: "2027-01-01", position: 1, prompt_id: "q" }]);
        case "prompts":
          return ok({ id: "q", text: "?", category: "c", difficulty: 1, created_at: "2027-01-01T00:00:00Z" });
        case "prompt_answers":
          return ok([{ prompt_id: "q", entity_id: "e", prior_weight: 1 }, { prompt_id: "q", entity_id: "f", prior_weight: 1 }]);
        case "entities":
          return ok([
            { id: "e", kind: "player", canonical_name: "E", normalized_name: "e", wikidata_id: null, popularity: 1 },
            { id: "f", kind: "player", canonical_name: "F", normalized_name: "f", wikidata_id: null, popularity: 1 },
          ]);
        case "aliases":
          return ok([]);
        case "answer_tallies":
          return ok([{ prompt_id: "q", entity_id: "e", count: 3 }]);
        default:
          throw new Error(`unexpected ${call.table}`);
      }
    });
    const summary = await recomputeDay(repo, "2027-01-01", new Date("2027-01-02T00:05:00Z"));
    expect(summary).toEqual({ date: "2027-01-01", prompts: 1, scoredAnswers: 1, plays: 42 });
    const rpc = calls.find((c) => c.table === "rpc:finalize_day")!;
    expect(op(rpc, "rpc")).toEqual([
      {
        p_date: "2027-01-01",
        p_scores: [{ promptId: "q", entityId: "e", points: expect.any(Number), tier: expect.any(String) }],
        p_finished_at: "2027-01-02T00:05:00.000Z",
      },
    ]);
    expect(calls.some((c) => c.table === "rpc:refresh_answer_counts")).toBe(true);
  });
});
