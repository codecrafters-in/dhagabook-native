import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";

describe("parseCsv", () => {
  it("reads quoted fields with commas, quotes and newlines", () => {
    expect(parseCsv('a,b\n"S,M,L","say ""hi"""\r\nx,"two\nlines"\n')).toEqual([["a", "b"], ["S,M,L", 'say "hi"'], ["x", "two\nlines"]]);
  });
  it("skips blank lines and keeps empty cells", () => { expect(parseCsv("a,,c\n\n,,\nd,e,f")).toEqual([["a", "", "c"], ["d", "e", "f"]]); });
  it("ignores the invisible mark Excel puts first in a CSV UTF-8 file", () => { expect(parseCsv("\ufeffdesignNo,name\nA,B")).toEqual([["designNo", "name"], ["A", "B"]]); });
  it("reads files where Excel separated the columns with ; or a tab", () => {
    expect(parseCsv("designNo;name;sizes\nA;Cotton;\"44 inch,58 inch\"")).toEqual([["designNo", "name", "sizes"], ["A", "Cotton", "44 inch,58 inch"]]);
    expect(parseCsv("name\tcity\nRaj\tSurat")).toEqual([["name", "city"], ["Raj", "Surat"]]);
  });
});
