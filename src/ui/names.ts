/**
 * Short labels for tight UI spots (skill buttons, team slots, gacha cards).
 * A "稱號・名字" name keeps the part after the dot; anything still too long is cut with an ellipsis,
 * so the player never sees a word chopped in half without a sign.
 */
export function shortName(name: string, max = 5): string {
  const parts = name.split("・");
  const base = parts.length > 1 ? (parts[parts.length - 1] as string) : name;
  const chars = [...base];
  return chars.length <= max ? base : chars.slice(0, max - 1).join("") + "…";
}
