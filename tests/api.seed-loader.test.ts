import { describe, expect, it } from "vitest";
import { batches, toRows } from "@/scripts/load-seed";
import { fixtureSeed } from "./api.fixtures";

describe("seed loader", () => {
  it("maps seed JSON to table rows with normalized fields", () => {
    const seed = fixtureSeed();
    seed.aliases.push(
      { entityId: "player:luis-figo", alias: "FIGO" }, // duplicate after normalization
      { entityId: "player:luis-figo", alias: "!!!" }, // normalizes to empty
    );
    seed.prompts[0].createdAt = "2026-12-30T00:00:00Z";
    const rows = toRows(seed);
    expect(rows.entities.find((e) => e.id === "player:martin-odegaard")).toMatchObject({
      canonical_name: "Martin Ødegaard",
      normalized_name: "martin odegaard",
      kind: "player",
      wikidata_id: null,
    });
    const figo = rows.aliases.filter((a) => a.entity_id === "player:luis-figo");
    expect(figo).toEqual([{ entity_id: "player:luis-figo", alias: "Figo", normalized_alias: "figo" }]);
    expect(rows.prompts[0]).toHaveProperty("created_at", "2026-12-30T00:00:00Z");
    expect(rows.prompts[1]).not.toHaveProperty("created_at");
    expect(rows.promptAnswers[0]).toEqual({ prompt_id: "barca-real", entity_id: "player:luis-figo", prior_weight: 1 });
    expect(rows.schedule[0]).toEqual({ date: "2027-01-01", position: 1, prompt_id: "barca-real" });
  });

  it("batches large tables", () => {
    const rows = Array.from({ length: 2501 }, (_, i) => i);
    expect(batches(rows).map((b) => b.length)).toEqual([1000, 1000, 501]);
    expect(batches([])).toEqual([]);
  });
});
