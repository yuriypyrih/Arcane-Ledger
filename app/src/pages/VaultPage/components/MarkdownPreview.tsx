import { useMemo, type MouseEvent } from "react";
import { useDebouncedValue } from "../../../lib/useDebouncedValue";
import { renderVaultMarkdown } from "../markdown/renderMarkdown";
import { toggleTaskInSource } from "../markdown/taskList";
import { useVault } from "../model/VaultContext";
import styles from "./MarkdownPreview.module.css";

type MarkdownPreviewProps = {
  source: string;
  folderId: string | null;
  readOnly?: boolean;
  /** Called with the new source when a checklist item is clicked. */
  onSourceChange: (source: string) => void;
};

/** Sanitized preview. Wiki links navigate, broken links create the page, checklists write back. */
function MarkdownPreview({ source, folderId, readOnly = false, onSourceChange }: MarkdownPreviewProps) {
  const vault = useVault();
  const delayed = useDebouncedValue(source, 150);
  const html = useMemo(() => renderVaultMarkdown(delayed, vault.tree.titleIndex), [delayed, vault.tree.titleIndex]);

  function handleClick(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;

    const checkbox = target.closest<HTMLInputElement>("input[type=checkbox][data-task-index]");
    if (checkbox) {
      // Re-rendering from the new source shows the result; never flip the box on its own.
      event.preventDefault();
      if (readOnly) return;
      const next = toggleTaskInSource(source, Number(checkbox.dataset.taskIndex), checkbox.checked);
      if (next === null) {
        vault.notify("That checklist item changed. Try again.", "warning");
        return;
      }
      onSourceChange(next);
      return;
    }

    const link = target.closest<HTMLAnchorElement>("a");
    if (!link) return;

    const pageId = link.dataset.wikilink;
    if (pageId) {
      event.preventDefault();
      vault.openPage(pageId, { side: event.altKey });
      return;
    }

    const broken = link.dataset.wikilinkBroken;
    if (broken) {
      event.preventDefault();
      if (!readOnly) void vault.createPageAndOpen({ title: broken, folderId });
      return;
    }

    const tag = link.dataset.tag;
    if (tag) {
      event.preventDefault();
      vault.requestExplorer({ kind: "search", q: tag, tags: [tag] });
      return;
    }

    if (link.getAttribute("href")?.startsWith("#")) event.preventDefault();
  }

  return (
    <div
      className={styles.preview}
      onClick={handleClick}
      // The HTML is produced by renderVaultMarkdown, which sanitizes it with DOMPurify.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export default MarkdownPreview;
