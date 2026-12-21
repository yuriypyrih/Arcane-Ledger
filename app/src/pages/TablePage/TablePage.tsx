import { Maximize2, Minimize2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ApiRequestFailedError, getTableView, type TableViewData } from "../../api";
import { useAppSelector } from "../../store";
import { useSessionEvents } from "../SessionsPage/sessionEvents";
import styles from "./TablePage.module.css";

/**
 * Read-only view for a second screen at the table. It only shows what the server sends to
 * every member: the picture on the table now and the initiative order, never numbers.
 */
function TablePage() {
  const { campaignId = "" } = useParams();
  const authStatus = useAppSelector((state) => state.auth.status);
  const [data, setData] = useState<TableViewData | null>(null);
  const [problem, setProblem] = useState<"missing" | "failed" | null>(null);
  const [failedPicture, setFailedPicture] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await getTableView(campaignId, { suppressFailureToast: true }));
      setProblem(null);
    } catch (error) {
      setProblem(
        error instanceof ApiRequestFailedError && error.status === 404 ? "missing" : "failed"
      );
    }
  }, [campaignId]);

  const signedIn = authStatus === "authenticated";

  useEffect(() => {
    if (signedIn) {
      void load();
    }
  }, [signedIn, load]);

  useSessionEvents(() => void load(), signedIn);

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));

    document.addEventListener("fullscreenchange", onChange);

    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => undefined);
    }
  }

  if (authStatus === "unknown") {
    return (
      <main className={styles.page}>
        <p className={styles.note}>Loading...</p>
      </main>
    );
  }

  if (!signedIn) {
    return (
      <main className={styles.page}>
        <p className={styles.note}>
          <Link to="/login">Log in</Link> to open the table view.
        </p>
      </main>
    );
  }

  if (problem === "missing") {
    return (
      <main className={styles.page}>
        <p className={styles.note}>This table view is not available to you.</p>
      </main>
    );
  }

  if (!data) {
    return (
      <main className={styles.page}>
        <p className={styles.note}>
          {problem === "failed" ? "The table view could not be loaded." : "Loading..."}
        </p>
      </main>
    );
  }

  const picture = data.picture;
  const pictureFailed = picture !== null && failedPicture === picture.url;

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <span className={styles.campaign}>{data.campaign.name}</span>
        <span className={styles.session}>{data.session?.title ?? "No live session"}</span>
        <span className={styles.spacer} />
        {data.combat ? <span className={styles.round}>Round {data.combat.round}</span> : null}
        <span className={styles.live}>
          <span className={`${styles.dot} ${data.session ? styles.dotLive : ""}`} />
          {data.session ? "Live" : "Waiting"}
        </span>
        <button
          type="button"
          className={styles.iconButton}
          onClick={toggleFullscreen}
          aria-label={fullscreen ? "Exit full screen" : "Full screen"}
        >
          {fullscreen ? (
            <Minimize2 size={18} aria-hidden="true" />
          ) : (
            <Maximize2 size={18} aria-hidden="true" />
          )}
        </button>
      </header>
      <div className={styles.body}>
        <section className={styles.pictureArea} aria-label="Picture on the table">
          {picture && !pictureFailed ? (
            <img
              key={picture.url}
              className={styles.picture}
              src={picture.url}
              alt={picture.title || "Picture shown by the GM"}
              referrerPolicy="no-referrer"
              onError={() => setFailedPicture(picture.url)}
            />
          ) : (
            <p className={styles.pictureNote}>
              {pictureFailed
                ? `The picture could not be loaded from ${picture?.host}.`
                : "No picture on the table."}
            </p>
          )}
          {picture?.title && !pictureFailed ? (
            <span className={styles.caption}>{picture.title}</span>
          ) : null}
        </section>
        <section className={styles.orderArea} aria-label="Initiative order">
          <h1 className={styles.orderTitle}>Initiative</h1>
          {data.combat && data.combat.order.length > 0 ? (
            <ol className={styles.orderList}>
              {data.combat.order.map((entry) => (
                <li
                  key={entry.participantId}
                  className={`${styles.entry} ${entry.active ? styles.entryActive : ""}`}
                  aria-current={entry.active ? "true" : undefined}
                >
                  <span className={styles.entryName}>
                    <b>{entry.name}</b>
                    <span className={styles.entryDetail}>
                      {entry.detail ??
                        (entry.kind === "creature"
                          ? "Enemy"
                          : entry.kind === "companion"
                            ? "Companion"
                            : "Player")}
                    </span>
                  </span>
                  {entry.active ? <span className={styles.now}>NOW</span> : null}
                  {entry.status ? <span className={styles.status}>{entry.status}</span> : null}
                </li>
              ))}
            </ol>
          ) : (
            <p className={styles.note}>
              {data.combat ? "Initiative has not been set yet." : "Waiting for combat."}
            </p>
          )}
        </section>
      </div>
      <footer className={styles.footer}>
        Read-only table view. Updates when the GM changes something. Shows only what players may
        see.
      </footer>
    </main>
  );
}

export default TablePage;
