import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import type { ClientSettings, SeatbeltChime } from "@t3tools/contracts/settings";
import { msg, type Msg } from "gt-react";

import completionUrl from "./assets/notification-completion.mp3";
import inputUrl from "./assets/notification-input.mp3";
import cabinBellUrl from "./assets/seatbelt/cabin-bell.mp3";
import softSwitchUrl from "./assets/seatbelt/soft-switch.mp3";
import classicPaUrl from "./assets/seatbelt/classic-pa.mp3";
import lowBronzeUrl from "./assets/seatbelt/low-bronze.mp3";
import roundToneUrl from "./assets/seatbelt/round-tone.mp3";
import vintageCabinUrl from "./assets/seatbelt/vintage-cabin.mp3";
import deepVelvetUrl from "./assets/seatbelt/deep-velvet.mp3";
import brightBellUrl from "./assets/seatbelt/bright-bell.mp3";
import longGlowUrl from "./assets/seatbelt/long-glow.mp3";
import clearSignalUrl from "./assets/seatbelt/clear-signal.mp3";
import { isElectron } from "./env";

const threadSounds = { completion: completionUrl, input: inputUrl };
const seatbeltSounds = {
  "cabin-bell": cabinBellUrl,
  "soft-switch": softSwitchUrl,
  "classic-pa": classicPaUrl,
  "low-bronze": lowBronzeUrl,
  "round-tone": roundToneUrl,
  "vintage-cabin": vintageCabinUrl,
  "deep-velvet": deepVelvetUrl,
  "bright-bell": brightBellUrl,
  "long-glow": longGlowUrl,
  "clear-signal": clearSignalUrl,
} satisfies Record<Exclude<SeatbeltChime, "off">, string>;
const notificationSounds = { ...threadSounds, ...seatbeltSounds };

export const DEFAULT_SEATBELT_SOUND = "round-tone";

export function selectedSeatbeltChime(settings: ClientSettings): SeatbeltChime {
  return settings.seatbeltChime ?? (isElectron ? DEFAULT_SEATBELT_SOUND : "off");
}

type NotificationMode = ClientSettings["notificationMode"];
export const NOTIFICATION_MODE_LABELS = {
  off: msg({ context: "notification setting, no notifications or sound" })`Off`,
  notifications: msg("Notifications only"),
  sound: msg("Sound only"),
  "notifications-and-sound": msg("Notifications with sound"),
} satisfies Record<NotificationMode, string | Msg>;

export function hasNotificationSound(mode: NotificationMode) {
  return mode === "sound" || mode === "notifications-and-sound";
}

export function hasDesktopNotifications(mode: NotificationMode) {
  return mode === "notifications" || mode === "notifications-and-sound";
}

const TAG_HASH_OFFSET_BASIS = 0xcbf29ce484222325n;
const TAG_HASH_PRIME = 0x100000001b3n;
const TAG_HASH_MASK = 0xffffffffffffffffn;

/** Windows drops toast notifications with the 73-character environment/thread tag. */
export function threadNotificationTag(environmentId: EnvironmentId, threadId: ThreadId): string {
  const key = `${environmentId}:${threadId}`;
  let hash = TAG_HASH_OFFSET_BASIS;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= BigInt(key.charCodeAt(index));
    hash = (hash * TAG_HASH_PRIME) & TAG_HASH_MASK;
  }
  return hash.toString(16).padStart(16, "0");
}

let originalFavicon: HTMLLinkElement | undefined;
let badgeFavicon: HTMLLinkElement | undefined;

export function setNotificationBadge(count: number) {
  const bridge = window.desktopBridge;
  let image: string | null = null;
  if (count > 0 && (!bridge || bridge.getClientPlatform() === "win32")) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const context = canvas.getContext("2d");
    if (context) {
      context.fillStyle = "#e5484d";
      context.beginPath();
      context.arc(32, 32, 28, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "white";
      context.font = `600 ${count > 9 ? 30 : 40}px "Segoe UI", sans-serif`;
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(count > 9 ? "9+" : String(count), 32, 34);
      image = canvas.toDataURL("image/png");
    }
  }
  if (!bridge) {
    if (image) {
      if (!badgeFavicon) {
        originalFavicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]') ?? undefined;
        badgeFavicon = document.createElement("link");
        badgeFavicon.rel = "icon";
        badgeFavicon.type = "image/png";
        badgeFavicon.sizes.value = "64x64";
        originalFavicon?.remove();
        document.head.append(badgeFavicon);
      }
      badgeFavicon.href = image;
    } else if (badgeFavicon) {
      badgeFavicon.remove();
      badgeFavicon = undefined;
      if (originalFavicon) document.head.append(originalFavicon);
      originalFavicon = undefined;
    }
  }
  void bridge?.setNotificationBadge({ count, image }).catch(() => undefined);
}

let audioContext: AudioContext | undefined;
const buffers = new Map<string, Promise<AudioBuffer>>();
/** When each sound's current playback ends, on the audio context's clock. */
const playingUntil = new Map<string, number>();

function loadNotificationBuffer(context: AudioContext, url: string): Promise<AudioBuffer> {
  let buffer = buffers.get(url);
  if (!buffer) {
    buffer = fetch(url)
      .then((response) => response.arrayBuffer())
      .then((data) => context.decodeAudioData(data))
      .catch((error: unknown) => {
        buffers.delete(url);
        throw error;
      });
    buffers.set(url, buffer);
  }
  return buffer;
}

/** Called from a gesture so browsers allow later background playback. */
export function unlockNotificationAudio(chime: SeatbeltChime = "off") {
  if (typeof AudioContext === "undefined" || audioContext?.state === "running") return;
  const firstUnlock = audioContext === undefined;
  audioContext ??= new AudioContext();
  const ready = audioContext.resume().catch(() => undefined);
  if (firstUnlock) {
    const urls = Object.values(threadSounds);
    if (chime !== "off") urls.push(seatbeltSounds[chime]);
    for (const url of urls) {
      void loadNotificationBuffer(audioContext, url).catch(() => undefined);
    }
  }
  return ready;
}

export async function playNotificationSound(
  kind: keyof typeof notificationSounds,
  shouldPlay: () => boolean,
) {
  if (!audioContext || audioContext.state !== "running") return;
  const context = audioContext;
  const url = notificationSounds[kind];
  try {
    const decoded = await loadNotificationBuffer(context, url);
    if (!shouldPlay() || context.state !== "running") return;
    // Coalesce same-sound bursts after decode to avoid clipping.
    if (context.currentTime < (playingUntil.get(url) ?? 0)) return;
    const source = context.createBufferSource();
    source.buffer = decoded;
    source.connect(context.destination);
    source.start();
    playingUntil.set(url, context.currentTime + decoded.duration);
  } catch {
    // A failed load is retried on the next alert.
  }
}
