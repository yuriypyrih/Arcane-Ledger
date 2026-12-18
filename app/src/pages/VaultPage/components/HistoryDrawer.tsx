import { RotateCcw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import ActionButton from "../../../components/ActionButton";
import {
  OverlayBody,
  OverlayCloseButton,
  OverlayHeader,
  OverlayHeaderContent,
  OverlayTitle,
  SheetDrawer
} from "../../../components/Overlay";
import { isApiAbortError } from "../../../api/client";
import {
  getVaultRevision,
  listVaultRevisions,
  restoreVaultRevision,
  type VaultRevisionSummary
} from "../../../api/vault";
import { useDocument } from "../model/useDocument";
import { useVault } from "../model/VaultContext";
import controls from "../vaultControls.module.css";
import styles from "./HistoryDrawer.module.css";

const PAGE_SIZE = 25;
const SOURCE_LABELS: Record<VaultRevisionSummary["source"], string> = {
  user: "Edit",
  ai: "Assistant",
  import: "Import",
  restore: "Restore"
};

/** Saved versions of a page (newest 50), with a preview and restore. */
function HistoryDrawer({ pageId, onClose }: { pageId: string; onClose: () => void }) {
  const { campaignId, docs, tree, notify } = useVault();
  const doc = useDocument(pageId);
  const [items, setItems] = useState<VaultRevisionSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [preview, setPreview] = useState<{ revision: number; content: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const currentRevision = doc?.server?.revision;

  const load = useCallback(
    async (offset: number) => {
      setState("loading");
      try {
        const result = await listVaultRevisions(campaignId, pageId, { limit: PAGE_SIZE, offset }, { suppressFailureToast: true });
        setItems((current) => (offset === 0 ? result.items : [...current, ...result.items]));
        setTotal(result.total);
        setError(null);
        setState("ready");
      } catch (caught) {
        if (isApiAbortError(caught)) return;
        setError(caught instanceof Error ? caught.message : "History could not be loaded.");
        setState("error");
      }
    },
    [campaignId, pageId]
  );

  useEffect(() => {
    // History lists saved versions, so make sure typed text is saved before showing it.
    void docs.flush(pageId).then(() => load(0));
  }, [docs, load, pageId]);

  async function select(revision: number) {
    setSelected(revision);
    setPreview(null);
    try {
      const result = await getVaultRevision(campaignId, pageId, revision, { suppressFailureToast: true });
      setPreview({ revision, content: result.content });
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : "That version could not be loaded.", "error");
    }
  }

  async function restore(revision: number) {
    setBusy(true);
    try {
      await docs.flush(pageId);
      const baseRevision = docs.get(pageId)?.server?.revision;
      const page = await restoreVaultRevision(campaignId, pageId, revision, { baseRevision }, { suppressFailureToast: true });
      tree.upsertSummary(page);
      docs.adopt(page);
      notify(`Restored version ${revision}.`, "success");
      setSelected(null);
      setPreview(null);
      await load(0);
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : "Could not restore that version.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetDrawer titleId="vault-history-title" onClose={onClose}>
      <OverlayHeader>
        <OverlayHeaderContent>
          <OverlayTitle id="vault-history-title">History: {doc?.draft?.title ?? "page"}</OverlayTitle>
        </OverlayHeaderContent>
        <OverlayCloseButton label="Close history" onClick={onClose} />
      </OverlayHeader>
      <OverlayBody>
        <p className={controls.muted}>The newest {Math.min(50, total || 50)} saved versions are kept. Restoring creates a new version, so nothing is lost.</p>
        {state === "error" ? <p className={controls.error}>{error}</p> : null}
        {state === "ready" && items.length === 0 ? <p className={controls.empty}>No saved versions yet.</p> : null}
        <ul className={styles.list}>
          {items.map((item) => (
            <li key={item.revision} className={styles.item} data-selected={selected === item.revision}>
              <button type="button" className={styles.row} onClick={() => void select(item.revision)}>
                <span className={styles.rev}>v{item.revision}</span>
                <span className={styles.title}>{item.title}</span>
                <span className={styles.meta}>
                  {SOURCE_LABELS[item.source]} - {new Date(item.savedAt).toLocaleString()} - {item.contentLength.toLocaleString()} chars
                </span>
              </button>
              {selected === item.revision ? (
                <div className={styles.preview}>
                  {preview?.revision === item.revision ? (
                    <>
                      <pre className={styles.content} tabIndex={0} aria-label={`Text of version ${item.revision}`}>{preview.content || "(empty)"}</pre>
                      {item.revision === currentRevision ? (
                        <p className={controls.muted}>This is the current version.</p>
                      ) : (
                        <ActionButton
                          variant="OUTLINE"
                          fullWidth={false}
                          size="sm"
                          icon={<RotateCcw size={14} aria-hidden="true" />}
                          loading={busy}
                          onClick={() => void restore(item.revision)}
                        >
                          Restore this version
                        </ActionButton>
                      )}
                    </>
                  ) : (
                    <p className={controls.muted}>Loading...</p>
                  )}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
        {state === "loading" ? <p className={controls.muted}>Loading...</p> : null}
        {state === "ready" && items.length < total ? (
          <button type="button" className={controls.textButton} onClick={() => void load(items.length)}>
            Load more
          </button>
        ) : null}
      </OverlayBody>
    </SheetDrawer>
  );
}

export default HistoryDrawer;
