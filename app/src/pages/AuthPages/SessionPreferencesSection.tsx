import { Mail } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { getUserPreferences, saveUserPreferences } from "../../api/auth";
import { getBrowserTimeZone, setCachedSessionTimeZone } from "../SessionsPage/sessionFormat";
import type { Preferences } from "../../types/preferences";
import styles from "./AuthPages.module.css";

type SessionPreferences = {
  timeZone: string;
  emailNewSession: boolean;
  emailReschedule: boolean;
};

function listTimeZones() {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };

  try {
    return intl.supportedValuesOf?.("timeZone") ?? [];
  } catch {
    return [];
  }
}

function SessionPreferencesSection() {
  const [prefs, setPrefs] = useState<SessionPreferences | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const browserZone = getBrowserTimeZone();
  const zones = useMemo(() => {
    const all = new Set(["UTC", browserZone, ...listTimeZones()]);

    if (prefs?.timeZone) {
      all.add(prefs.timeZone);
    }

    return [...all].sort();
  }, [browserZone, prefs?.timeZone]);

  useEffect(() => {
    getUserPreferences({ suppressFailureToast: true })
      .then(({ preferences }) => setPrefs(preferences as unknown as SessionPreferences))
      .catch(() => setMessage("Session settings could not be loaded."));
  }, []);

  async function change(patch: Partial<SessionPreferences>) {
    if (!prefs) {
      return;
    }

    const previous = prefs;

    setPrefs({ ...prefs, ...patch });
    setMessage(null);

    try {
      await saveUserPreferences(patch as Partial<Preferences>, { suppressFailureToast: true });

      if (patch.timeZone) {
        setCachedSessionTimeZone(patch.timeZone);
      }
    } catch {
      setPrefs(previous);
      setMessage("That change could not be saved.");
    }
  }

  return (
    <section className={styles.accountSection} aria-labelledby="session-prefs-title">
      <div className={styles.accountSectionHeader}>
        <span className={styles.accountSectionIcon}><Mail size={20} aria-hidden="true" /></span>
        <div>
          <p className={styles.eyebrow}>Sessions</p>
          <h2 id="session-prefs-title" className={styles.accountSectionTitle}>Session emails and time zone</h2>
        </div>
      </div>
      {message ? <p role="alert">{message}</p> : null}
      {prefs ? (
        <>
          <label style={{ alignItems: "flex-start", display: "flex", gap: "0.7rem", minWidth: 0 }}>
            <input type="checkbox" checked={prefs.emailNewSession} onChange={(event) => void change({ emailNewSession: event.target.checked })} />
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}><b>A new session is scheduled</b><br />When your GM creates a session in a campaign you play in.</span>
          </label>
          <label style={{ alignItems: "flex-start", display: "flex", gap: "0.7rem", minWidth: 0 }}>
            <input type="checkbox" checked={prefs.emailReschedule} onChange={(event) => void change({ emailReschedule: event.target.checked })} />
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}><b>A session is rescheduled</b><br />When the time changes. Your earlier answer is cleared, so you answer again.</span>
          </label>
          <label style={{ display: "grid", gap: "0.3rem", minWidth: 0 }}>
            <b>Time zone</b>
            <select value={prefs.timeZone} onChange={(event) => void change({ timeZone: event.target.value })} style={{ boxSizing: "border-box", maxWidth: "100%", minHeight: 42, padding: "0 0.5rem", width: "100%" }}>
              {zones.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
            </select>
            <small>Used for session times in the app and in emails. This browser reports {browserZone}.</small>
          </label>
          {prefs.timeZone !== browserZone ? (
            <button type="button" onClick={() => void change({ timeZone: browserZone })} style={{ justifySelf: "start", minHeight: 40, padding: "0 1rem" }}>
              Use this browser&apos;s time zone
            </button>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

export default SessionPreferencesSection;
