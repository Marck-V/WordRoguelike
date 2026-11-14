// Boss levels each add one rule. The rule for a round comes from the run seed,
// and never repeats the previous round's rule.
import { createRng } from "./rng";
import type { Board } from "./board/types";

export type BossId = "no-singles" | "face-down" | "time-limit" | "mult-cap" | "single-use" | "cursed";

export interface BossDef {
  id: BossId;
  name: string;
  description: string;
  /** Scales the level target, for rules that make the usual target unreachable. */
  targetFactor: number;
  /** How the rule reads and weighs in deck mode, where it differs. */
  deck?: { description: string; targetFactor: number };
}

export const BOSS_PARAMS = {
  faceDownTiles: 6,
  /** Face-down tiles a player can flip in deck mode before each play. */
  peeksPerPlay: 2,
  timeLimitSeconds: 120,
  multCap: 2,
  /** Deck mode's mult starts at the tile count (1-4), so its cap sits higher. */
  deckMultCap: 3,
  cursedTiles: 3,
  cursedPenalty: 4,
};

export const BOSSES: readonly BossDef[] = [
  {
    id: "no-singles",
    name: "The Gatekeeper",
    description: "1-tile words are not allowed.",
    targetFactor: 1,
  },
  {
    id: "face-down",
    name: "The Shroud",
    description: `${BOSS_PARAMS.faceDownTiles} tiles are face down until you use them in a word.`,
    targetFactor: 0.9,
    deck: {
      description: `${BOSS_PARAMS.faceDownTiles} tiles in your deck are face down. You can flip ${BOSS_PARAMS.peeksPerPlay} per play to see them, and flipped tiles stay face up.`,
      targetFactor: 0.9,
    },
  },
  {
    id: "time-limit",
    name: "The Hourglass",
    description: `You have ${BOSS_PARAMS.timeLimitSeconds} seconds to reach the target.`,
    targetFactor: 1,
  },
  {
    id: "mult-cap",
    name: "The Ceiling",
    description: `Multiplier is capped at ×${BOSS_PARAMS.multCap}.`,
    targetFactor: 1,
    deck: { description: `Multiplier is capped at ×${BOSS_PARAMS.deckMultCap}.`, targetFactor: 0.85 },
  },
  {
    id: "single-use",
    name: "The Miser",
    description: "Each tile can only be used once.",
    targetFactor: 0.75,
    deck: { description: "No discards this level.", targetFactor: 0.75 },
  },
  {
    id: "cursed",
    name: "The Hex",
    description: `${BOSS_PARAMS.cursedTiles} tiles are cursed: each one in a word costs ${BOSS_PARAMS.cursedPenalty} points.`,
    targetFactor: 0.9,
    deck: {
      description: `${BOSS_PARAMS.cursedTiles} tiles in your deck are cursed: each one in a word costs ${BOSS_PARAMS.cursedPenalty} points.`,
      targetFactor: 0.9,
    },
  },
];

const BY_ID = new Map(BOSSES.map((b) => [b.id, b]));

export function getBoss(id: BossId): BossDef {
  const boss = BY_ID.get(id);
  if (!boss) throw new Error(`unknown boss: ${id}`);
  return boss;
}

/** The rule's description and target factor for `mode`. */
export function bossRule(id: BossId, mode: "board" | "deck"): { description: string; targetFactor: number } {
  const boss = getBoss(id);
  return mode === "deck" && boss.deck ? boss.deck : boss;
}

/** `excluded` bosses never come up (the daily run leaves out rules the server can't check). */
export function bossForRound(seed: string, round: number, excluded: readonly BossId[] = []): BossId {
  const previous = round > 0 ? bossForRound(seed, round - 1, excluded) : null;
  const options = BOSSES.filter((b) => b.id !== previous && !excluded.includes(b.id));
  return createRng(seed, "boss", round).pick(options).id;
}

/**
 * Applies a boss's board changes. Cursed tiles and face-down tiles are chosen
 * from the board's own contents, so a rerolled board gets fresh picks.
 */
export function setupBoss(board: Board, boss: BossId | null): { board: Board; hidden: number[] } {
  if (boss !== "cursed" && boss !== "face-down") return { board, hidden: [] };
  const rng = createRng("boss-setup", boss, ...board.tiles.map((t) => t.text));
  const count = boss === "cursed" ? BOSS_PARAMS.cursedTiles : BOSS_PARAMS.faceDownTiles;

  if (boss === "face-down") {
    const hidden = rng.shuffle(board.tiles.map((t) => t.id)).slice(0, count);
    return { board, hidden: hidden.sort((a, b) => a - b) };
  }
  // Curse only plain tiles, so bought upgrades aren't overwritten.
  const plain = board.tiles.filter((t) => !t.mod).map((t) => t.id);
  const cursed = new Set(rng.shuffle(plain).slice(0, count));
  return {
    board: { ...board, tiles: board.tiles.map((t) => (cursed.has(t.id) ? { ...t, mod: "cursed" } : t)) },
    hidden: [],
  };
}
