/**
 * Test fixtures for matching / scoring / API tests (not a test file itself).
 * Deliberately independent of data/seed/*.json, which other agents replace.
 */
import { MemoryRepository, type SeedData } from "@/lib/repo/memory";
import type { AnswerCandidate } from "@/lib/matching";
import { normalize } from "@/lib/normalize";
import type { Entity, EntityKind } from "@/lib/types";

type E = [id: string, name: string, popularity: number, aliases?: string[]];

const PLAYERS: E[] = [
  ["player:luis-figo", "Luís Figo", 3200, ["Figo"]],
  ["player:ronaldo-nazario", "Ronaldo Nazário", 9100, ["Ronaldo", "R9", "Ronaldo Luís Nazário de Lima"]],
  ["player:cristiano-ronaldo", "Cristiano Ronaldo", 20000, ["Ronaldo", "CR7"]],
  ["player:michael-laudrup", "Michael Laudrup", 1400, ["Laudrup"]],
  ["player:brian-laudrup", "Brian Laudrup", 600, ["Laudrup"]],
  ["player:luis-enrique", "Luis Enrique", 2100, ["Luis Enrique Martínez"]],
  ["player:gheorghe-hagi", "Gheorghe Hagi", 1300, ["Hagi"]],
  ["player:samuel-etoo", "Samuel Eto'o", 2500, []],
  ["player:robin-van-persie", "Robin van Persie", 2600, []],
  ["player:kaka", "Kaká", 5000, []],
  ["player:harry-kane", "Harry Kane", 7000, ["Kane"]],
  ["player:diego-costa", "Diego Costa", 1800, []],
  ["player:douglas-costa", "Douglas Costa", 1200, ["Costa"]],
  ["player:bojan-krkic", "Bojan Krkić", 400, ["Bojan"]],
  ["player:kylian-mbappe", "Kylian Mbappé", 15000, ["Mbappe"]],
  ["player:martin-odegaard", "Martin Ødegaard", 3000, []],
  ["player:ronaldinho", "Ronaldinho", 8000, ["Ronaldinho Gaúcho", "R10"]],
  ["player:javier-saviola", "Javier Saviola", 700, ["Saviola", "El Conejo"]],
  ["player:robert-lewandowski", "Robert Lewandowski", 9000, ["Lewy"]],
];

const COUNTRIES: E[] = [
  ["country:brazil", "Brazil", 8000, ["Brasil"]],
  ["country:germany", "Germany", 6500, ["West Germany"]],
  ["country:italy", "Italy", 5200, []],
  ["country:argentina", "Argentina", 7800, []],
  ["country:france", "France", 6000, []],
  ["country:uruguay", "Uruguay", 900, []],
  ["country:england", "England", 4000, []],
  ["country:spain", "Spain", 5000, []],
  ["country:netherlands", "Netherlands", 3000, ["Holland"]],
];

const kindOf = (id: string) => id.split(":")[0] as EntityKind;

export function fixtureSeed(): SeedData {
  const all = [...PLAYERS, ...COUNTRIES];
  const barcaReal = [
    "player:luis-figo",
    "player:ronaldo-nazario",
    "player:michael-laudrup",
    "player:luis-enrique",
    "player:gheorghe-hagi",
    "player:samuel-etoo",
    "player:javier-saviola",
    "player:diego-costa",
  ];
  const wcWinners = [
    "country:brazil",
    "country:germany",
    "country:italy",
    "country:argentina",
    "country:france",
    "country:uruguay",
    "country:england",
    "country:spain",
  ];
  return {
    entities: all.map(([id, canonicalName, popularity]) => ({
      id,
      kind: kindOf(id),
      canonicalName,
      wikidataId: null,
      popularity,
    })),
    aliases: all.flatMap(([entityId, , , aliases = []]) => aliases.map((alias) => ({ entityId, alias }))),
    prompts: [
      { id: "barca-real", text: "Name a player who played for both Barcelona and Real Madrid", category: "club-overlap", difficulty: 2 },
      { id: "wc-winners", text: "Name a country that has won the men's World Cup", category: "world-cup", difficulty: 1 },
    ],
    promptAnswers: [
      ...barcaReal.map((entityId) => ({ promptId: "barca-real", entityId })),
      ...wcWinners.map((entityId) => ({ promptId: "wc-winners", entityId })),
    ],
    schedule: [
      { date: "2027-01-01", position: 1, promptId: "barca-real" },
      { date: "2027-01-01", position: 2, promptId: "wc-winners" },
      { date: "2027-01-02", position: 1, promptId: "wc-winners" },
    ],
  };
}

export const makeRepo = () => new MemoryRepository(fixtureSeed(), { scheduleFallback: false });

/** Build matcher candidates directly from (id, name, aliases) tuples. */
export function candidates(
  list: Array<[id: string, name: string, aliases?: string[], popularity?: number]>,
): AnswerCandidate[] {
  return list.map(([id, name, aliases = [], popularity = 0]) => {
    const entity: Entity = {
      id,
      kind: kindOf(id),
      canonicalName: name,
      normalizedName: normalize(name),
      wikidataId: null,
      popularity,
    };
    return {
      entity,
      aliases: aliases.map((alias) => ({ entityId: id, alias, normalizedAlias: normalize(alias) })),
    };
  });
}

/** Candidates for a prompt id from the fixture seed. */
export function seedCandidates(promptId: string): AnswerCandidate[] {
  const seed = fixtureSeed();
  const ids = new Set(seed.promptAnswers.filter((a) => a.promptId === promptId).map((a) => a.entityId));
  return candidates(
    seed.entities
      .filter((e) => ids.has(e.id))
      .map((e) => [
        e.id,
        e.canonicalName,
        seed.aliases.filter((a) => a.entityId === e.id).map((a) => a.alias),
        e.popularity,
      ]),
  );
}
