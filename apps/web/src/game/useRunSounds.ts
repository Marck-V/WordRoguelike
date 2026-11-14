"use client";

import { useEffect, useRef } from "react";
import type { DeckRunState } from "@wr/engine";
import { playSound } from "./sound";

/** Plays sounds for what changed between the previous and current run state. */
export function useRunSounds(run: DeckRunState | null, enabled: boolean) {
  const prev = useRef(run);

  useEffect(() => {
    const before = prev.current;
    prev.current = run;
    if (!enabled || !run || !before || before.seed !== run.seed) return;

    if (run.phase !== before.phase) {
      if (run.phase === "cleared" || run.phase === "won") return playSound("clear");
      if (run.phase === "lost") return playSound("lose");
    }

    const words = run.level.played;
    if (words.length > before.level.played.length) {
      const word = words.at(-1)!;
      playSound("word");
      if (word.score.steps.some((s) => s.source !== "tiles")) playSound("relic");
      return;
    }

    const level = run.level;
    const prevLevel = before.level;
    if (level.lastRejection && level !== prevLevel) return playSound("invalid");
    if (level.selected.length > prevLevel.selected.length) return playSound("select", level.selected.length - 1);
    // A discard empties the selection without scoring.
    if (run.level.discardsUsed > before.level.discardsUsed) return playSound("select", 0);

    const spent = before.currency - run.currency;
    if (run.phase === "shop" && spent !== 0) playSound("buy");
  }, [run, enabled]);
}
