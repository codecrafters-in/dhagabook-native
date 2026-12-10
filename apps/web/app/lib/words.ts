const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const below100 = (n: number) => (n < 20 ? ONES[n]! : `${TENS[Math.floor(n / 10)]}${n % 10 ? " " + ONES[n % 10] : ""}`);
const below1000 = (n: number) => (n >= 100 ? `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? " " + below100(n % 100) : ""}` : below100(n));

/** 1,23,456.50 → "Rupees one lakh twenty three thousand four hundred fifty six and fifty paise only" (Indian lakh/crore grouping). */
export function rupeesInWords(amount: number): string {
  const total = Math.round(Math.abs(amount) * 100), rupees = Math.floor(total / 100), paise = total % 100;
  const parts: string[] = [];
  let n = rupees;
  for (const [div, name] of [[10_000_000, "crore"], [100_000, "lakh"], [1000, "thousand"]] as const) {
    const q = Math.floor(n / div);
    if (q) parts.push(`${below1000(q)} ${name}`); // crore may itself exceed 99
    n %= div;
  }
  if (n) parts.push(below1000(n));
  const r = parts.length ? parts.join(" ") : "zero";
  const out = `Rupees ${r}${paise ? ` and ${below100(paise)} paise` : ""} only`;
  return out.charAt(0).toUpperCase() + out.slice(1);
}
