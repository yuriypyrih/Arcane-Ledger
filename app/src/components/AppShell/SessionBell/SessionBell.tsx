import { Bell } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  dismissSessionRecapReminder,
  getSessionBell,
  setSessionAvailability,
  type SessionAnswer,
  type SessionBellItem
} from "../../../api";
import { useSessionEvents } from "../../../pages/SessionsPage/sessionEvents";
import { formatSessionTime, useSessionTimeZone } from "../../../pages/SessionsPage/sessionFormat";
import styles from "./SessionBell.module.css";

const ANSWERS: Array<[SessionAnswer, string]> = [
  ["yes", "Yes"],
  ["maybe", "Maybe"],
  ["no", "No"]
];

function SessionBell() {
  const navigate = useNavigate();
  const zone = useSessionTimeZone();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [items, setItems] = useState<SessionBellItem[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems((await getSessionBell({ suppressFailureToast: true })).items);
    } catch {
      // The bell is a convenience. A failed refresh keeps the last known list.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useSessionEvents(() => void load());

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  async function act(action: () => Promise<unknown>) {
    setBusy(true);

    try {
      await action();
    } catch {
      // Refreshing below shows the real state either way.
    } finally {
      await load();
      setBusy(false);
    }
  }

  function go(path: string) {
    setOpen(false);
    navigate(path);
  }

  function renderItem(item: SessionBellItem) {
    const when = formatSessionTime(item.scheduledAt, zone);
    const sessionsPath = `/sessions?campaign=${item.campaignId}`;

    return (
      <li key={item.id} className={styles.item}>
        <div className={styles.itemTitle}>
          {item.kind === "live"
            ? "Live now: "
            : item.kind === "answer"
              ? "Answer: "
              : "Write a recap: "}
          {item.title}
        </div>
        <div className={styles.itemSub}>
          {item.campaignName} ·{" "}
          {item.kind === "live"
            ? `Scheduled ${when}`
            : item.kind === "recap"
              ? `Played ${when}. Players see it once it is written.`
              : `${when}${item.totals ? ` · ${item.totals.yes} yes, ${item.totals.maybe} maybe so far` : ""}`}
        </div>
        <div className={styles.itemActions}>
          {item.kind === "answer"
            ? ANSWERS.map(([answer, label]) => (
                <button
                  key={answer}
                  type="button"
                  disabled={busy}
                  className={styles.smallButton}
                  onClick={() =>
                    act(() => setSessionAvailability(item.campaignId, item.sessionId, answer))
                  }
                >
                  {label}
                </button>
              ))
            : null}
          {item.kind === "live" ? (
            <button type="button" className={styles.smallButton} onClick={() => go(sessionsPath)}>
              Open sessions
            </button>
          ) : null}
          {item.kind === "recap" ? (
            <>
              <button
                type="button"
                className={styles.smallButton}
                onClick={() => go(`${sessionsPath}&recap=${item.sessionId}`)}
              >
                Write recap
              </button>
              <button
                type="button"
                disabled={busy}
                className={styles.linkButton}
                onClick={() =>
                  act(() => dismissSessionRecapReminder(item.campaignId, item.sessionId))
                }
              >
                Dismiss
              </button>
            </>
          ) : null}
        </div>
      </li>
    );
  }

  return (
    <div className={styles.root} ref={rootRef}>
      <button
        type="button"
        className={styles.bellButton}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Notifications, ${items.length} need attention`}
        onClick={() => setOpen((current) => !current)}
      >
        <Bell size={17} aria-hidden="true" />
        {items.length > 0 ? <span className={styles.badge}>{items.length}</span> : null}
      </button>
      {open ? (
        <div className={styles.panel} role="dialog" aria-label="Notifications">
          <div className={styles.panelHead}>
            <strong>Needs your attention</strong>
            <span>{items.length} need attention</span>
          </div>
          {items.length === 0 ? (
            <p className={styles.empty}>You are all caught up.</p>
          ) : (
            <ul className={styles.list}>{items.map(renderItem)}</ul>
          )}
          <div className={styles.panelFoot}>
            <Link to="/sessions" onClick={() => setOpen(false)}>
              Open Sessions
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default SessionBell;
