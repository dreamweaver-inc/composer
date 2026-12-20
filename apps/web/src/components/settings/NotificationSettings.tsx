import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import { SeatbeltChime } from "@t3tools/contracts/settings";
import * as Schema from "effect/Schema";
import { type Msg, msg, useGT, useMessages } from "gt-react";
import { Volume2Icon } from "lucide-react";
import { useState } from "react";

import {
  DEFAULT_SEATBELT_SOUND,
  hasDesktopNotifications,
  hasNotificationSound,
  NOTIFICATION_MODE_LABELS,
  playNotificationSound,
  selectedSeatbeltChime,
  unlockNotificationAudio,
} from "../../threadNotifications";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

const isSeatbeltChime = Schema.is(SeatbeltChime);
const chimeLabels = {
  off: NOTIFICATION_MODE_LABELS.off,
  "cabin-bell": msg("Cabin bell"),
  "soft-switch": msg("Soft switch"),
  "classic-pa": msg("Classic PA"),
  "low-bronze": msg("Low bronze"),
  "round-tone": msg("Round tone"),
  "vintage-cabin": msg("Vintage cabin"),
  "deep-velvet": msg("Deep velvet"),
  "bright-bell": msg("Bright bell"),
  "long-glow": msg("Long glow"),
  "clear-signal": msg("Clear signal"),
} satisfies Record<SeatbeltChime, string | Msg>;

export function SeatbeltChimeSettings() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const m = useMessages();
  const chime = useScopedSettings(selectedSeatbeltChime);
  const updateSettings = useUpdateScopedSettings();
  const label = (value: SeatbeltChime) =>
    value === "off"
      ? m(chimeLabels.off)
      : `${String(SeatbeltChime.literals.indexOf(value)).padStart(2, "0")} · ${m(chimeLabels[value])}`;

  return (
    <SettingsRow
      {...searchableSetting("seatbelt-chime")}
      description={gt`Play an airplane chime when an agent needs input or approval, even if thread notifications are off.`}
      control={
        <div className="flex w-full items-center gap-2">
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={gt`Preview seatbelt chime`}
            title={gt`Preview seatbelt chime`}
            onClick={async () => {
              const sound = chime === "off" ? DEFAULT_SEATBELT_SOUND : chime;
              await unlockNotificationAudio(sound);
              await playNotificationSound(sound, () => true);
            }}
          >
            <Volume2Icon />
          </Button>
          <Select
            value={chime}
            onValueChange={(value) => {
              if (!isSeatbeltChime(value)) return;
              if (value !== "off") void unlockNotificationAudio(value);
              updateSettings({ seatbeltChime: value });
            }}
          >
            <SelectTrigger size="sm" className="w-full sm:w-56" aria-label={gt`Seatbelt chime`}>
              <SelectValue>{label(chime)}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {SeatbeltChime.literals.map((value) => (
                <SelectItem key={value} hideIndicator value={value}>
                  {label(value)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
      }
    />
  );
}

export function NotificationSettings() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const m = useMessages();
  const mode = useScopedSettings((settings) => settings.notificationMode);
  const updateSettings = useUpdateScopedSettings();
  const [permissionMessage, setPermissionMessage] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);

  return (
    <SettingsRow
      {...searchableSetting("thread-notifications")}
      description={
        permissionMessage ??
        gt`System alerts when a thread finishes, fails, or needs input or approval. Applies to this device while T3 Code is open.`
      }
      control={
        <Select
          value={mode}
          disabled={requesting}
          onValueChange={async (value) => {
            if (
              value !== "off" &&
              value !== "notifications" &&
              value !== "sound" &&
              value !== "notifications-and-sound"
            )
              return;
            setPermissionMessage(null);
            if (hasNotificationSound(value)) void unlockNotificationAudio();
            if (hasDesktopNotifications(value)) {
              if (typeof Notification === "undefined" || !window.isSecureContext) {
                setPermissionMessage(
                  gt`Notifications need a supported browser over HTTPS, or the desktop app. Sound only is still available.`,
                );
                return;
              }
              setRequesting(true);
              const permission = await settlePromise(() => Notification.requestPermission());
              setRequesting(false);
              if (permission._tag === "Failure") {
                setPermissionMessage(
                  gt`Notifications are unavailable in this browser. Sound only is still available.`,
                );
                return;
              }
              if (permission.value !== "granted") {
                setPermissionMessage(
                  gt`Allow notifications in your browser or system settings, then choose this option again. Sound only is still available.`,
                );
                return;
              }
            }
            updateSettings({ notificationMode: value });
          }}
        >
          <SelectTrigger size="sm" className="w-full sm:w-56" aria-label={gt`Thread notifications`}>
            <SelectValue>{m(NOTIFICATION_MODE_LABELS[mode])}</SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {Object.entries(NOTIFICATION_MODE_LABELS).map(([value, label]) => (
              <SelectItem key={value} hideIndicator value={value}>
                {m(label)}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}
