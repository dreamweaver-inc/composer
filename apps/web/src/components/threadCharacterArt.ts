// Rows in thread-characters.webp are part of saved thread identities. Each
// block of four rows has the same silhouettes in a new pose and palette.
const forms = [
  ["Atoll", "float", "sway", "glide"],
  ["Flint", "sway", "hop", "tilt"],
  ["Spore", "nod", "hop", "float"],
  ["Eddy", "rock", "glide", "sway"],
  ["Switch", "hop", "tilt", "nod"],
  ["Pip", "hop", "float", "rock"],
  ["Trellis", "bloom", "sway", "hop"],
  ["Hush", "tilt", "rock", "float"],
  ["Knot", "rock", "glide", "sway"],
  ["Sail", "sway", "hop", "tilt"],
  ["Pollen", "bloom", "hop", "sway"],
  ["Breaker", "glide", "float", "tilt"],
  ["Crimp", "hop", "tilt", "nod"],
  ["Cairn", "float", "bloom", "glide"],
  ["Strata", "tilt", "rock", "float"],
  ["Nova", "turn", "rock", "bloom"],
  ["Delta", "nod", "hop", "float"],
  ["Curl", "rock", "glide", "sway"],
  ["Gale", "sway", "hop", "tilt"],
  ["Lumen", "bloom", "sway", "hop"],
  ["Fluke", "bloom", "hop", "sway"],
  ["Relay", "glide", "float", "tilt"],
  ["Prism", "turn", "rock", "bloom"],
  ["Cove", "float", "sway", "glide"],
  ["Scallop", "sway", "hop", "tilt"],
  ["Orbit", "float", "bloom", "glide"],
  ["Fount", "bloom", "sway", "hop"],
  ["Clasp", "tilt", "rock", "float"],
  ["Silk", "rock", "tilt", "sway"],
  ["Spark", "bloom", "hop", "sway"],
  ["Pocket", "glide", "float", "tilt"],
  ["Helix", "rock", "glide", "sway"],
  ["Halo", "float", "sway", "glide"],
  ["Notch", "hop", "tilt", "nod"],
  ["Droplet", "hop", "float", "rock"],
  ["Bridge", "sway", "nod", "float"],
  ["Bramble", "turn", "rock", "bloom"],
  ["Keel", "rock", "glide", "sway"],
  ["Purl", "sway", "hop", "tilt"],
  ["Glint", "tilt", "rock", "float"],
  ["Chord", "bloom", "sway", "hop"],
  ["Pitch", "hop", "nod", "rock"],
  ["Taffy", "rock", "tilt", "sway"],
  ["Floe", "bloom", "sway", "hop"],
  ["Mistral", "glide", "float", "tilt"],
  ["Totem", "nod", "hop", "float"],
  ["Spur", "turn", "rock", "bloom"],
  ["Coronet", "hop", "tilt", "nod"],
] as const;

const columns = 12;
const temperaments = ["Curious", "Playful", "Watchful"] as const;
const rows = (forms.length * temperaments.length) / columns;
export const characterSheetSize = `${columns * 100}% ${rows * 100}%`;

export const characters = temperaments.flatMap((temperament, pose) =>
  forms.map(([name, ...motions], i) => {
    const index = pose * forms.length + i;
    const x = (index % columns) / (columns - 1);
    const y = Math.floor(index / columns) / (rows - 1);
    return {
      name: `${temperament} ${name}`,
      motion: motions[pose],
      position: `${x * 100}% ${y * 100}%`,
    };
  }),
);

export const silhouetteCount = forms.length;

// The original sheet uses one pose for each of its sixteen shapes.
export const legacyCharacters = [
  ["Sprout", "sway"],
  ["Arch", "hop"],
  ["Flare", "rock"],
  ["Bolt", "hop"],
  ["Bow", "sway"],
  ["Tide", "float"],
  ["Crown", "sway"],
  ["Pebble", "hop"],
  ["Cloud", "float"],
  ["Step", "sway"],
  ["Drop", "float"],
  ["Spin", "hop"],
  ["Saturn", "float"],
  ["Petal", "sway"],
  ["Loop", "rock"],
  ["Sail", "sway"],
] as const;
