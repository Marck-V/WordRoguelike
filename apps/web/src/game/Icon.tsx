const paths = {
  coin: "M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0 M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  stack: "M3 8l9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5",
  play: "M7 4l12 8-12 8z",
  trash: "M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7",
  boss: "M12 2l9 5v10l-9 5-9-5V7z M8 8l8 8 M16 8l-8 8",
  cup: "M6 3h12v6a6 6 0 0 1-12 0z M6 5H2q0 7 5 7 M18 5h4q0 7-5 7 M12 15v5 M7 21h10",
  check: "M4 12l5 5L20 6",
  draw: "M3 8h17l-4-4 M21 16H4l4 4",
  duel: "M3 3l5 1 12 16 M21 3l-5 1L4 20 M3 14l6 6 M15 20l6-6",
  stats: "M4 4v16h17 M9 16v-4 M14 16V6 M19 16V9",
  settings: "M3 7h5m4 0h9 M3 17h10m4 0h4 M8 4h4v6H8z M13 14h4v6h-4z",
  sound: "M3 9h4l5-5v16l-5-5H3z M16 8q4 4 0 8 M19 5q6 7 0 14",
  mute: "M3 9h4l5-5v16l-5-5H3z M16 10l5 5m0-5-5 5",
  potion: "M9 3h6 M10 3v6l-6 9q-1 3 2 3h12q3 0 2-3l-6-9V3 M7 14h10",
};

const relicPaths: Record<string, string> = {
  gerund: "M3 21L15 9 M7 17V11L14 4a4 4 0 0 1 6 6l-2 2h-4l2 2-3 3z",
  "open-vowel": "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  "rule-of-three": "M4 4h16v16H4z M8 8h.1 M12 12h.1 M16 16h.1",
  "short-stack": "M4 14h16v5H4z M7 10h10 M9 6h6",
  "long-game": "M3 9l4-5h10l4 5-9 12z M3 9h18 M12 21L8 9l4-5 4 5-4 12",
  doubles: "M3 3h12v12H3z M9 18v3h12V9h-3 M7 7h.1 M11 11h.1",
  "opening-act": "M3 4h18v16H3z M4 5q8 7 0 10 M20 5q-8 7 0 10 M12 4v6",
  goldsmith: "M4 20l-1-2 9-9 3 3-9 9z M9 6l4-4 9 9-4 4z",
  "deep-pockets": "M5 3h14v14l-7 4-7-4z M5 8h14 M9 12l3 2 3-2",
  thrift: "M3 4h9l9 9-8 8-10-10z M8 8h.1 M16 12l-4 4",
  hoarder: "M3 9h18v11H3z M3 9l3-5h12l3 5 M10 9v5h4V9",
  recycler: "M4 10a8 8 0 0 1 15-2 M19 3v6h-6 M20 14a8 8 0 0 1-15 2 M5 21v-6h6",
  "last-word": "M4 3h16v14H9l-5 4z M8 8h8 M8 12h5",
  "steady-hand": "M6 20l-4-8 2-1 4 4V5q1-3 3 0v6-8q1-2 3 0v8-6q2-2 3 0v7-4q2-2 3 0v8l-3 5H7z",
  scrabbler: "M4 3h16v18H4z M8 16l4-9 4 9 M10 13h4",
  "piggy-bank": "M3 12l3-4V4l4 2q11-2 11 7l-2 5v3h-3v-2H9v2H6v-4H3z M8 11h.1 M12 9h4",
  landlord: "M3 11l9-8 9 8 M5 10v11h14V10 M10 21v-7h4v7",
  "scrap-dealer": "M3 20l5-10 6 10z M12 7l5-4 4 7-6 2z M17 16h4v4h-4z",
  "insurance-policy": "M4 5l8-3 8 3v7q0 5-8 10-8-5-8-10z M8 11l3 3 5-5",
  "gold-standard": "M3 18l3-7h12l3 7z M12 3v4 M4 5l3 3 M20 5l-3 3",
  "loan-shark": "M5 16Q11 12 9 3q9 4 10 13 M2 19q3-3 6 0t6 0 6 0",
};

export function Icon({ name, size = 18 }: { name: keyof typeof paths | { relic: string }; size?: number }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="inline-block shrink-0 align-middle">
      <path d={typeof name === "string" ? paths[name] : relicPaths[name.relic] ?? paths.stack} />
    </svg>
  );
}
