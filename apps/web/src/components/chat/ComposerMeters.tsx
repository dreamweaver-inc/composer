import type { ServerProvider, ServerProviderUsageWindow } from "@t3tools/contracts";
import {
  planUsageWindows,
  elapsedShare,
  windowLimitsModel,
  type LimitPoolWindow,
} from "@t3tools/shared/usageLimits";
import { formatDuration, limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import { useGT, useMessages } from "gt-react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { cn } from "../../lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { ThreadDetailsUsageInput } from "./ThreadDetailsUsage";
import {
  nextPoolReset,
  resolveThreadDetailsLimits,
  resolveThreadHttpQuotas,
} from "./ThreadDetailsUsage.logic";

type UsageWindow = ServerProviderUsageWindow | LimitPoolWindow;

function reading(window: UsageWindow, model: string | null, now: number) {
  const pooled = "members" in window;
  const source = pooled ? window.members[0]?.window : window;
  if (!source || !windowLimitsModel(source, model)) return null;
  if (source.modelIds && (!model || !source.modelIds.includes(model))) return null;
  if (source.providerIds && (!model || !source.providerIds.includes(model.split("/")[0]!)))
    return null;
  const reset = pooled
    ? nextPoolReset(window, now)?.at
    : window.resetsAt
      ? Date.parse(window.resetsAt)
      : undefined;
  if (reset && reset <= now) return null;
  if (pooled && !reset && window.resets.length && window.resets.every((clock) => clock.at <= now))
    return null;
  const elapsed = pooled
    ? window.paceRemainingPercent === null
      ? null
      : 1 - window.paceRemainingPercent / 100
    : elapsedShare(window, now);
  const used = window.usedPercent;
  const pace = elapsed === null ? null : 100 * elapsed;
  return { label: window.label, minutes: source.windowDurationMins, used, pace, reset };
}

function relevantLimit(
  usage: ThreadDetailsUsageInput,
  providers: readonly ServerProvider[],
  now: number,
) {
  const { providerInstanceId, model, sources } = usage;
  const resolved = resolveThreadDetailsLimits(providerInstanceId, model, providers, sources, now);
  const limits = resolved?.kind === "instance" ? resolved.limits : undefined;
  const driver = providers.find((provider) => provider.instanceId === providerInstanceId)?.driver;
  const windows =
    resolved?.kind === "pool"
      ? resolved.windows
      : limits && !limitsNotice(limits)
        ? planUsageWindows(driver, limits.windows)
        : [];
  const quotas = resolveThreadHttpQuotas(providerInstanceId, sources);
  const hasClaudePlan =
    driver === "claudeAgent" && windows.some(({ id }) => id === "five_hour" || id === "seven_day");
  // A spent limit wins. Otherwise show the window furthest ahead of even use.
  return [...windows, ...quotas.map((quota) => quota.window)]
    .filter((entry) => !hasClaudePlan || entry.id !== "monthly_spend")
    .map((entry) => reading(entry, model, now))
    .filter((entry) => entry !== null)
    .sort(
      (a, b) =>
        Number(b.used >= 100) - Number(a.used >= 100) ||
        Number(b.pace !== null) - Number(a.pace !== null) ||
        b.used - (b.pace ?? 0) - (a.used - (a.pace ?? 0)) ||
        b.used - a.used,
    )[0];
}

// Context has a fixed ceiling. Usage also has a clock, so spending ahead
// of the reset pace can need attention even early in the window.
function meterTone(used: number, pace?: number | null) {
  if (pace == null) return used >= 90 ? "high" : used >= 70 ? "watch" : "normal";
  const ahead = used - pace;
  return used >= 95 || ahead >= 20 ? "high" : used >= 85 || ahead >= 5 ? "watch" : "normal";
}

function Meter({
  label,
  detail,
  value,
  used,
  pace,
}: {
  label: string;
  detail: string;
  value?: string;
  used: number;
  pace?: number | null;
}) {
  const tone = meterTone(used, pace);
  return (
    <SharedTooltipTrigger
      label={detail}
      render={
        <span
          role="meter"
          aria-label={label}
          aria-valuenow={Math.round(used)}
          aria-valuetext={detail}
          aria-valuemin={0}
          aria-valuemax={100}
          className={cn(
            "grid min-w-0 gap-1 py-1 text-2xs leading-3 tabular-nums @max-[27rem]/footer:text-3xs",
            value ? "min-w-max flex-[1.4]" : "flex-1 @max-[24rem]/footer:min-w-max",
          )}
        />
      }
    >
      <span className="flex justify-between gap-1 text-muted-foreground">
        <span
          className={cn(
            "truncate",
            value ? "@max-[37rem]/footer:hidden" : "@max-[31rem]/footer:hidden",
          )}
        >
          {label}
        </span>
        <bdi className="shrink-0 font-medium text-foreground/90">
          {value ?? `${Math.round(used)}%`}
        </bdi>
      </span>
      <span className="relative h-1 rounded-full bg-foreground/12">
        <span
          className={cn(
            "block h-full rounded-full",
            tone === "high"
              ? "bg-meter-high"
              : tone === "watch"
                ? "bg-meter-watch"
                : "bg-foreground",
          )}
          style={{ width: `${used}%` }}
        />
        {pace != null ? (
          <span
            className="absolute -inset-y-[3px] w-[1.5px] -translate-x-1/2 rounded-full bg-foreground ring-1 ring-background/80"
            style={{ left: `${pace}%` }}
          />
        ) : null}
      </span>
    </SharedTooltipTrigger>
  );
}

export function ComposerMeters({
  usage,
  providers,
  newChat,
}: {
  newChat: boolean;
  usage: ThreadDetailsUsageInput;
  providers: readonly ServerProvider[];
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useFormattingLocale();
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const limit = relevantLimit(usage, providers, now);
  const context = usage.contextWindow;
  const max = context?.maxTokens;
  const minutes = limit?.minutes;
  const duration = minutes
    ? new Intl.NumberFormat(locale, {
        style: "unit",
        unit: minutes % 1440 === 0 ? "day" : minutes % 60 === 0 ? "hour" : "minute",
        unitDisplay: "narrow",
      }).format(minutes % 1440 === 0 ? minutes / 1440 : minutes % 60 === 0 ? minutes / 60 : minutes)
    : null;
  // A new draft is empty. An older conversation without a provider reading is unknown.
  const measured = context && max != null && max > 0;
  const showContext = measured || newChat;
  if (!showContext && !limit) return null;
  return (
    <div
      data-composer-meters=""
      className={cn(
        "me-3 flex shrink-0 gap-4 whitespace-nowrap @max-[32rem]/footer:me-1.5 @max-[32rem]/footer:gap-2 @max-[24rem]/footer:min-w-max @max-[24rem]/footer:gap-1.5 @max-[24rem]/footer:tracking-tight",
        showContext && limit
          ? "w-[clamp(10rem,calc(100cqw_-_18rem),20rem)] @max-[24rem]/footer:w-[clamp(8rem,calc(100cqw_-_11rem),10rem)]"
          : showContext
            ? "w-46 @max-[37rem]/footer:w-32"
            : "w-32 @max-[31rem]/footer:w-16",
      )}
    >
      {measured ? (
        <Meter
          label={gt`Context`}
          value={`${context.usedTokens.toLocaleString(locale)} / ${max.toLocaleString(locale)}`}
          used={Math.min(100, Math.max(0, (context.usedTokens / max) * 100))}
          detail={gt`${{ used: context.usedTokens.toLocaleString(locale) }} of ${{ max: max.toLocaleString(locale) }} tokens`}
        />
      ) : newChat ? (
        <Meter label={gt`Context`} value="0" used={0} detail={gt`${{ used: "0" }} tokens`} />
      ) : null}
      {limit ? (
        <Meter
          label={duration ? gt`${{ duration }} Usage` : limit.label}
          used={limit.used}
          pace={limit.pace}
          detail={[
            gt`${{ label: limit.label }}: ${{ used: Math.round(limit.used) }}% used`,
            limit.pace === null
              ? null
              : gt`Even pace: ${{ elapsed: Math.round(limit.pace) }}% used by now`,
            limit.reset
              ? gt`Resets in ${{ duration: formatDuration(limit.reset - now, m) }}`
              : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        />
      ) : null}
    </div>
  );
}
