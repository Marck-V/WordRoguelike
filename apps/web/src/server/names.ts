// Display names on the leaderboard.

export const NAME_MIN = 3;
export const NAME_MAX = 16;

export type NameError = "too-short" | "too-long" | "bad-characters" | "not-allowed";

/** Trims and collapses spaces; returns the cleaned name or why it can't be used. */
export function checkName(raw: unknown, blocklist: ReadonlySet<string>): { ok: true; name: string } | { ok: false; error: NameError } {
  if (typeof raw !== "string") return { ok: false, error: "too-short" };
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < NAME_MIN) return { ok: false, error: "too-short" };
  if (name.length > NAME_MAX) return { ok: false, error: "too-long" };
  if (!/^[A-Za-z0-9 _-]+$/.test(name)) return { ok: false, error: "bad-characters" };
  // Catch blocked words hidden by spacing, punctuation or digits standing in for letters.
  const squashed = name
    .toLowerCase()
    .replace(/[0134578]/g, (d) => ({ "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b" })[d]!)
    .replace(/[^a-z]/g, "");
  for (const word of blocklist) if (word.length >= 3 && squashed.includes(word)) return { ok: false, error: "not-allowed" };
  return { ok: true, name };
}
