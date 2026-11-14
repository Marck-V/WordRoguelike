// Boss levels each add one rule. The rule for a round comes from the run seed,
// and never repeats the previous round's rule.
import { createRng } from "./rng";

export type BossId = "no-singles" | "face-down" | "time-limit" | "mult-cap" | "single-use" | "cursed";

export interface BossDef {
  id: BossId;
  name: string;
  description: string;
  /** Scales the level target, for rules that make the usual target unreachable. */
  targetFactor: number;
}

export const BOSS_PARAMS = {
  faceDownTiles: 6,
  /** Face-down tiles a player can flip before each play. */
  peeksPerPlay: 2,
  timeLimitSeconds: 120,
  /** Mult starts at the tile count (1-4), so the cap sits just under a 4-tile word. */
  multCap: 3,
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
    description: `${BOSS_PARAMS.faceDownTiles} tiles in your deck are face down. You can flip ${BOSS_PARAMS.peeksPerPlay} per play to see them, and flipped tiles stay face up.`,
    targetFactor: 0.9,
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
    targetFactor: 0.85,
  },
  {
    id: "single-use",
    name: "The Miser",
    description: "No discards this level.",
    targetFactor: 0.75,
  },
  {
    id: "cursed",
    name: "The Hex",
    description: `${BOSS_PARAMS.cursedTiles} tiles in your deck are cursed: each one in a word costs ${BOSS_PARAMS.cursedPenalty} points.`,
    targetFactor: 0.9,
  },
];

const BY_ID = new Map(BOSSES.map((b) => [b.id, b]));

export function getBoss(id: BossId): BossDef {
  const boss = BY_ID.get(id);
  if (!boss) throw new Error(`unknown boss: ${id}`);
  return boss;
}

/** `excluded` bosses never come up (the daily run leaves out rules the server can't check). */
export function bossForRound(seed: string, round: number, excluded: readonly BossId[] = []): BossId {
  const previous = round > 0 ? bossForRound(seed, round - 1, excluded) : null;
  const options = BOSSES.filter((b) => b.id !== previous && !excluded.includes(b.id));
  return createRng(seed, "boss", round).pick(options).id;
}
