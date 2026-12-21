import type {
  DiceRollerBehaviorPreference,
  ThemeModePreference,
  UserPreferences
} from "../types/preferences.js";
import type { UserDocument } from "../models/User.js";

export const DEFAULT_USER_TIME_ZONE = "UTC";

export const defaultUserPreferences: UserPreferences = {
  diceRollerBehavior: "full_auto",
  broadLayout: false,
  themeMode: "light",
  timeZone: DEFAULT_USER_TIME_ZONE,
  emailNewSession: true,
  emailReschedule: true
};

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function normalizeDiceRollerBehaviorPreference(value: unknown): DiceRollerBehaviorPreference {
  if (value === "full_manual" || value === "manual_with_roller" || value === "full_auto") {
    return value;
  }

  return defaultUserPreferences.diceRollerBehavior;
}

function normalizeThemeModePreference(value: unknown): ThemeModePreference {
  if (value === "light" || value === "dark") {
    return value;
  }

  return defaultUserPreferences.themeMode;
}

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    return false;
  }

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function normalizeTimeZone(value: unknown, fallback: string): string {
  return isValidTimeZone(value) ? value : fallback;
}

export function normalizeUserPreferences(value: unknown): UserPreferences {
  if (!isObjectRecord(value)) {
    return { ...defaultUserPreferences };
  }

  return {
    diceRollerBehavior: normalizeDiceRollerBehaviorPreference(value.diceRollerBehavior),
    broadLayout: normalizeBoolean(value.broadLayout, defaultUserPreferences.broadLayout),
    themeMode: normalizeThemeModePreference(value.themeMode),
    timeZone: normalizeTimeZone(value.timeZone, DEFAULT_USER_TIME_ZONE),
    emailNewSession: normalizeBoolean(value.emailNewSession, defaultUserPreferences.emailNewSession),
    emailReschedule: normalizeBoolean(value.emailReschedule, defaultUserPreferences.emailReschedule)
  };
}

export function mergeUserPreferences(
  currentPreferences: unknown,
  preferenceUpdates: unknown
): UserPreferences {
  const current = normalizeUserPreferences(currentPreferences);

  if (!isObjectRecord(preferenceUpdates)) {
    return current;
  }

  return normalizeUserPreferences({
    ...current,
    ...preferenceUpdates,
    timeZone:
      preferenceUpdates.timeZone !== undefined
        ? normalizeTimeZone(preferenceUpdates.timeZone, current.timeZone)
        : current.timeZone
  });
}

function areUserPreferencesNormalized(value: unknown, preferences: UserPreferences): boolean {
  if (!isObjectRecord(value)) {
    return false;
  }

  return (
    value.diceRollerBehavior === preferences.diceRollerBehavior &&
    value.broadLayout === preferences.broadLayout &&
    value.themeMode === preferences.themeMode &&
    value.timeZone === preferences.timeZone &&
    value.emailNewSession === preferences.emailNewSession &&
    value.emailReschedule === preferences.emailReschedule
  );
}

export async function ensureUserPreferences(user: UserDocument): Promise<UserPreferences> {
  const preferences = normalizeUserPreferences(user.preferences);

  if (!areUserPreferencesNormalized(user.preferences, preferences)) {
    user.preferences = preferences;
    await user.save({ validateModifiedOnly: true });
  }

  return preferences;
}
