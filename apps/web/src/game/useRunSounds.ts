"use client";

import { useEffect, useRef } from "react";
import type { RunState } from "@wr/engine";
import { playSound } from "./sound";

/** Plays sounds for what changed between the previous and current run state. */
export function useRunSounds(run: RunState | null, enabled: boolean) {
  const prev = useRef(run);

  useEffect(() => {
    const before = prev.current;
    prev.current = run;
    if (!enabled || !run || !before || before.seed !== run.seed) return;

    if (run.phase !== before.phase) {
      if (run.phase === "cleared" || run.phase === "won") return playSound("clear");
      if (run.phase === "lost") return playSound("lose");
    }

    const level = run.level;
    const prevLevel = before.level;
    if (level.found.length > prevLevel.found.length) {
      const word = level.found.at(-1)!;
      playSound(word.isTarget ? "hidden" : "word");
      if (word.score.steps.some((s) => s.source !== "tiles" && s.source !== "hidden")) playSound("relic");
      return;
    }
    if (level.lastRejection && level !== prevLevel) return playSound("invalid");
    if (level.selected.length > prevLevel.selected.length) return playSound("select", level.selected.length - 1);

    const spent = before.currency - run.currency;
    if (run.phase === "shop" && spent !== 0) playSound("buy");
  }, [run, enabled]);
}
