// Display names on the leaderboard.
import { englishDataset, englishRecommendedTransformers, RegExpMatcher } from "obscenity";

export const NAME_MIN = 3;
export const NAME_MAX = 16;

export type NameError = "too-short" | "too-long" | "bad-characters" | "not-allowed";

/**
 * obscenity's English set: it sees through leetspeak, spacing and repeated
 * letters, and whitelists innocent words that contain bad ones ("Scunthorpe",
 * "assassin"), which a plain substring check can't.
 */
const matcher = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });

/** Trims and collapses spaces; returns the cleaned name or why it can't be used. */
export function checkName(raw: unknown): { ok: true; name: string } | { ok: false; error: NameError } {
  if (typeof raw !== "string") return { ok: false, error: "too-short" };
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < NAME_MIN) return { ok: false, error: "too-short" };
  if (name.length > NAME_MAX) return { ok: false, error: "too-long" };
  if (!/^[A-Za-z0-9 _-]+$/.test(name)) return { ok: false, error: "bad-characters" };
  // Also check with separators removed, so "f u c k" or "f_u_c_k" doesn't slip through.
  if (matcher.hasMatch(name) || matcher.hasMatch(name.replace(/[ _-]/g, ""))) return { ok: false, error: "not-allowed" };
  return { ok: true, name };
}
