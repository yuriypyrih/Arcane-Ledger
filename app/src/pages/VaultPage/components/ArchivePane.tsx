import { ArchiveRestore } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { isApiAbortError } from "../../../api/client";
import { listVaultPages, type VaultPageSummary } from "../../../api/vault";
import EntityIcon from "../EntityIcon";
import { useVault } from "../model/VaultContext";
import styles from "./SearchPane.module.css";
import controls from "../vaultControls.module.css";

const PAGE_SIZE = 50;

/** Archived pages, with restore. Archiving frees the title, so a restore can hit a title conflict. */
function ArchivePane() {
  const { campaignId, tree, docs, notify, openPage } = useVault();
  const [items, setItems] = useState<VaultPageSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(
    async (offset: number) => {
      setState("loading");
      try {
        const result = await listVaultPages(
          campaignId,
          { archived: "only", sort: "updated", limit: PAGE_SIZE, offset },
          { suppressFailureToast: true }
        );
        setItems((current) => (offset === 0 ? result.items : [...current, ...result.items]));
        setTotal(result.total);
        setError(null);
        setState("ready");
      } catch (caught) {
        if (isApiAbortError(caught)) return;
        setError(caught instanceof Error ? caught.message : "The archive could not be loaded.");
        setState("error");
      }
    },
    [campaignId]
  );

  useEffect(() => {
    void load(0);
  }, [load]);

  async function restore(page: VaultPageSummary) {
    setBusyId(page.id);
    try {
      const restored = await tree.restorePage(page.id);
      docs.adopt(restored);
      setItems((current) => current.filter((item) => item.id !== page.id));
      setTotal((current) => Math.max(0, current - 1));
      notify(`Restored "${restored.title}".`, "success");
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : "Could not restore the page.", "error");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className={styles.pane}>
      <p className={controls.sectionTitle}>Archived pages ({total})</p>
      {state === "error" ? <p className={controls.error}>{error}</p> : null}
      {state === "ready" && items.length === 0 ? <p className={controls.empty}>Nothing is archived.</p> : null}
      <ul className={styles.list}>
        {items.map((page) => (
          <li key={page.id} className={styles.archiveRow}>
            <button type="button" className={styles.result} onClick={() => openPage(page.id)}>
              <span className={styles.resultTitle}>
                <EntityIcon type={page.entityType} />
                <span className={styles.titleText}>{page.title}</span>
              </span>
              <span className={styles.tags}>Archived {new Date(page.archivedAt ?? page.updatedAt).toLocaleDateString()}</span>
            </button>
            <button
              type="button"
              className={controls.iconButton}
              aria-label={`Restore ${page.title}`}
              title="Restore"
              disabled={busyId === page.id}
              onClick={() => void restore(page)}
            >
              <ArchiveRestore size={15} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {state === "loading" ? <p className={controls.muted}>Loading...</p> : null}
      {state === "ready" && items.length < total ? (
        <button type="button" className={controls.textButton} onClick={() => void load(items.length)}>
          Load more
        </button>
      ) : null}
    </div>
  );
}

export default ArchivePane;
