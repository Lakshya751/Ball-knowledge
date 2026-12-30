// Integrity checks for data/seed/*.json (format: docs/DATA_FORMAT.md).
// Data + Question agents: keep these green.
import { describe, expect, it } from "vitest";
import { loadSeed } from "@/lib/repo/memory";
import { normalize } from "@/lib/normalize";

const seed = loadSeed();
const KINDS = new Set(["player", "club", "country", "competition", "manager"]);

describe("seed data", () => {
  const entityIds = new Set(seed.entities.map((e) => e.id));
  const promptIds = new Set(seed.prompts.map((p) => p.id));

  it("entities have unique ids, valid kinds, non-negative popularity", () => {
    expect(entityIds.size).toBe(seed.entities.length);
    for (const e of seed.entities) {
      expect(KINDS.has(e.kind), e.id).toBe(true);
      expect(e.canonicalName.trim(), e.id).not.toBe("");
      expect(e.popularity ?? 0, e.id).toBeGreaterThanOrEqual(0);
    }
  });

  it("aliases reference known entities and are unique per entity", () => {
    const seen = new Set<string>();
    for (const a of seed.aliases) {
      expect(entityIds.has(a.entityId), a.entityId).toBe(true);
      const key = `${a.entityId}|${normalize(a.alias)}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
    }
  });

  it("prompts have unique ids and difficulty 1..5", () => {
    expect(promptIds.size).toBe(seed.prompts.length);
    for (const p of seed.prompts) {
      expect(p.difficulty).toBeGreaterThanOrEqual(1);
      expect(p.difficulty).toBeLessThanOrEqual(5);
    }
  });

  it("prompt answers reference known prompts/entities, no duplicates, every prompt has answers", () => {
    const seen = new Set<string>();
    for (const pa of seed.promptAnswers) {
      expect(promptIds.has(pa.promptId), pa.promptId).toBe(true);
      expect(entityIds.has(pa.entityId), pa.entityId).toBe(true);
      const key = `${pa.promptId}|${pa.entityId}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
    }
    for (const id of promptIds) {
      expect(seed.promptAnswers.some((pa) => pa.promptId === id), id).toBe(true);
    }
  });

  it("schedule: valid dates, positions 1..7 unique per date, known prompts, no repeats per date", () => {
    const slots = new Set<string>();
    const perDate = new Set<string>();
    for (const s of seed.schedule) {
      expect(s.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(s.position).toBeGreaterThanOrEqual(1);
      expect(s.position).toBeLessThanOrEqual(7);
      expect(promptIds.has(s.promptId), s.promptId).toBe(true);
      const slot = `${s.date}|${s.position}`;
      const dp = `${s.date}|${s.promptId}`;
      expect(slots.has(slot), slot).toBe(false);
      expect(perDate.has(dp), dp).toBe(false);
      slots.add(slot);
      perDate.add(dp);
    }
  });
});
