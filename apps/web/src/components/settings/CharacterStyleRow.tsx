import { Switch } from "../ui/switch";
import { msg, useMessages, useGT } from "gt-react";
import { characters, characterSheetSize } from "../threadCharacterArt";
import {
  characterSheets,
  characterStyles,
  useCharacterStyle,
  useLegacyShapes,
} from "../threadCharacterStyle";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const labels = {
  glazed: msg("Glazed"),
  paper: msg("Cut paper"),
  neon: msg("Neon outline"),
};

export function CharacterStyleRow() {
  const [current, choose] = useCharacterStyle();
  const gt = useGT();
  const m = useMessages();
  const [legacy, setLegacy] = useLegacyShapes();
  const toggle = useSearchableSetting()("legacy-shapes");
  const setting = useSearchableSetting()("character-style");
  const sample = (style: (typeof characterStyles)[number]) => (
    <span className="flex min-w-0 items-center gap-2">
      <span
        aria-hidden
        className="size-4.5 shrink-0"
        style={{
          backgroundImage: `url("${characterSheets[style]}")`,
          backgroundSize: characterSheetSize,
          backgroundPosition: characters[84]!.position,
        }}
      />
      <span className="truncate">{m(labels[style])}</span>
    </span>
  );
  return (
    <>
      <SettingsRow
        {...setting}
        devicePreference
        control={
          <div className="w-full sm:w-40">
            <Select
              disabled={legacy}
              value={current}
              onValueChange={(value) => {
                if (value !== null) choose(value);
              }}
            >
              <SelectTrigger size="sm" aria-label={setting.title} data-character-style={current}>
                <SelectValue>{sample(current)}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {characterStyles.map((style) => (
                  <SelectItem key={style} value={style} label={m(labels[style])}>
                    {sample(style)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        }
      />
      <SettingsRow
        {...toggle}
        devicePreference
        description={gt`Use the original 16 for every agent. Turn off to restore your current set.`}
        control={<Switch checked={legacy} onCheckedChange={setLegacy} aria-label={toggle.title} />}
      />
    </>
  );
}
