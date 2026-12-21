import { useEffect } from "react";
import { getUserPreferences, saveUserPreferences } from "../api/auth";
import { getBrowserTimeZone, setCachedSessionTimeZone } from "../pages/SessionsPage/sessionFormat";
import { useAppSelector } from "../store";

const DONE_KEY = "arcane-ledger.time-zone-autofill";

/**
 * Once per device: if the saved time zone is still the default UTC and this browser reports
 * a different zone, save the browser's zone. After that the account setting is never
 * overwritten again, so someone who really wants UTC can choose it.
 */
function TimeZoneAutoFill() {
  const status = useAppSelector((state) => state.auth.status);
  const sessionVerified = useAppSelector((state) => state.auth.sessionVerified);

  useEffect(() => {
    if (status !== "authenticated" || !sessionVerified) {
      return;
    }

    try {
      if (localStorage.getItem(DONE_KEY)) {
        return;
      }
    } catch {
      return;
    }

    const browserZone = getBrowserTimeZone();

    void (async () => {
      try {
        const { preferences } = await getUserPreferences({ suppressFailureToast: true });
        const saved = (preferences as unknown as { timeZone?: string }).timeZone;

        if (saved === "UTC" && browserZone !== "UTC") {
          await saveUserPreferences({ timeZone: browserZone } as never, { suppressFailureToast: true });
          setCachedSessionTimeZone(browserZone);
        }

        localStorage.setItem(DONE_KEY, "1");
      } catch {
        // Try again on the next visit.
      }
    })();
  }, [status, sessionVerified]);

  return null;
}

export default TimeZoneAutoFill;
