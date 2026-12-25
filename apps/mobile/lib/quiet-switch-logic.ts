/** What is wrong with the typed code, before asking the server. The first time a code is made and typed twice. */
export const codeProblem = (o: { hasCode: boolean; change: boolean; code: string; again: string; next: string }): string =>
  !o.hasCode ? (o.code.length < 4 ? "Use at least 4 characters." : o.code !== o.again ? "The two codes do not match." : "")
    : !o.code ? "Enter the code." : o.change && o.next.length < 4 ? "Use at least 4 characters." : "";
