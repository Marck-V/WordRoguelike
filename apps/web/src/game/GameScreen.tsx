"use client";

import { useEffect, useLayoutEffect } from "react";
import { MotionConfig } from "motion/react";
import { DeckRunScreen } from "./DeckRunScreen";
import { Home } from "./Home";
import { Centered } from "./RunChrome";
import { useGame } from "./store";
import { useRunSounds } from "./useRunSounds";

export function GameScreen() {
  return (
    // Respects the OS "reduce motion" setting for every animation below.
    <MotionConfig reducedMotion="user">
      <Game />
    </MotionConfig>
  );
}

function Game() {
  const { status, error, run, load } = useGame();
  const { theme = "system", refined = true, grain = 2 } = useGame(s => s.save.settings);
  useLayoutEffect(() => {
    const root = document.documentElement;
    const dark = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      root.dataset.theme = theme === "system" ? (dark.matches ? "dark" : "light") : theme;
    };
    apply();
    root.classList.toggle("refined", refined);
    root.style.setProperty("--grain", String(grain / 100));
    dark.addEventListener("change", apply);
    return () => dark.removeEventListener("change", apply);
  }, [theme, refined, grain]);
  const soundOn = useGame((s) => s.save.settings.sound);
  useRunSounds(run, soundOn);

  useEffect(() => {
    void load();
  }, [load]);

  if (status === "error") return <Centered>Couldn&apos;t load the word list: {error}</Centered>;
  if (status !== "ready") return <Centered>Loading word list…</Centered>;
  if (!run) return <Home />;
  return <DeckRunScreen run={run} />;
}
