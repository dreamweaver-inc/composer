import * as Hash from "effect/Hash";
import * as Schema from "effect/Schema";
import { useEffect, useId } from "react";
import { useLocalStorage, writeLocalStorageValue } from "../../hooks/useLocalStorage";

// Each silhouette has a permanent palette. Preserve the order of existing characters
// because the sidebar remembers the index assigned to a thread.
const characters = [
  {
    name: "Sprout",
    colors: ["#d1ffd1", "#83ecb2", "#22ae81"],
    path: "M18 16C7 16 2 11 2 3Q2 1 4 1C14 1 19 6 20 12C21 5 27 1 36 1Q38 1 38 3C38 12 31 16 23 16C32 16 35 21 35 27Q35 38 20 38Q5 38 5 27C5 21 9 16 18 16Z",
    face: "translate(21 26) rotate(0)",
  },
  {
    name: "Arch",
    colors: ["#f4ceff", "#b19aff", "#8051e9"],
    path: "M2 21Q2 3 20 3Q38 3 38 21V34Q38 37 35 37H27Q24 37 24 34V29Q24 25 20 25Q16 25 16 29V34Q16 37 13 37H5Q2 37 2 34Z",
    face: "translate(18 15) rotate(-9)",
  },
  {
    name: "Flare",
    colors: ["#ffccb3", "#ff8067", "#fa3e54"],
    path: "M17 3Q20 -2 23 3L25 9L31 6Q36 4 34 10L32 15L38 17Q42 20 38 23L32 25L34 31Q36 36 30 34L25 32L23 38Q20 42 17 38L15 32L9 34Q4 36 6 30L8 25L2 23Q-2 20 2 17L8 15L6 9Q4 4 10 6L15 8Z",
    face: "translate(21 20) rotate(9)",
  },
  {
    name: "Bolt",
    colors: ["#fff8b3", "#ffe264", "#ed9c29"],
    path: "M18 3Q19 2 21 2H33Q37 2 34 6L26 16H33Q39 16 35 21L15 38Q10 41 12 36L15 26H6Q1 26 4 21Z",
    face: "translate(18 18) rotate(0)",
  },
  {
    name: "Bow",
    colors: ["#ffdaef", "#ff91c5", "#e04f98"],
    path: "M3 11Q3 3 10 6L20 12L30 6Q37 3 37 11V29Q37 37 30 34L20 28L10 34Q3 37 3 29Z",
    face: "translate(20 20) rotate(-7)",
  },
  {
    name: "Tide",
    colors: ["#afffe6", "#53d6ca", "#00a592"],
    path: "M2 29C2 14 12 4 28 4Q34 4 30 9C21 19 31 24 36 19Q40 15 39 22Q37 36 19 36H9Q2 36 2 29Z",
    face: "translate(16 23) rotate(8)",
  },
  {
    name: "Crown",
    colors: ["#f4ffb7", "#c8e75f", "#8bbb32"],
    path: "M4 31L1 11Q0 6 5 9L12 14L17 5Q20 0 23 5L28 14L35 9Q40 6 39 11L36 31Q36 36 31 36H9Q4 36 4 31Z",
    face: "translate(19 23) rotate(-6)",
  },
  {
    name: "Pebble",
    colors: ["#fff0c7", "#ffc185", "#ff7c38"],
    path: "M5 30C0 25 1 14 7 9C14 2 26 1 33 9Q39 15 35 20Q42 29 33 34C26 38 11 37 5 30Z",
    face: "translate(24 20) rotate(12)",
  },
  {
    name: "Cloud",
    colors: ["#fffefa", "#e9e6da", "#afa9a4"],
    path: "M3 25Q3 16 7 16C7 2 18 0 22 13C30 4 37 9 36 21C40 30 34 35 27 35H11Q3 35 3 25Z",
    face: "translate(20 24) rotate(0)",
  },
  {
    name: "Step",
    colors: ["#f7c8ff", "#c98fe2", "#9551c6"],
    path: "M3 25Q3 22 6 22H12V15Q12 12 15 12H21V6Q21 3 24 3H34Q37 3 37 6V34Q37 37 34 37H6Q3 37 3 34Z",
    face: "translate(24 24) rotate(0)",
  },
  {
    name: "Drop",
    colors: ["#edfcd9", "#99ded9", "#4ab6ab"],
    path: "M8 12L23 2Q28 -1 29 5L35 22C38 33 27 39 18 38C3 37 -3 20 8 12Z",
    face: "translate(17 24) rotate(-14)",
  },
  {
    name: "Spin",
    colors: ["#ffdbc6", "#f19991", "#db5476"],
    path: "M14 2H26Q30 2 30 6V11H35Q39 11 39 15V25Q39 29 35 29H30V34Q30 38 26 38H14Q10 38 10 34V29H5Q1 29 1 25V15Q1 11 5 11H10V6Q10 2 14 2Z",
    face: "translate(20 20) rotate(-16)",
  },
  {
    name: "Saturn",
    colors: ["#fff1de", "#eea5d5", "#df6fbb"],
    path: "M9 22C5 11 10 3 20 3C32 3 36 12 31 23L37 25Q42 29 37 31C25 35 15 36 3 33Q-2 30 3 27Z",
    face: "translate(19 16) rotate(8)",
  },
  {
    name: "Petal",
    colors: ["#f9ffd7", "#9edc71", "#58aa64"],
    path: "M4 33C-1 20 6 6 32 2Q37 1 37 6C38 29 27 39 9 36L16 28L15 26L6 34Z",
    face: "translate(23 18) rotate(13)",
  },
  {
    name: "Loop",
    colors: ["#fff8de", "#ebc47d", "#da8756"],
    path: "M20 2A18 18 0 1 1 19.99 2ZM20 21A5 5 0 1 0 20.01 21Z",
    face: "translate(20 12) rotate(-8)",
  },
  {
    name: "Sail",
    colors: ["#fff5f6", "#e0cbff", "#a680e8"],
    path: "M6 11L30 2Q34 1 35 5L38 27Q39 31 34 32L10 38Q6 39 5 34L3 16Q3 12 6 11Z",
    face: "translate(20 20) rotate(-11)",
  },
] as const;

const storageKey = "composer:thread-characters";
const assignments = Schema.Record(Schema.String, Schema.Int);
type Assignments = typeof assignments.Type;
const empty: Assignments = {};

function characterIndex(key: string, counts: readonly number[]) {
  const least = Math.min(...counts);
  const choices = counts.flatMap((count, index) => (count === least ? [index] : []));
  // A thread key includes the host and a random thread ID. A render never rerolls it.
  return choices[(Hash.string(key) >>> 0) % choices.length]!;
}

// Keep current work distinct before dealing out characters to history. Reopening an old
// thread always keeps its original character, even if one of its neighbors now shares it.
export function useThreadCharacters(active: readonly string[], history: readonly string[]) {
  const [saved] = useLocalStorage(storageKey, empty, assignments);
  const counts: number[] = characters.map(() => 0);
  const seen = new Set<string>();
  let added: Record<string, number> | undefined;
  for (const keys of [active, history]) {
    const unassigned: string[] = [];
    for (const key of keys) {
      if (seen.has(key)) continue;
      seen.add(key);
      const index = saved[key];
      if (index !== undefined && characters[index]) counts[index]!++;
      else unassigned.push(key);
    }
    for (const key of unassigned) {
      const chosen = characterIndex(key, counts);
      if (!added) added = {};
      added[key] = chosen;
      counts[chosen]!++;
    }
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- persist newly visible local and remote thread assignments across app restarts
  useEffect(() => {
    if (!added) return;
    writeLocalStorageValue(
      storageKey,
      (current) => ({ ...current, ...added }),
      empty,
      assignments,
      { keepRejected: true },
    );
  }, [added]);
  return added ? { ...saved, ...added } : saved;
}

export function ThreadCharacter({ index }: { index: number }) {
  const id = useId();
  const { name, colors, path, face } = characters[index]!;
  return (
    <svg
      data-thread-character={name}
      aria-hidden="true"
      className="pointer-events-none size-5 shrink-0 overflow-visible"
      viewBox="0 0 40 40"
    >
      <defs>
        <radialGradient id={id} cx=".28" cy=".12" r=".90">
          <stop stopColor={colors[0]} />
          <stop offset=".48" stopColor={colors[1]} />
          <stop offset="1" stopColor={colors[2]} />
        </radialGradient>
      </defs>
      <path
        fill={`url(#${id})`}
        fillRule="evenodd"
        transform={name === "Spin" ? "rotate(-16 20 20)" : undefined}
        d={path}
      />
      <g transform={face} className="fill-black">
        <ellipse cx="-4.1" rx="2.1" ry="3.75" />
        <ellipse cx="4.1" rx="2.1" ry="3.75" />
      </g>
    </svg>
  );
}
