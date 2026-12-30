import { describe, expect, it } from "vitest";
import {
  boundedDamerauLevenshtein,
  buildPromptMatcher,
  matchAnswer,
  maxEdits,
  partialKeys,
  type MatchOutcome,
} from "@/lib/matching";
import { candidates, seedCandidates } from "./api.fixtures";

const barcaReal = buildPromptMatcher(seedCandidates("barca-real"));
const wc = buildPromptMatcher(seedCandidates("wc-winners"));

const id = (o: MatchOutcome) => (o.status === "matched" ? o.entity.id : o.status);

describe("boundedDamerauLevenshtein", () => {
  it.each([
    ["figo", "figo", 0],
    ["figo", "fgio", 1], // transposition
    ["lewandowski", "lewandoski", 1], // deletion
    ["ronaldinho", "ronaldino", 1],
    ["kitten", "sitting", 3],
    ["", "abc", 3],
  ])("%s vs %s = %i", (a, b, d) => {
    expect(boundedDamerauLevenshtein(a, b, 5)).toBe(d);
  });

  it("exits early above the bound", () => {
    expect(boundedDamerauLevenshtein("abcdefgh", "zyxwvuts", 2)).toBe(3);
    expect(boundedDamerauLevenshtein("a", "abcdef", 2)).toBe(3);
  });
});

describe("maxEdits", () => {
  it("is length-aware", () => {
    expect([3, 4, 5, 7, 8, 11, 12, 20].map(maxEdits)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });
});

describe("partialKeys", () => {
  it("indexes trailing name parts but skips particles and tiny keys", () => {
    expect(partialKeys("robin van persie")).toEqual(["van persie", "persie"]);
    expect(partialKeys("samuel eto o")).toEqual(["eto o"]);
    expect(partialKeys("vinicius junior")).toEqual([]);
    expect(partialKeys("kaka")).toEqual([]);
  });
});

describe("exact matching", () => {
  it.each([
    ["Luís Figo", "player:luis-figo", "exact"],
    ["luis figo", "player:luis-figo", "exact"],
    ["  LUIS   FIGO!! ", "player:luis-figo", "exact"],
    ["Figo", "player:luis-figo", "alias"],
    ["R9", "player:ronaldo-nazario", "alias"],
    ["Ronaldo", "player:ronaldo-nazario", "alias"],
    ["El Conejo", "player:javier-saviola", "alias"],
    ["Samuel Eto'o", "player:samuel-etoo", "exact"],
    ["samuel etoo", "player:samuel-etoo", "compact"],
    ["Brasil", "country:brazil", "alias"],
    ["West Germany", "country:germany", "alias"],
  ])("%s -> %s (%s)", (input, entityId, kind) => {
    const o = (entityId.startsWith("country") ? wc : barcaReal).match(input);
    expect(o).toMatchObject({ status: "matched", kind });
    expect(id(o)).toBe(entityId);
  });

  it("handles accents and special letters on both sides", () => {
    const m = buildPromptMatcher(
      candidates([
        ["player:martin-odegaard", "Martin Ødegaard"],
        ["player:kylian-mbappe", "Kylian Mbappé"],
        ["player:jakub-blaszczykowski", "Jakub Błaszczykowski"],
      ]),
    );
    expect(id(m.match("odegaard"))).toBe("player:martin-odegaard");
    expect(id(m.match("Ødegaard"))).toBe("player:martin-odegaard");
    expect(id(m.match("MBAPPE"))).toBe("player:kylian-mbappe");
    expect(id(m.match("blaszczykowski"))).toBe("player:jakub-blaszczykowski");
  });

  it("returns no-match for empty or punctuation-only input", () => {
    expect(barcaReal.match("").status).toBe("no-match");
    expect(barcaReal.match("?!.").status).toBe("no-match");
  });
});

describe("surname / partial matching within the answer set", () => {
  it("matches a bare surname", () => {
    expect(id(barcaReal.match("Enrique"))).toBe("player:luis-enrique");
    expect(id(barcaReal.match("Saviola"))).toBe("player:javier-saviola");
  });

  it("restricts a globally ambiguous surname to the prompt's answers", () => {
    // "Laudrup" is both Michael and Brian, but only Michael is in this set.
    expect(id(barcaReal.match("Laudrup"))).toBe("player:michael-laudrup");
    // "Costa" is a global alias of Douglas Costa, but Diego Costa is the answer here.
    expect(id(barcaReal.match("Costa"))).toBe("player:diego-costa");
  });

  it("matches multi-word surnames and initials", () => {
    const m = buildPromptMatcher(candidates([["player:robin-van-persie", "Robin van Persie"]]));
    expect(id(m.match("van Persie"))).toBe("player:robin-van-persie");
    expect(id(m.match("Persie"))).toBe("player:robin-van-persie");
    expect(id(m.match("vanpersie"))).toBe("player:robin-van-persie");
    expect(id(m.match("R. van Persie"))).toBe("player:robin-van-persie");
    expect(m.matchExact("X van Persie").status).toBe("no-match");
  });

  it("does not use partial keys of long aliases", () => {
    // "Ronaldo Luís Nazário de Lima" must not make "Lima" an answer.
    expect(barcaReal.match("Lima").status).toBe("no-match");
  });

  it("does not match a first name alone", () => {
    expect(barcaReal.match("Luis").status).toBe("no-match");
    expect(barcaReal.match("Samuel").status).toBe("no-match");
  });
});

describe("ambiguity", () => {
  const both = buildPromptMatcher(
    candidates([
      ["player:michael-laudrup", "Michael Laudrup", ["Laudrup"], 1400],
      ["player:brian-laudrup", "Brian Laudrup", ["Laudrup"], 600],
      ["player:ronaldo-nazario", "Ronaldo Nazário", ["Ronaldo", "R9"], 9100],
      ["player:cristiano-ronaldo", "Cristiano Ronaldo", ["Ronaldo", "CR7"], 20000],
    ]),
  );

  it("returns ambiguous when two answers share an alias", () => {
    const o = both.match("Laudrup");
    expect(o.status).toBe("ambiguous");
    if (o.status === "ambiguous") {
      expect(o.entities.map((e) => e.id).sort()).toEqual([
        "player:brian-laudrup",
        "player:michael-laudrup",
      ]);
    }
    expect(both.match("Ronaldo").status).toBe("ambiguous");
  });

  it("disambiguates with more specific input", () => {
    expect(id(both.match("Brian Laudrup"))).toBe("player:brian-laudrup");
    expect(id(both.match("M Laudrup"))).toBe("player:michael-laudrup");
    expect(id(both.match("C. Ronaldo"))).toBe("player:cristiano-ronaldo");
    expect(id(both.match("CR7"))).toBe("player:cristiano-ronaldo");
  });

  it("prefers a canonical-name match over an alias of another answer", () => {
    const m = buildPromptMatcher(
      candidates([
        ["player:ronaldinho", "Ronaldinho", ["Ronaldinho Gaúcho"]],
        ["player:other", "Ronaldo de Assis Moreira", ["Ronaldinho"]],
      ]),
    );
    expect(id(m.match("Ronaldinho"))).toBe("player:ronaldinho");
  });

  it("prefers an exact alias over a surname of another answer", () => {
    expect(id(barcaReal.match("Ronaldo"))).toBe("player:ronaldo-nazario");
  });

  it("returns ambiguous on a fuzzy tie", () => {
    const m = buildPromptMatcher(
      candidates([
        ["player:a", "Marco Silvan"],
        ["player:b", "Marco Silvas"],
      ]),
    );
    expect(m.match("Marco Silva").status).toBe("ambiguous");
  });
});

describe("fuzzy matching", () => {
  it.each([
    ["Figoo", "player:luis-figo"],
    ["Luis Fgio", "player:luis-figo"],
    ["Saviolla", "player:javier-saviola"],
    ["Gheorge Hagi", "player:gheorghe-hagi"],
    ["Ronaldo Nazaro", "player:ronaldo-nazario"],
  ])("%s -> %s", (input, entityId) => {
    const o = barcaReal.match(input);
    expect(o.status === "matched" && o.kind).toBe("fuzzy");
    expect(id(o)).toBe(entityId);
  });

  it("fixes longer typos with a larger budget", () => {
    const m = buildPromptMatcher(candidates([["player:robert-lewandowski", "Robert Lewandowski", ["Lewy"]]]));
    expect(id(m.match("lewandoski"))).toBe("player:robert-lewandowski");
    expect(id(m.match("Robert Lewandoswki"))).toBe("player:robert-lewandowski");
    expect(id(m.match("Rober Lewandoski"))).toBe("player:robert-lewandowski");
  });

  it("does not fuzzy-match short names", () => {
    const m = buildPromptMatcher(candidates([["player:kaka", "Kaká"], ["player:pele", "Pelé"]]));
    expect(id(m.match("kaka"))).toBe("player:kaka");
    expect(m.match("kane").status).toBe("no-match");
    expect(m.match("kak").status).toBe("no-match");
    expect(m.match("pepe").status).toBe("no-match");
    expect(barcaReal.match("Figa").status).toBe("no-match"); // 4 letters: exact only
  });

  it("requires the first letter to match on short-ish names", () => {
    expect(barcaReal.match("Higo").status).toBe("no-match");
    expect(wc.match("Ftaly").status).toBe("no-match");
    expect(id(wc.match("Itlay"))).toBe("country:italy");
  });

  it("rejects unrelated input", () => {
    expect(barcaReal.match("Lionel Messi").status).toBe("no-match");
    expect(wc.match("Narnia").status).toBe("no-match");
    expect(wc.match("Portugal").status).toBe("no-match");
  });

  it("scores fuzzy matches below 1", () => {
    const o = barcaReal.match("Saviolla");
    expect(o.status === "matched" && o.score).toBeLessThan(1);
    expect(o.status === "matched" && o.score).toBeGreaterThan(0.8);
  });
});

describe("phases", () => {
  it("matchExact never fuzzes; matchFuzzy is the fuzzy step only", () => {
    expect(barcaReal.matchExact("Saviolla").status).toBe("no-match");
    expect(id(barcaReal.matchFuzzy("Saviolla"))).toBe("player:javier-saviola");
    expect(barcaReal.has("player:luis-figo")).toBe(true);
    expect(barcaReal.has("player:kaka")).toBe(false);
  });
});

describe("matchAnswer (one-shot helper)", () => {
  it("returns the match or null for none/ambiguous", () => {
    const c = seedCandidates("barca-real");
    expect(matchAnswer("figo", c)?.entity.id).toBe("player:luis-figo");
    expect(matchAnswer("messi", c)).toBeNull();
    const amb = candidates([
      ["player:a", "Brian Laudrup", ["Laudrup"]],
      ["player:b", "Michael Laudrup", ["Laudrup"]],
    ]);
    expect(matchAnswer("laudrup", amb)).toBeNull();
  });
});

describe("performance", () => {
  it("builds once and matches quickly against a large answer set", () => {
    const big = candidates(
      Array.from({ length: 20000 }, (_, i): [string, string, string[]] => [
        `player:p${i}`,
        `Player${i.toString(36)} Surname${(i * 7919).toString(36)}`,
        [`Nick${i.toString(36)}`],
      ]),
    );
    big.push(...candidates([["player:luis-figo", "Luís Figo", ["Figo"]]]));
    const t0 = performance.now();
    const m = buildPromptMatcher(big);
    const built = performance.now() - t0;
    const t1 = performance.now();
    for (let i = 0; i < 50; i++) {
      expect(id(m.match("figo"))).toBe("player:luis-figo");
      m.match("lewandoski zzz"); // fuzzy path, no match
    }
    const perQuery = (performance.now() - t1) / 100;
    expect(built).toBeLessThan(3000);
    expect(perQuery).toBeLessThan(50);
  });
});
