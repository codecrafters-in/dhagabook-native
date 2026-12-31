/** How much of a view the keyboard covers: the view ends at `end`, the keyboard starts at `top` and is `height` tall. */
export function covered(end: number, keyboard: { top: number; height: number } | null, screen: number): number {
  if (!keyboard || keyboard.height <= 0) return 0;
  // iOS gives 0 as the top when "Prefer Cross-Fade Transitions" is on.
  return Math.max(0, end - (keyboard.top > 0 ? keyboard.top : screen - keyboard.height));
}

/** Room kept above a field for its label, and below it. */
const ABOVE = 34, BELOW = 16;

/** Where to scroll so that the field shows whole, or null when it already does. */
export function scrollFor(field: { y: number; height: number }, offset: number, view: number): number | null {
  const top = Math.max(0, field.y - ABOVE), bottom = field.y + field.height + BELOW;
  if (top < offset) return top;
  if (bottom > offset + view) return Math.min(top, bottom - view);
  return null;
}
