import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { isApiAbortError } from "../../../api/client";
import {
  createPageFromBrokenLink,
  getVaultBacklinks,
  getVaultOutgoingLinks,
  type VaultBacklinks,
  type VaultOutgoingLink
} from "../../../api/vault";
import EntityIcon from "../EntityIcon";
import { useDocument } from "../model/useDocument";
import { useVault } from "../model/VaultContext";
import controls from "../vaultControls.module.css";
import styles from "./sidebar.module.css";

/** Backlinks with context, outgoing links, and this page's broken links. */
function LinksPanel({ pageId }: { pageId: string }) {
  const vault = useVault();
  const { campaignId, openPage, tree, docs, notify } = vault;
  const doc = useDocument(pageId);
  const revision = doc?.server?.revision;
  const [backlinks, setBacklinks] = useState<VaultBacklinks | null>(null);
  const [outgoing, setOutgoing] = useState<VaultOutgoingLink[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const pageCount = tree.pages.length;

  const load = useCallback(
    async (signal: AbortSignal) => {
      try {
        const [back, out] = await Promise.all([
          getVaultBacklinks(campaignId, pageId, { suppressFailureToast: true, signal }),
          getVaultOutgoingLinks(campaignId, pageId, { suppressFailureToast: true, signal })
        ]);
        setBacklinks(back);
        setOutgoing(out.items);
        setError(null);
      } catch (caught) {
        if (!isApiAbortError(caught)) setError(caught instanceof Error ? caught.message : "Links could not be loaded.");
      }
    },
    [campaignId, pageId]
  );

  // Links are derived from saved text, so refresh after each save and when pages are added or removed.
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, revision, pageCount, reload]);

  async function createFromBroken(link: VaultOutgoingLink) {
    setCreating(link.targetKey);
    try {
      const result = await createPageFromBrokenLink(campaignId, { targetKey: link.targetKey, folderId: tree.pagesById.get(pageId)?.folderId ?? null }, { suppressFailureToast: true });
      tree.upsertSummary(result.page);
      docs.adopt(result.page);
      notify(`Created "${result.page.title}".`, "success");
      openPage(result.page.id);
      setReload((value) => value + 1);
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : "Could not create the page.", "error");
    } finally {
      setCreating(null);
    }
  }

  const broken = (outgoing ?? []).filter((link) => !link.resolved);
  const resolved = (outgoing ?? []).filter((link) => link.resolved && link.target);
  const brokenUnique = [...new Map(broken.map((link) => [link.targetKey, link])).values()];

  return (
    <div className={styles.panel}>
      {error ? <p className={controls.error}>{error}</p> : null}

      <section className={styles.section} aria-label="Backlinks">
        <h3 className={controls.sectionTitle}>Backlinks ({backlinks?.links.length ?? 0})</h3>
        {backlinks && backlinks.links.length === 0 ? <p className={controls.muted}>No page links here yet.</p> : null}
        <ul className={styles.list}>
          {backlinks?.links.map((link, index) => (
            <li key={`${link.source.id}-${index}`}>
              <button type="button" className={styles.linkRow} onClick={() => openPage(link.source.id)}>
                <span className={styles.linkTitle}>
                  <EntityIcon type={link.source.entityType} />
                  {link.source.title}
                  {link.heading ? <span className={controls.muted}>#{link.heading}</span> : null}
                </span>
                {link.context ? <span className={styles.snippet}>{link.context}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.section} aria-label="Outgoing links">
        <h3 className={controls.sectionTitle}>Outgoing links ({resolved.length})</h3>
        {outgoing && resolved.length === 0 ? <p className={controls.muted}>This page links to nothing yet. Type [[ to link a page.</p> : null}
        <ul className={styles.list}>
          {resolved.map((link, index) => (
            <li key={`${link.rawText}-${index}`}>
              <button type="button" className={styles.linkRow} onClick={() => openPage(link.target!.id)}>
                <span className={styles.linkTitle}>
                  <EntityIcon type={link.target!.entityType} />
                  {link.target!.title}
                  {link.heading ? <span className={controls.muted}>#{link.heading}</span> : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.section} aria-label="Broken links">
        <h3 className={controls.sectionTitle}>Broken links ({brokenUnique.length})</h3>
        {outgoing && brokenUnique.length === 0 ? <p className={controls.muted}>Every link on this page resolves.</p> : null}
        <ul className={styles.list}>
          {brokenUnique.map((link) => (
            <li key={link.targetKey} className={styles.brokenRow}>
              <span>{link.targetText}</span>
              <button type="button" className={controls.textButton} disabled={creating === link.targetKey} onClick={() => void createFromBroken(link)}>
                <Plus size={12} aria-hidden="true" /> Create page
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export default LinksPanel;
