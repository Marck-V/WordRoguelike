import { motion } from "motion/react";
import { BOSS_PARAMS, tilePoints, type Tile } from "@wr/engine";
import { MOD_STYLE, TileText } from "./shared";

const fractures = [
  "M47 0 L51 8 47 12 58 18 55 23 66 29 62 37 72 43 69 51 77 60",
  "M58 18 L66 15 68 9 80 5 M66 29 L74 26 80 28",
  "M47 12 L37 16 31 12 20 14 M62 37 L54 42 55 47 43 52 40 60",
];

export function SparkBurst({ delay, glass = false }: { delay: number; glass?: boolean }) {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 z-10">
      {Array.from({ length: 7 }, (_, i) => {
        const angle = (i * 2 * Math.PI) / 7;
        return (
          <motion.span
            key={i}
            className={`absolute top-1/2 left-1/2 h-2 w-1.5 ${glass ? "bg-cyan-500" : "bg-good"}`}
            style={{ clipPath: "polygon(0 0, 100% 30%, 20% 100%)" }}
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 1, 0], x: Math.cos(angle) * 48, y: Math.sin(angle) * 42, rotate: 140 }}
            transition={{ delay, duration: 0.42, times: [0, 0.08, 1], ease: "easeOut" }}
          />
        );
      })}
    </span>
  );
}

/** A visual copy in the vacated slot. The next selection can replace it immediately. */
export function PlayedTile({ tile, broken, delay }: { tile: Tile; broken: boolean; delay: number }) {
  return (
    <div aria-hidden className="pointer-events-none relative h-16 w-1/5 max-w-20">
      <div className="absolute inset-0 rounded-lg border-2 border-dashed border-tile-border/60" />
      <motion.div
        className={`absolute inset-0 grid place-items-center rounded-lg border-2 text-lg font-semibold shadow-md ring-2 ring-accent ${
          tile.mod ? MOD_STYLE[tile.mod] : "border-tile-border bg-tile"
        }`}
        initial={{ opacity: 1, y: 0, scale: 1 }}
        animate={{ opacity: 0, y: -8, scale: 0.94 }}
        transition={{ delay, duration: 0.17, ease: "easeOut" }}
      >
        <TileText tile={tile} faceDown={false} />
        <span className="absolute right-1 bottom-0.5 text-[10px] font-medium text-muted">{tilePoints(tile)}</span>
        {broken && (
          <svg viewBox="0 0 80 60" preserveAspectRatio="none" fill="none"
            className="absolute inset-0 h-full w-full stroke-cyan-800/80 dark:stroke-cyan-100/80">
            {fractures.map((d, i) => (
              <motion.path key={d} d={d} strokeWidth={i ? 1 : 1.4}
                initial={{ pathLength: 0 }} animate={{ pathLength: 1 }}
                transition={{ delay: i * 0.062, duration: i ? 0.1 : 0.155, ease: "easeOut" }} />
            ))}
          </svg>
        )}
      </motion.div>
      {broken && <SparkBurst delay={delay} glass />}
      {tile.mod === "cursed" && (
        <span className="bonus-float absolute inset-x-0 top-0 text-center font-bold text-bad">−{BOSS_PARAMS.cursedPenalty}</span>
      )}
    </div>
  );
}
