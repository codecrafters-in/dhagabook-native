import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";

describe("parseCsv", () => {
  it("reads quoted fields with commas, quotes and newlines", () => {
    expect(parseCsv('a,b\n"S,M,L","say ""hi"""\r\nx,"two\nlines"\n')).toEqual([["a", "b"], ["S,M,L", 'say "hi"'], ["x", "two\nlines"]]);
  });
  it("skips blank lines and keeps empty cells", () => { expect(parseCsv("a,,c\n\n,,\nd,e,f")).toEqual([["a", "", "c"], ["d", "e", "f"]]); });
});
