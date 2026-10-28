export interface Dictionary {
  /** Every word the game accepts. */
  accept: ReadonlySet<string>;
  /** Everyday words; used for weighting and target selection. */
  common: ReadonlySet<string>;
  /** Every proper prefix of an accepted word, for pruning tile searches. */
  prefixes: ReadonlySet<string>;
  version: string;
}

export function createDictionary(input: {
  accept: readonly string[];
  common: readonly string[];
  version: string;
}): Dictionary {
  const prefixes = new Set<string>();
  for (const word of input.accept) {
    for (let i = 1; i < word.length; i++) prefixes.add(word.slice(0, i));
  }
  return {
    accept: new Set(input.accept),
    common: new Set(input.common),
    prefixes,
    version: input.version,
  };
}

/** Parses a newline-separated word file. */
export function parseWordList(text: string): string[] {
  return text.split("\n").map((w) => w.trim()).filter(Boolean);
}
