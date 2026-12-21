import * as Schema from "effect/Schema";
import glazed from "../assets/thread-characters.webp";
import paper from "../assets/thread-characters-paper.webp";
import neon from "../assets/thread-characters-neon.webp";
import { useLocalStorage } from "../hooks/useLocalStorage";

export const characterStyles = ["glazed", "paper", "neon"] as const;
const characterStyle = Schema.Literals(characterStyles);
// All three sheets use the same layout, so changing the finish preserves the
// thread's position, color and working motion.
export const characterSheets = { glazed, paper, neon };

export function useCharacterStyle() {
  return useLocalStorage("composer:character-style", "glazed", characterStyle);
}

export function useLegacyShapes() {
  return useLocalStorage("composer:legacy-shapes", false, Schema.Boolean);
}
