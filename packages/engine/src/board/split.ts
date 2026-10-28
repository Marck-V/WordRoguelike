/** Tiles without a vowel ("th", "sk", "ll") read as noise rather than chunks. */
export const hasVowel = (fragment: string) => /[aeiouy]/.test(fragment);

/**
 * Every way to cut `word` into exactly `parts` pieces whose lengths are all
 * within [minLen, maxLen] and that pass `allow`. Results are in left-to-right
 * lexical order of cut positions, so output is deterministic.
 */
export function legalSplits(
  word: string,
  parts: number,
  minLen: number,
  maxLen: number,
  allow: (fragment: string) => boolean = hasVowel,
): string[][] {
  const out: string[][] = [];
  const current: string[] = [];

  const walk = (start: number, remaining: number) => {
    const left = word.length - start;
    if (remaining === 0) {
      if (left === 0) out.push(current.slice());
      return;
    }
    if (left < remaining * minLen || left > remaining * maxLen) return;
    for (let len = minLen; len <= maxLen && len <= left; len++) {
      const fragment = word.slice(start, start + len);
      if (!allow(fragment)) continue;
      current.push(fragment);
      walk(start + len, remaining - 1);
      current.pop();
    }
  };

  walk(0, parts);
  return out;
}
