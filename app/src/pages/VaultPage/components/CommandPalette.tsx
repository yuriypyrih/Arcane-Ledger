import { CornerDownLeft } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isApiAbortError } from "../../../api/client";
import { quickSwitchVault, type VaultQuickSwitchItem } from "../../../api/vault";
import EntityIcon from "../EntityIcon";
import type { VaultCommand } from "../model/commands";
import { useVault, type PaletteMode } from "../model/VaultContext";
import styles from "./CommandPalette.module.css";

type Entry =
  | { kind: "command"; command: VaultCommand }
  | { kind: "page"; page: VaultQuickSwitchItem }
  | { kind: "create"; title: string };

type CommandPaletteProps = {
  mode: PaletteMode;
  commands: VaultCommand[];
  onClose: () => void;
};

/**
 * Ctrl/Cmd+K shows commands (and matching pages); Alt+O shows pages only. Arrow keys move,
 * Enter runs, Escape closes. Typing a page name that does not exist offers to create it.
 */
function CommandPalette({ mode, commands, onClose }: CommandPaletteProps) {
  const { campaignId, openPage, createPageAndOpen, selectedFolderId } = useVault();
  const [query, setQuery] = useState("");
  const [pages, setPages] = useState<VaultQuickSwitchItem[]>([]);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const previouslyFocused = useRef<Element | null>(document.activeElement);

  useEffect(() => {
    inputRef.current?.focus();
    const previous = previouslyFocused.current;
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      quickSwitchVault(campaignId, { q: query.trim() || undefined, limit: 12 }, { suppressFailureToast: true })
        .then((result) => {
          if (!cancelled) setPages(result.items);
        })
        .catch((error) => {
          if (!isApiAbortError(error) && !cancelled) setPages([]);
        });
    }, 100);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [campaignId, query]);

  const entries = useMemo<Entry[]>(() => {
    const text = query.trim().toLowerCase();
    const result: Entry[] = [];

    if (mode === "commands") {
      for (const command of commands) {
        if (!text || command.title.toLowerCase().includes(text)) result.push({ kind: "command", command });
      }
    }
    for (const page of pages) result.push({ kind: "page", page });
    if (query.trim() && !pages.some((page) => page.title.toLowerCase() === text)) {
      result.push({ kind: "create", title: query.trim() });
    }
    return result;
  }, [commands, mode, pages, query]);

  useEffect(() => {
    setActive(0);
  }, [query, mode]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active, entries]);

  function run(entry: Entry | undefined) {
    if (!entry) return;
    onClose();
    if (entry.kind === "command") entry.command.run();
    else if (entry.kind === "page") openPage(entry.page.id);
    else void createPageAndOpen({ title: entry.title, folderId: selectedFolderId });
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((current) => Math.min(entries.length - 1, current + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((current) => Math.max(0, current - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(entries[active]);
    } else if (event.key === "Tab") {
      event.preventDefault();
    }
  }

  return createPortal(
    <div className={styles.backdrop} role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className={styles.dialog} role="dialog" aria-modal="true" aria-label={mode === "commands" ? "Command palette" : "Quick switcher"} onKeyDown={handleKeyDown}>
        <input
          ref={inputRef}
          className={styles.input}
          role="combobox"
          aria-expanded="true"
          aria-controls="vault-palette-list"
          aria-activedescendant={entries[active] ? `vault-palette-${active}` : undefined}
          placeholder={mode === "commands" ? "Type a command or page name" : "Jump to a page by title or alias"}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <ul id="vault-palette-list" ref={listRef} role="listbox" className={styles.list}>
          {entries.length === 0 ? <li className={styles.empty}>No matches.</li> : null}
          {entries.map((entry, index) => (
            <li
              key={entry.kind === "command" ? `c-${entry.command.id}` : entry.kind === "page" ? `p-${entry.page.id}` : "create"}
              id={`vault-palette-${index}`}
              role="option"
              aria-selected={index === active}
              className={styles.item}
              data-active={index === active}
              onMouseMove={() => setActive(index)}
              onClick={() => run(entry)}
            >
              {entry.kind === "command" ? (
                <>
                  <span className={styles.itemIcon}>{entry.command.icon}</span>
                  <span className={styles.itemTitle}>{entry.command.title}</span>
                  {entry.command.shortcut ? <kbd className={styles.kbd}>{entry.command.shortcut}</kbd> : null}
                </>
              ) : null}
              {entry.kind === "page" ? (
                <>
                  <EntityIcon type={entry.page.entityType} />
                  <span className={styles.itemTitle}>{entry.page.title}</span>
                  {entry.page.aliases.length > 0 ? <span className={styles.itemMeta}>aka {entry.page.aliases.slice(0, 2).join(", ")}</span> : null}
                  {entry.page.folderPath ? <span className={styles.itemMeta}>{entry.page.folderPath}</span> : null}
                </>
              ) : null}
              {entry.kind === "create" ? (
                <>
                  <span className={styles.itemIcon}><CornerDownLeft size={14} aria-hidden="true" /></span>
                  <span className={styles.itemTitle}>Create page &quot;{entry.title}&quot;</span>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body
  );
}

export default CommandPalette;
