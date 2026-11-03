"use client";

import { useEffect, useRef } from "react";
import { isDeckRun, type AnyRun } from "@/persistence/types";
import { playSound } from "./sound";

/** Plays sounds for what changed between the previous and current run state. */
export function useRunSounds(run: AnyRun | null, enabled: boolean) {
  const prev = useRef(run);

  useEffect(() => {
    const before = prev.current;
    prev.current = run;
    if (!enabled || !run || !before || before.seed !== run.seed) return;

    if (run.phase !== before.phase) {
      if (run.phase === "cleared" || run.phase === "won") return playSound("clear");
      if (run.phase === "lost") return playSound("lose");
    }

    // Words scored, in either mode.
    const words = isDeckRun(run) ? run.level.played : run.level.found;
    const prevWords = isDeckRun(before) ? before.level.played : before.level.found;
    if (words.length > prevWords.length) {
      const word = words.at(-1)!;
      playSound("isTarget" in word && word.isTarget ? "hidden" : "word");
      if (word.score.steps.some((s) => s.source !== "tiles" && s.source !== "hidden")) playSound("relic");
      return;
    }

    const level = run.level;
    const prevLevel = before.level;
    if (level.lastRejection && level !== prevLevel) return playSound("invalid");
    if (level.selected.length > prevLevel.selected.length) return playSound("select", level.selected.length - 1);
    // A discard empties the selection without scoring.
    if (isDeckRun(run) && isDeckRun(before) && run.level.discardsUsed > before.level.discardsUsed) return playSound("select", 0);

    const spent = before.currency - run.currency;
    if (run.phase === "shop" && spent !== 0) playSound("buy");
  }, [run, enabled]);
}
