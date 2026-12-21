import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useLayoutEffect } from "react";
import { createStore, useStore } from "zustand";
import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "../hooks/useLocalStorage";
import { observeVisibleAnimation } from "../lib/visibleAnimation";
import legacySheet from "../assets/thread-characters-legacy.svg";
import { characterSheets, useCharacterStyle, useLegacyShapes } from "./threadCharacterStyle";
import { characters, characterSheetSize, legacyCharacters } from "./threadCharacterArt";
import { modernSelection, legacySelection } from "./threadCharacterSelection";

const assignments = Schema.Record(Schema.String, Schema.Int);
type Assignments = typeof assignments.Type;
const empty: Assignments = {};

const previous = readLocalStorageValue("composer:thread-characters", empty, assignments);

function uniqueAssignments(saved: Assignments) {
  const used = new Set<number>();
  const result: Record<string, number> = {};
  for (const [key, index] of Object.entries(saved)) {
    if (index < 0 || used.has(index)) continue;
    result[key] = index;
    used.add(index);
  }
  return result;
}

// Each set deals independently so switching back never changes an existing face.
function createBook(storageKey: string, selection: typeof modernSelection, avoid: Assignments) {
  function readCharacters() {
    return uniqueAssignments(readLocalStorageValue(storageKey, empty, assignments));
  }

  const store = createStore(readCharacters);
  if (typeof window !== "undefined") {
    const unsubscribe = subscribeLocalStorageKey(storageKey, () => {
      store.setState(readCharacters(), true);
    });
    import.meta.hot?.dispose(unsubscribe);
  }

  // The sidebar, title and mentions can all mount in the same commit.
  // Deal once, reading the latest assignments in case another window wrote first.
  const pending = new Set<string>();
  // Sidebar and header can show the same thread. Historical mentions should
  // keep their identity without crowding the active lineup.
  const book = new Map<string, number>();
  function dealCharacters() {
    const keys = [...pending].sort((a, b) => Number(book.has(b)) - Number(book.has(a)));
    pending.clear();
    writeLocalStorageValue(
      storageKey,
      (current) =>
        selection.assignCharacters(
          uniqueAssignments(current),
          keys,
          book.size ? book.keys() : Object.keys(current),
          avoid,
        ),
      empty,
      assignments,
      { keepRejected: true },
    );
  }

  return { store, book, pending, dealCharacters, ...selection };
}
const modern = createBook("composer:thread-characters:glazed", modernSelection, previous);
const legacy = createBook("composer:thread-characters:legacy", legacySelection, empty);

export function useThreadCharacter(thread: ScopedThreadRef | null | undefined, inBook = false) {
  const key = thread ? scopedThreadKey(thread) : undefined;
  const [original] = useLegacyShapes();
  const { store, book, pending, dealCharacters, variantHue, characterHue } = original
    ? legacy
    : modern;
  const index = useStore(store, (saved) => (key === undefined ? undefined : saved[key]));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- batch first appearances into a single local storage write before paint
  useLayoutEffect(() => {
    if (key === undefined) return;
    if (index === undefined) {
      if (pending.size === 0) queueMicrotask(dealCharacters);
      pending.add(key);
    }
    if (!inBook) return;
    book.set(key, (book.get(key) ?? 0) + 1);
    return () => {
      const remaining = book.get(key)! - 1;
      if (remaining) book.set(key, remaining);
      else book.delete(key);
    };
  }, [index, key, inBook, book, pending, dealCharacters]);
  if (index === undefined) return undefined;
  const count = original ? legacyCharacters.length : characters.length;
  const variant = Math.floor(index / count);
  const tile = index % count;
  const [name, motion] = legacyCharacters[tile % legacyCharacters.length]!;
  return {
    ...(original
      ? {
          name,
          motion,
          position: `${((tile % 4) / 3) * 100}% ${(Math.floor(tile / 4) / 3) * 100}%`,
        }
      : characters[tile]!),
    original,
    hue: characterHue(index),
    index,
    variant,
    filter: variant ? `hue-rotate(${variantHue(index)}deg)` : undefined,
  };
}

export function ThreadCharacter({
  thread,
  working = false,
  size = "sidebar",
}: {
  thread: ScopedThreadRef;
  working?: boolean;
  size?: "sidebar" | "mention" | "chip";
}) {
  const character = useThreadCharacter(thread, size === "sidebar");
  const [style] = useCharacterStyle();
  const side = size === "sidebar" ? "1.25rem" : size === "chip" ? "1em" : "1rem";
  const dimensions = { display: "inline-block", width: side, height: side };
  const className = "pointer-events-none relative shrink-0";
  if (!character) return <span aria-hidden className={className} style={dimensions} />;
  const { name, position, motion, index, variant, filter } = character;
  return (
    <span
      ref={working ? observeVisibleAnimation : undefined}
      data-thread-character={variant ? `${name}-${variant}` : name}
      data-working-motion={working ? motion : undefined}
      aria-hidden="true"
      className={className}
      style={{
        ...dimensions,
        backgroundImage: `url("${character.original ? legacySheet : characterSheets[style]}")`,
        backgroundSize: character.original ? "400% 400%" : characterSheetSize,
        scale: character.original && variant % 2 ? "-1 1" : undefined,
        backgroundPosition: position,
        filter,
        animationDelay: working ? `-${(index * 277) % 1600}ms` : undefined,
      }}
    >
      {working ? (
        <svg
          className="absolute inset-0 hidden size-full overflow-visible stroke-current motion-reduce:block"
          viewBox="0 0 40 40"
        >
          <path d="M29 3l2-5m3 9 5-3" strokeWidth="3" strokeLinecap="round" />
        </svg>
      ) : null}
    </span>
  );
}
