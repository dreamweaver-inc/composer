import * as Hash from "effect/Hash";
import { silhouetteCount } from "./threadCharacterArt.ts";
import { characterMetrics, legacyMetrics } from "./threadCharacterMetrics.generated.ts";

function createSelection(metrics: typeof characterMetrics, shapes: number) {
  const distances = metrics.map(([, encoded]) => atob(encoded));
  const count = metrics.length;
  const variantHue = (index: number) => Math.floor(index / count) * 137.507764;

  function characterHue(index: number) {
    return metrics[index % count]![0] + variantHue(index);
  }

  // Opposite hues add roughly as much separation as two very different outlines.
  // Squared distances preserve the same ordering without a square root for every comparison.
  function distanceSquared(a: number, b: number) {
    const i = a % count;
    const j = b % count;
    const shape = i === j ? 0 : distances[Math.max(i, j)]!.charCodeAt(Math.min(i, j)) / 255;
    const color = 0.44 * Math.sin(((characterHue(a) - characterHue(b)) * Math.PI) / 360);
    return shape * shape + color * color;
  }

  type Assignments = Readonly<Record<string, number>>;

  function assignCharacters(
    saved: Record<string, number>,
    keys: readonly string[],
    lineup: Iterable<string>,
    previous: Assignments,
  ) {
    const used = new Set(Object.values(saved));
    const nearby: number[] = [];
    const frequency = new Uint32Array(shapes);
    // Score each available candidate once per neighbor, even when rerolling an entire book.
    let base = Math.floor(used.size / count) * count;
    const nearest = new Float64Array(count).fill(Infinity);
    const totals = new Float64Array(count);
    const compare = (other: number) => {
      for (let i = 0; i < count; i++) {
        if (used.has(base + i)) continue;
        const distance = distanceSquared(base + i, other);
        nearest[i] = Math.min(nearest[i]!, distance);
        totals[i] = totals[i]! + distance;
      }
    };
    const add = (index: number) => {
      compare(index);
      nearby.push(index);
      const shape = index % shapes;
      frequency[shape] = frequency[shape]! + 1;
    };
    for (const key of lineup) {
      const index = saved[key];
      if (index !== undefined) add(index);
    }
    // Start a recolored set only after exhausting the current sheet.
    for (const key of keys) {
      if (saved[key] !== undefined) continue;
      // Consider all available poses of every fresh shape. Maximize distance from the
      // closest neighbor first, then RMS separation from the rest of the lineup.
      if (used.size >= base + count) {
        base += count;
        nearest.fill(Infinity);
        totals.fill(0);
        nearby.forEach(compare);
      }
      const start = (Hash.string(key) >>> 0) % count;
      let best = -1;
      let repeats = Infinity;
      let separation = -1;
      let sum = -1;
      for (let offset = 0; offset < count; offset++) {
        const tile = (start + offset) % count;
        const index = base + tile;
        if (used.has(index)) continue;
        if (previous[key] === index && used.size + 1 < base + count) continue;
        const uses = frequency[index % shapes]!;
        if (uses > repeats) continue;
        const closest = nearest[tile]!;
        const total = totals[tile]!;
        if (uses < repeats || closest > separation || (closest === separation && total > sum)) {
          best = index;
          repeats = uses;
          separation = closest;
          sum = total;
        }
      }
      saved[key] = best;
      used.add(best);
      add(best);
    }
    return saved;
  }

  return { assignCharacters, variantHue, characterHue };
}
export const modernSelection = createSelection(characterMetrics, silhouetteCount);
export const legacySelection = createSelection(legacyMetrics, legacyMetrics.length);
