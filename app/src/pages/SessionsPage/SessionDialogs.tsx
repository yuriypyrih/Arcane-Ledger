import { useState, type FormEvent } from "react";
import {
  createCampaignSession,
  runCampaignSessionAction,
  setSessionAttendance,
  updateCampaignSession,
  type OwnerSessionRecord,
  ApiRequestFailedError
} from "../../api";
import { getBrowserTimeZone, toLocalInputValue } from "./sessionFormat";
import styles from "./SessionsPage.module.css";

const DURATIONS = [60, 90, 120, 150, 180, 210, 240, 300, 360];

function errorText(error: unknown) {
  if (error instanceof ApiRequestFailedError && error.code === "SESSION_REVISION_CONFLICT") {
    return "This session was changed by someone else. Reload to see the latest.";
  }

  return error instanceof Error ? error.message : "Something went wrong.";
}

type FormProps = {
  campaignId: string;
  campaignName: string;
  session: OwnerSessionRecord | null;
  onClose: () => void;
  onSaved: () => void;
};

export function SessionFormDialog({
  campaignId,
  campaignName,
  session,
  onClose,
  onSaved
}: FormProps) {
  const [title, setTitle] = useState(session?.title ?? "");
  const [when, setWhen] = useState(session ? toLocalInputValue(session.scheduledAt) : "");
  const [duration, setDuration] = useState(session?.durationMinutes ?? 180);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answered = session
    ? session.availability.totals.yes +
      session.availability.totals.maybe +
      session.availability.totals.no
    : 0;
  const timeChanged = Boolean(
    session && when && new Date(when).toISOString() !== new Date(session.scheduledAt).toISOString()
  );

  function addOneWeek() {
    if (when) {
      const next = new Date(when);

      next.setDate(next.getDate() + 7);
      setWhen(toLocalInputValue(next.toISOString()));
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();

    if (!title.trim() || !when) {
      setError("Add a title and a time.");

      return;
    }

    setSaving(true);
    setError(null);

    try {
      const input = {
        title: title.trim(),
        scheduledAt: new Date(when).toISOString(),
        durationMinutes: duration
      };

      if (session) {
        await updateCampaignSession(
          campaignId,
          session.id,
          { ...input, revision: session.revision },
          { suppressFailureToast: true }
        );
      } else {
        await createCampaignSession(campaignId, input, { suppressFailureToast: true });
      }

      onSaved();
    } catch (caught) {
      setError(errorText(caught));
      setSaving(false);
    }
  }

  return (
    <div className={styles.overlay} role="presentation">
      <form
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="session-form-title"
        onSubmit={submit}
      >
        <h2 id="session-form-title" className={styles.dialogTitle}>
          {session ? "Edit session" : "New session"}
        </h2>
        <p className={styles.muted}>{campaignName}</p>
        {error ? (
          <p className={styles.errorBanner} role="alert">
            {error}
          </p>
        ) : null}
        <label className={styles.field}>
          <span>Title</span>
          <input
            value={title}
            maxLength={120}
            onChange={(event) => setTitle(event.target.value)}
            autoFocus
          />
        </label>
        <label className={styles.field}>
          <span>Date and time</span>
          <input
            type="datetime-local"
            value={when}
            onChange={(event) => setWhen(event.target.value)}
          />
          <small className={styles.muted}>
            Entered in this browser&apos;s time zone: {getBrowserTimeZone()}.
          </small>
        </label>
        <button type="button" className={styles.linkButton} onClick={addOneWeek} disabled={!when}>
          + Add one week
        </button>
        <label className={styles.field}>
          <span>Length</span>
          <select value={duration} onChange={(event) => setDuration(Number(event.target.value))}>
            {[...new Set([...DURATIONS, duration])]
              .sort((a, b) => a - b)
              .map((minutes) => (
                <option key={minutes} value={minutes}>
                  {Math.floor(minutes / 60)} h {minutes % 60 ? `${minutes % 60} min` : ""}
                </option>
              ))}
          </select>
        </label>
        {session && timeChanged ? (
          <p className={styles.warnBanner}>
            <b>Changing the time clears answers.</b> {answered} player
            {answered === 1 ? " has" : "s have"} answered. Players are emailed and asked to answer
            again. Reschedule emails go out at most once a minute.
          </p>
        ) : null}
        <div className={styles.dialogActions}>
          <button type="button" className={styles.ghostButton} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={styles.primaryButton} disabled={saving}>
            {session ? "Save changes" : "Create session"}
          </button>
        </div>
      </form>
    </div>
  );
}

type EndProps = {
  campaignId: string;
  session: OwnerSessionRecord;
  onClose: () => void;
  onEnded: () => void;
};

export function EndSessionDialog({ campaignId, session, onClose, onEnded }: EndProps) {
  const [attended, setAttended] = useState(
    () =>
      new Set(
        session.availability.answers
          .filter((entry) => entry.answer === "yes")
          .map((entry) => entry.userId)
      )
  );
  const [recap, setRecap] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggle(userId: string) {
    setAttended((current) => {
      const next = new Set(current);

      if (!next.delete(userId)) {
        next.add(userId);
      }

      return next;
    });
  }

  async function confirm() {
    setSaving(true);
    setError(null);

    try {
      const options = { suppressFailureToast: true };
      const ended = await runCampaignSessionAction(campaignId, session.id, "end", options);

      // The session is already ended once this call succeeds, so later failures keep it ended.
      try {
        const withAttendance = await setSessionAttendance(
          campaignId,
          session.id,
          [...attended],
          options
        );

        if (recap.trim()) {
          await updateCampaignSession(
            campaignId,
            session.id,
            { revision: withAttendance.revision, recap: recap.trim() },
            options
          );
        }
      } catch {
        setError(
          "The session ended, but attendance or recap could not be saved. Edit them from the Past list."
        );
        onEnded();

        return;
      }

      void ended;
      onEnded();
    } catch (caught) {
      setError(errorText(caught));
      setSaving(false);
    }
  }

  return (
    <div className={styles.overlay} role="presentation">
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="end-session-title"
      >
        <h2 id="end-session-title" className={styles.dialogTitle}>
          End session
        </h2>
        <p className={styles.muted}>{session.title}</p>
        {error ? (
          <p className={styles.errorBanner} role="alert">
            {error}
          </p>
        ) : null}
        <fieldset className={styles.fieldset}>
          <legend>Who attended?</legend>
          <small className={styles.muted}>
            Pre-filled from the players who answered Yes. Correct it before you end.
          </small>
          {session.availability.answers.map((entry) => (
            <label key={entry.userId} className={styles.checkRow}>
              <input
                type="checkbox"
                checked={attended.has(entry.userId)}
                onChange={() => toggle(entry.userId)}
              />
              <b>{entry.nickname}</b>
              <span className={styles.muted}>
                {entry.answer ? `answered ${entry.answer}` : "no answer"}
              </span>
            </label>
          ))}
        </fieldset>
        <label className={styles.field}>
          <span>Recap (optional)</span>
          <textarea
            value={recap}
            rows={4}
            maxLength={20000}
            onChange={(event) => setRecap(event.target.value)}
            placeholder="Players see it once the session has ended."
          />
        </label>
        <div className={styles.dialogActions}>
          <button type="button" className={styles.ghostButton} onClick={onClose}>
            Keep playing
          </button>
          <button type="button" className={styles.dangerButton} onClick={confirm} disabled={saving}>
            End session
          </button>
        </div>
      </div>
    </div>
  );
}

type RecapProps = {
  campaignId: string;
  session: OwnerSessionRecord;
  onClose: () => void;
  onSaved: () => void;
};

export function RecapDialog({ campaignId, session, onClose, onSaved }: RecapProps) {
  const [recap, setRecap] = useState(session.recap);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);

    try {
      await updateCampaignSession(
        campaignId,
        session.id,
        { revision: session.revision, recap: recap.trim() },
        { suppressFailureToast: true }
      );
      onSaved();
    } catch (caught) {
      setError(errorText(caught));
      setSaving(false);
    }
  }

  return (
    <div className={styles.overlay} role="presentation">
      <div className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="recap-title">
        <h2 id="recap-title" className={styles.dialogTitle}>
          Recap
        </h2>
        <p className={styles.muted}>{session.title}</p>
        {error ? (
          <p className={styles.errorBanner} role="alert">
            {error}
          </p>
        ) : null}
        <label className={styles.field}>
          <span>What happened?</span>
          <textarea
            value={recap}
            rows={6}
            maxLength={20000}
            onChange={(event) => setRecap(event.target.value)}
            autoFocus
          />
        </label>
        <div className={styles.dialogActions}>
          <button type="button" className={styles.ghostButton} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={styles.primaryButton} onClick={save} disabled={saving}>
            Save recap
          </button>
        </div>
      </div>
    </div>
  );
}
