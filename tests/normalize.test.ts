import { describe, expect, it } from "vitest";
import { normalize } from "@/lib/normalize";

describe("normalize", () => {
  it.each([
    ["Mbappé", "mbappe"],
    ["  Luís   FIGO ", "luis figo"],
    ["Eto'o", "eto o"],
    ["Ødegaard", "odegaard"],
    ["Müller", "muller"],
    ["Błaszczykowski", "blaszczykowski"],
    ["Real Madrid C.F.", "real madrid c f"],
    ["Schweinsteiger-Straße", "schweinsteiger strasse"],
    ["", ""],
  ])("%s -> %s", (input, expected) => {
    expect(normalize(input)).toBe(expected);
  });
});
