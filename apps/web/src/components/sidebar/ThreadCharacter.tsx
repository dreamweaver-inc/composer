import * as Hash from "effect/Hash";
import * as Schema from "effect/Schema";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useLocalStorage, writeLocalStorageValue } from "../../hooks/useLocalStorage";
import {
  observeWorkingCharacter,
  workingDelay,
  type CharacterLayer,
} from "./threadCharacterMotion";

type Point = { x: number; y: number; tilt?: number };
type Character = {
  name: string;
  color: string;
  eyes: Point;
  mouth?: Point;
  parts: readonly (Partial<Point> & { layer?: CharacterLayer; path: string })[];
};

// Preserve the order of existing characters because the sidebar remembers the index assigned
// to a thread. Parts move on their own, so the ones that meet overlap.
const characters: readonly Character[] = [
  {
    name: "Sprout",
    color: "#00d47a",
    eyes: { x: 21, y: 26, tilt: 0 },
    parts: [
      { layer: "left-leaf", x: 20, y: 16, path: "M20 18C7 17 2 11 2 3Q2 1 4 1C14 1 20 6 20 18Z" },
      {
        layer: "right-leaf",
        x: 20,
        y: 16,
        path: "M20 18C33 17 38 11 38 3Q38 1 36 1C26 1 20 6 20 18Z",
      },
      { path: "M20 16C32 16 35 21 35 27Q35 38 20 38Q5 38 5 27C5 21 8 16 20 16Z" },
    ],
  },
  {
    name: "Arch",
    color: "#7d5cff",
    eyes: { x: 18, y: 15, tilt: -9 },
    parts: [
      { layer: "left-leg", path: "M2 22H16V34Q16 37 13 37H5Q2 37 2 34Z" },
      { layer: "right-leg", path: "M24 22H38V34Q38 37 35 37H27Q24 37 24 34Z" },
      { path: "M2 21Q2 3 20 3Q38 3 38 21V29H24Q24 25 20 25Q16 25 16 29H2Z" },
    ],
  },
  {
    name: "Flare",
    color: "#ff4536",
    eyes: { x: 21, y: 20, tilt: 9 },
    parts: [
      {
        layer: "turning",
        path: "M17 3Q20 -2 23 3L25 9L31 6Q36 4 34 10L32 15L38 17Q42 20 38 23L32 25L34 31Q36 36 30 34L25 32L23 38Q20 42 17 38L15 32L9 34Q4 36 6 30L8 25L2 23Q-2 20 2 17L8 15L6 9Q4 4 10 6L15 8Z",
      },
    ],
  },
  {
    name: "Bolt",
    color: "#ffd900",
    eyes: { x: 17, y: 19.5, tilt: 0 },
    parts: [
      {
        path: "M18 3Q19 2 21 2H33Q37 2 34 6L26 16H33Q39 16 35 21L15 38Q10 41 12 36L15 26H6Q1 26 4 21Z",
      },
    ],
  },
  {
    name: "Bow",
    color: "#ff62bd",
    eyes: { x: 20, y: 20, tilt: -7 },
    parts: [{ path: "M3 11Q3 3 10 6L20 12L30 6Q37 3 37 11V29Q37 37 30 34L20 28L10 34Q3 37 3 29Z" }],
  },
  {
    name: "Tide",
    color: "#00d3c2",
    eyes: { x: 16, y: 23, tilt: 8 },
    parts: [
      {
        path: "M2 29C2 14 12 4 28 4Q34 4 30 9C21 19 31 24 36 19Q40 15 39 22Q37 36 19 36H9Q2 36 2 29Z",
      },
    ],
  },
  {
    name: "Crown",
    color: "#b5ec00",
    eyes: { x: 19, y: 23, tilt: -6 },
    parts: [
      {
        path: "M4 31L1 11Q0 6 5 9L12 14L17 5Q20 0 23 5L28 14L35 9Q40 6 39 11L36 31Q36 36 31 36H9Q4 36 4 31Z",
      },
    ],
  },
  {
    name: "Pebble",
    color: "#ff7a0f",
    eyes: { x: 24, y: 20, tilt: 12 },
    parts: [
      { path: "M5 30C0 25 1 14 7 9C14 2 26 1 33 9Q39 15 35 20Q42 29 33 34C26 38 11 37 5 30Z" },
    ],
  },
  {
    name: "Cloud",
    color: "#3f8fff",
    eyes: { x: 20, y: 24, tilt: 0 },
    parts: [
      { path: "M3 25Q3 16 7 16C7 2 18 0 22 13C30 4 37 9 36 21C40 30 34 35 27 35H11Q3 35 3 25Z" },
    ],
  },
  {
    name: "Step",
    color: "#a63dff",
    eyes: { x: 24, y: 24, tilt: 0 },
    parts: [
      {
        path: "M3 25Q3 22 6 22H12V15Q12 12 15 12H21V6Q21 3 24 3H34Q37 3 37 6V34Q37 37 34 37H6Q3 37 3 34Z",
      },
    ],
  },
  {
    name: "Drop",
    color: "#1fc0ff",
    eyes: { x: 17, y: 24, tilt: -14 },
    parts: [{ path: "M8 12L23 2Q28 -1 29 5L35 22C38 33 27 39 18 38C3 37 -3 20 8 12Z" }],
  },
  {
    name: "Spin",
    color: "#ff2f6e",
    eyes: { x: 20, y: 20, tilt: -16 },
    parts: [
      {
        layer: "turning",
        tilt: -16,
        path: "M14 2H26Q30 2 30 6V11H35Q39 11 39 15V25Q39 29 35 29H30V34Q30 38 26 38H14Q10 38 10 34V29H5Q1 29 1 25V15Q1 11 5 11H10V6Q10 2 14 2Z",
      },
    ],
  },
  {
    name: "Saturn",
    color: "#ee52ff",
    eyes: { x: 19, y: 16, tilt: 8 },
    parts: [
      {
        layer: "brim",
        x: 20,
        y: 29,
        path: "M8 23L3 27Q-2 30 3 33C15 36 25 35 37 31Q42 29 37 25L31 22Z",
      },
      { path: "M8 30C5 11 10 3 20 3C32 3 35 12 32 29Z" },
    ],
  },
  {
    name: "Petal",
    color: "#46d42f",
    eyes: { x: 23, y: 18, tilt: 13 },
    parts: [{ path: "M4 33C-1 20 6 6 32 2Q37 1 37 6C38 29 27 39 9 36L16 28L15 26L6 34Z" }],
  },
  {
    name: "Loop",
    color: "#ffa90a",
    eyes: { x: 20, y: 12, tilt: -8 },
    mouth: { x: 20, y: 26 },
    parts: [{ path: "M20 2A18 18 0 1 1 19.99 2Z" }],
  },
  {
    name: "Sail",
    color: "#bd9bff",
    eyes: { x: 20, y: 20, tilt: -11 },
    parts: [{ path: "M6 11L30 2Q34 1 35 5L38 27Q39 31 34 32L10 38Q6 39 5 34L3 16Q3 12 6 11Z" }],
  },
];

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

function Layer({
  layer,
  x = 20,
  y = 20,
  tilt,
  children,
}: Partial<Point> & { layer?: CharacterLayer | undefined; children: ReactNode }) {
  return (
    // Chromium repaints an animated <svg> on the main thread, but moves a box around it on the GPU.
    <span
      data-layer={layer}
      className="absolute inset-0"
      style={{
        transformOrigin: `${x * 2.5}% ${y * 2.5}%`,
        rotate: tilt ? `${tilt}deg` : undefined,
      }}
    >
      <svg className="block size-full overflow-visible" viewBox="0 0 40 40">
        {children}
      </svg>
    </span>
  );
}

export function ThreadCharacter({ index, working = false }: { index: number; working?: boolean }) {
  const { name, color, eyes, mouth, parts } = characters[index]!;
  // Work that starts while the row is on screen begins from rest.
  const [delay] = useState(() => (working ? workingDelay(index) : undefined));
  return (
    <span
      ref={working ? observeWorkingCharacter : undefined}
      data-thread-character={name}
      data-working={working ? "" : undefined}
      aria-hidden="true"
      className="pointer-events-none block size-5 shrink-0"
      style={{ "--character-delay": delay } as CSSProperties}
    >
      <span data-layer="character" className="relative block size-full origin-[50%_92%]">
        <span data-layer="body" className="absolute inset-0 origin-[50%_92%]">
          {parts.map(({ path, ...part }) => (
            <Layer key={path} {...part}>
              <path fill={color} d={path} />
            </Layer>
          ))}
        </span>
        {mouth ? (
          <Layer layer="mouth" {...mouth}>
            <circle cx={mouth.x} cy={mouth.y} r="5" />
          </Layer>
        ) : null}
        <Layer layer="eyes" {...eyes}>
          <ellipse cx={eyes.x - 4.1} cy={eyes.y} rx="2.1" ry="3.75" />
          <ellipse cx={eyes.x + 4.1} cy={eyes.y} rx="2.1" ry="3.75" />
        </Layer>
      </span>
    </span>
  );
}
