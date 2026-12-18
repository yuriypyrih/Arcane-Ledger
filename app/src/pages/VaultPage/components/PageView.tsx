import { ArchiveRestore } from "lucide-react";
import { useMemo } from "react";
import clsx from "clsx";
import type { NpcProfile, VaultPage } from "../../../api/vault";
import { useDocument } from "../model/useDocument";
import { useVault } from "../model/VaultContext";
import ConflictBanner from "./ConflictBanner";
import MarkdownEditor from "./MarkdownEditor";
import MarkdownPreview from "./MarkdownPreview";
import NpcProfileForm from "./NpcProfileForm";
import PageHeader from "./PageHeader";
import controls from "../vaultControls.module.css";
import styles from "./PageView.module.css";

function countWords(text: string) {
  const matches = text.match(/\S+/g);
  return matches ? matches.length : 0;
}

/** One page in one pane: header, structured profile (NPC), and the markdown editor/preview. */
function PageView({ pageId }: { pageId: string }) {
  const vault = useVault();
  const { docs, viewMode, closeTab, tree, notify } = vault;
  const doc = useDocument(pageId);

  const words = useMemo(() => (doc?.draft ? countWords(doc.draft.content) : 0), [doc?.draft]);

  if (!doc || doc.phase === "loading") {
    return <p className={controls.empty} role="status">Loading page...</p>;
  }

  if (doc.phase === "error" || !doc.draft) {
    return (
      <div className={styles.problem}>
        <p className={controls.error}>{doc.loadError ?? "This page could not be loaded."}</p>
        <div className={styles.bannerActions}>
          <button type="button" className={controls.textButton} onClick={() => void docs.load(pageId, true)}>
            Try again
          </button>
          <button type="button" className={controls.textButton} onClick={() => closeTab(pageId)}>
            Close tab
          </button>
        </div>
      </div>
    );
  }

  const draft = doc.draft;
  const readOnly = draft.archivedAt !== null;
  const ready = doc as typeof doc & { draft: VaultPage };

  async function restore() {
    try {
      const restored = await tree.restorePage(pageId);
      docs.adopt(restored);
      notify(`Restored "${restored.title}".`, "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not restore the page.", "error");
    }
  }

  return (
    <div className={styles.page}>
      <PageHeader doc={ready} readOnly={readOnly} showViewMode />
      {readOnly ? (
        <div className={styles.banner} role="status" data-tone="info">
          <p className={styles.bannerText}>This page is archived and read-only. Restore it to edit.</p>
          <div className={styles.bannerActions}>
            <button type="button" className={controls.textButton} onClick={() => void restore()}>
              <ArchiveRestore size={13} aria-hidden="true" /> Restore
            </button>
          </div>
        </div>
      ) : null}
      {doc.save === "conflict" && doc.conflict ? <ConflictBanner pageId={pageId} mine={draft} theirs={doc.conflict} /> : null}
      {doc.save === "offline" || doc.save === "error" ? (
        <div className={styles.banner} role="alert" data-tone={doc.save === "offline" ? "warning" : "danger"}>
          <p className={styles.bannerText}>{doc.saveError}</p>
          <div className={styles.bannerActions}>
            <button type="button" className={controls.textButton} onClick={() => void docs.flush(pageId)}>
              Retry now
            </button>
          </div>
        </div>
      ) : null}

      {draft.entityType === "npc" ? (
        <NpcProfileForm
          profile={draft.profile as NpcProfile}
          readOnly={readOnly}
          onChange={(profile) => docs.edit(pageId, { profile: profile as Record<string, unknown> })}
        />
      ) : null}

      <div className={clsx(styles.content, viewMode === "split" && styles.contentSplit)}>
        {viewMode !== "preview" ? (
          <div className={styles.editorPane}>
            <MarkdownEditor
              label={`Markdown for ${draft.title}`}
              value={draft.content}
              readOnly={readOnly}
              onChange={(content) => docs.edit(pageId, { content })}
              onSaveNow={() => void docs.flush(pageId)}
            />
          </div>
        ) : null}
        {viewMode !== "edit" ? (
          <div className={styles.previewPane}>
            <MarkdownPreview
              source={draft.content}
              folderId={tree.pagesById.get(pageId)?.folderId ?? draft.folderId}
              readOnly={readOnly}
              onSourceChange={(content) => docs.edit(pageId, { content }, true)}
            />
          </div>
        ) : null}
      </div>
      <footer className={styles.footer}>
        <span>{words} words</span>
        <span>{draft.content.length.toLocaleString()} characters</span>
        <span>Revision {doc.server?.revision}</span>
        <span>Updated {new Date(doc.server?.updatedAt ?? draft.updatedAt).toLocaleString()}</span>
      </footer>
    </div>
  );
}

export default PageView;
