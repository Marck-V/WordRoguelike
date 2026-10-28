export interface BoardConfig {
  /** Hidden target words per board. */
  targetCount: number;
  /** Fragments per target word. */
  fragmentsPerTarget: number;
  minFragmentLength: number;
  maxFragmentLength: number;
  /** Most tiles a player can chain into one word. */
  maxTilesPerWord: number;
  /** Hill-climb steps per attempt. */
  climbIterations: number;
  /** Target swaps allowed before giving up on the current pick. */
  maxAttempts: number;
  /** Desired number of extra (non-target) words. */
  extraWordBand: [min: number, max: number];
  /** Most tiles allowed to appear in no extra word. */
  maxDeadTiles: number;
  /** Most share of extra words any single tile may appear in. */
  hubMaxShare: number;
  /** Hub check only applies once there are this many extra words. */
  hubMinWords: number;
  /** Score weight of words outside the common list. */
  obscureWeight: number;
  /** Extra score per word that uses tiles from two or more targets. */
  crossWeight: number;
  /** Score per tile used in at least two extra words. */
  spreadWeight: number;
}

export const DEFAULT_BOARD_CONFIG: BoardConfig = {
  targetCount: 5,
  fragmentsPerTarget: 4,
  minFragmentLength: 2,
  maxFragmentLength: 4,
  maxTilesPerWord: 4,
  climbIterations: 40,
  maxAttempts: 20,
  extraWordBand: [15, 40],
  maxDeadTiles: 0,
  hubMaxShare: 0.4,
  hubMinWords: 10,
  obscureWeight: 0.5,
  crossWeight: 0.5,
  spreadWeight: 0.5,
};
