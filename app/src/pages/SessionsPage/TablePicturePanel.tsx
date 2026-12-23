import { EyeOff, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  addTablePicture,
  getPictureLibrary,
  removeTablePicture,
  showTablePicture,
  type PictureLibrary
} from "../../api";
import styles from "./SessionsPage.module.css";

/** GM-only control for the picture shown on the table view. */
function TablePicturePanel({ campaignId }: { campaignId: string }) {
  const [data, setData] = useState<PictureLibrary | null>(null);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await getPictureLibrary(campaignId, { suppressFailureToast: true }));
    } catch {
      setError("The picture library could not be loaded.");
    }
  }, [campaignId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<PictureLibrary>): Promise<boolean> {
    setBusy(true);
    setError(null);

    try {
      setData(await action());

      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");

      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();

    if (!url.trim()) {
      setError("Paste a picture link first.");

      return;
    }

    if (await run(() => addTablePicture(campaignId, { url: url.trim(), title: title.trim() }))) {
      setUrl("");
      setTitle("");
    }
  }

  if (!data) {
    return error ? (
      <p className={styles.errorBanner} role="alert">
        {error}
      </p>
    ) : null;
  }

  return (
    <div className={styles.combatPanel}>
      <div className={styles.combatHead}>
        <h4 className={styles.combatTitle}>Table picture</h4>
        <span className={styles.small}>
          {data.library.length} of {data.max} saved
        </span>
      </div>
      {data.current ? (
        <div className={styles.combatRow}>
          <span className={styles.initiativeName}>
            <b>On the table:</b> {data.current.title || data.current.host}{" "}
            <span className={styles.muted}>({data.current.host})</span>
          </span>
          <button
            type="button"
            className={styles.secondaryButton}
            disabled={busy}
            onClick={() => run(() => showTablePicture(campaignId, null))}
          >
            <EyeOff size={15} aria-hidden="true" /> Hide
          </button>
        </div>
      ) : (
        <p className={styles.small}>Nothing is shown on the table.</p>
      )}
      <p className={styles.small}>
        The site hosting an image can see the IP address of everyone who views it. The app never
        loads the image on its servers.
      </p>
      <ul className={styles.initiativeList}>
        {data.library.map((picture) => (
          <li key={picture.id} className={styles.initiativeItem}>
            <span className={styles.initiativeName}>
              <b>{picture.title || "Untitled"}</b>{" "}
              <span className={styles.muted}>{picture.host}</span>
            </span>
            {data.current?.id === picture.id ? (
              <span className={`${styles.chip} ${styles.chip_yes}`}>Shown</span>
            ) : (
              <button
                type="button"
                className={styles.secondaryButton}
                disabled={busy}
                onClick={() => run(() => showTablePicture(campaignId, picture.id))}
              >
                Show
              </button>
            )}
            <button
              type="button"
              className={styles.ghostButton}
              disabled={busy}
              aria-label={`Delete ${picture.title || picture.host}`}
              onClick={() => run(() => removeTablePicture(campaignId, picture.id))}
            >
              <Trash2 size={15} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <form className={styles.combatRow} onSubmit={add}>
        <input
          className={styles.pictureInput}
          aria-label="Picture link"
          placeholder="https://..."
          value={url}
          maxLength={2048}
          onChange={(event) => setUrl(event.target.value)}
        />
        <input
          className={styles.pictureTitle}
          aria-label="Picture title"
          placeholder="Title (optional)"
          value={title}
          maxLength={80}
          onChange={(event) => setTitle(event.target.value)}
        />
        <button
          type="submit"
          className={styles.primaryButton}
          disabled={busy || data.library.length >= data.max}
        >
          Save
        </button>
      </form>
      {error ? (
        <p className={styles.errorBanner} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export default TablePicturePanel;
