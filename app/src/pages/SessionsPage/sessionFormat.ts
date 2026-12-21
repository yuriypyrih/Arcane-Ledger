import { getUserPreferences } from "../../api/auth";
import { useEffect, useState } from "react";

export function getBrowserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

let savedZone: string | null = null;
let savedZonePromise: Promise<string> | null = null;

/** The account's saved time zone, loaded once. Falls back to the browser's zone. */
export function useSessionTimeZone() {
  const [zone, setZone] = useState(savedZone ?? getBrowserTimeZone());

  useEffect(() => {
    if (savedZone) {
      return;
    }

    savedZonePromise ??= getUserPreferences({ suppressFailureToast: true })
      .then(({ preferences }) => {
        const value = (preferences as { timeZone?: string }).timeZone;

        savedZone = value && value !== "UTC" ? value : getBrowserTimeZone();

        return savedZone;
      })
      .catch(() => getBrowserTimeZone());
    void savedZonePromise.then(setZone);
  }, []);

  return zone;
}

export function setCachedSessionTimeZone(zone: string) {
  savedZone = zone;
  savedZonePromise = Promise.resolve(zone);
}

function safeFormat(options: Intl.DateTimeFormatOptions, date: Date, zone: string) {
  try {
    return new Intl.DateTimeFormat(undefined, { ...options, timeZone: zone }).format(date);
  } catch {
    return new Intl.DateTimeFormat(undefined, options).format(date);
  }
}

export function formatSessionTime(iso: string, zone: string) {
  return safeFormat(
    {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    },
    new Date(iso),
    zone
  );
}

export function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  return [hours ? `${hours} h` : "", rest ? `${rest} min` : ""].filter(Boolean).join(" ");
}

/** Value for <input type="datetime-local"> in the browser's own zone. */
export function toLocalInputValue(iso: string) {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, "0");

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
