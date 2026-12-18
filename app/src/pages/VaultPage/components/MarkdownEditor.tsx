import {
  Bold,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  ImageIcon,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  MessageSquareQuote,
  Quote,
  Strikethrough,
  Table2
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { isApiAbortError } from "../../../api/client";
import { quickSwitchVault, type VaultQuickSwitchItem } from "../../../api/vault";
import { getCaretCoordinates } from "../markdown/caretCoordinates";
import * as commands from "../markdown/editorCommands";
import { useVault } from "../model/VaultContext";
import EntityIcon from "../EntityIcon";
import styles from "./MarkdownEditor.module.css";
import controls from "../vaultControls.module.css";

type MarkdownEditorProps = {
  value: string;
  readOnly?: boolean;
  onChange: (value: string) => void;
  /** Ctrl/Cmd+S: save now. */
  onSaveNow: () => void;
  label: string;
};

type Suggestion =
  | { kind: "page"; page: VaultQuickSwitchItem }
  | { kind: "new"; title: string };

type WikiState = { start: number; query: string; top: number; left: number };

/**
 * Plain textarea markdown editor. Edits go through execCommand so the browser's undo stack keeps
 * working; `[[` opens page suggestions from the quick-switch endpoint.
 */
function MarkdownEditor({ value, readOnly = false, onChange, onSaveNow, label }: MarkdownEditorProps) {
  const { campaignId } = useVault();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [wiki, setWiki] = useState<WikiState | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(0);
  const generation = useRef(0);

  const apply = useCallback(
    (edit: commands.TextEdit) => {
      const textarea = textareaRef.current;
      if (!textarea || readOnly) return;
      textarea.focus();
      textarea.setSelectionRange(edit.from, edit.to);
      const handled = edit.insert === "" ? document.execCommand("delete") : document.execCommand("insertText", false, edit.insert);

      if (!handled) {
        const next = `${textarea.value.slice(0, edit.from)}${edit.insert}${textarea.value.slice(edit.to)}`;
        onChange(next);
        requestAnimationFrame(() => textarea.setSelectionRange(edit.selectFrom, edit.selectTo));
      } else {
        textarea.setSelectionRange(edit.selectFrom, edit.selectTo);
      }
    },
    [onChange, readOnly]
  );

  function selection() {
    const textarea = textareaRef.current!;
    return { value: textarea.value, start: textarea.selectionStart, end: textarea.selectionEnd };
  }

  const refreshWiki = useCallback(() => {
    const textarea = textareaRef.current;
    if (!textarea || readOnly || textarea.selectionStart !== textarea.selectionEnd) {
      setWiki(null);
      return;
    }
    const found = commands.findWikiQuery(textarea.value, textarea.selectionStart);
    if (!found) {
      setWiki(null);
      return;
    }
    const coords = getCaretCoordinates(textarea, textarea.selectionStart);
    setWiki({ start: found.start, query: found.query, top: coords.top, left: Math.min(coords.left, Math.max(0, textarea.clientWidth - 260)) });
  }, [readOnly]);

  const wikiQuery = wiki?.query ?? null;

  useEffect(() => {
    if (wikiQuery === null) {
      setSuggestions([]);
      return;
    }
    const run = ++generation.current;
    const timer = window.setTimeout(() => {
      quickSwitchVault(campaignId, { q: wikiQuery.trim() || undefined, limit: 8 }, { suppressFailureToast: true })
        .then((result) => {
          if (run !== generation.current) return;
          const next: Suggestion[] = result.items.map((page) => ({ kind: "page", page }));
          const title = wikiQuery.trim();
          if (title && !result.items.some((page) => page.title.toLowerCase() === title.toLowerCase())) {
            next.push({ kind: "new", title });
          }
          setSuggestions(next);
          setActive(0);
        })
        .catch((error) => {
          if (!isApiAbortError(error) && run === generation.current) setSuggestions([]);
        });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [campaignId, wikiQuery]);

  function acceptSuggestion(suggestion: Suggestion) {
    const textarea = textareaRef.current;
    if (!textarea || !wiki) return;
    const title = suggestion.kind === "page" ? suggestion.page.title : suggestion.title;
    const caret = textarea.selectionStart;
    const hasClosing = textarea.value.slice(caret, caret + 2) === "]]";
    const insert = `[[${title}]]`;
    const to = hasClosing ? caret + 2 : caret;
    const end = wiki.start + insert.length;
    setWiki(null);
    apply({ from: wiki.start, to, insert, selectFrom: end, selectTo: end });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    const mod = event.metaKey || event.ctrlKey;

    if (wiki && suggestions.length > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActive((current) => (current + 1) % suggestions.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActive((current) => (current - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        acceptSuggestion(suggestions[active]!);
        return;
      }
    }
    if (wiki && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setWiki(null);
      return;
    }

    if (mod && !event.shiftKey && !event.altKey) {
      if (event.key === "b") {
        event.preventDefault();
        apply(commands.wrapSelection(selection(), "**", "**", "bold"));
        return;
      }
      if (event.key === "i") {
        event.preventDefault();
        apply(commands.wrapSelection(selection(), "*", "*", "italic"));
        return;
      }
      if (event.key === "s") {
        event.preventDefault();
        onSaveNow();
        return;
      }
    }

    if (event.key === "Enter" && !mod && !event.shiftKey && !event.altKey) {
      const edit = commands.continueList(selection());
      if (edit) {
        event.preventDefault();
        apply(edit);
      }
      return;
    }

    if (event.key === "Tab" && !mod && !event.altKey) {
      const edit = commands.indentListLine(selection(), event.shiftKey);
      if (edit) {
        event.preventDefault();
        apply(edit);
      }
    }
  }

  function handleChange(event: ChangeEvent<HTMLTextAreaElement>) {
    onChange(event.target.value);
  }

  const run = (build: (sel: ReturnType<typeof selection>) => commands.TextEdit) => () => apply(build(selection()));

  const FORMATS: Array<{ label: string; icon: typeof Bold; run: () => void }> = [
    { label: "Bold (Ctrl+B)", icon: Bold, run: run((sel) => commands.wrapSelection(sel, "**", "**", "bold")) },
    { label: "Italic (Ctrl+I)", icon: Italic, run: run((sel) => commands.wrapSelection(sel, "*", "*", "italic")) },
    { label: "Strikethrough", icon: Strikethrough, run: run((sel) => commands.wrapSelection(sel, "~~", "~~", "text")) },
    { label: "Heading 1", icon: Heading1, run: run((sel) => commands.setHeading(sel, 1)) },
    { label: "Heading 2", icon: Heading2, run: run((sel) => commands.setHeading(sel, 2)) },
    { label: "Heading 3", icon: Heading3, run: run((sel) => commands.setHeading(sel, 3)) },
    { label: "Bulleted list", icon: List, run: run((sel) => commands.toggleLinePrefix(sel, "- ", /^(\s*)([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/)) },
    { label: "Numbered list", icon: ListOrdered, run: run((sel) => commands.toggleLinePrefix(sel, "1. ", /^(\s*)([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/)) },
    { label: "Checklist", icon: ListChecks, run: run((sel) => commands.toggleLinePrefix(sel, "- [ ] ", /^(\s*)([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/)) },
    { label: "Quote", icon: Quote, run: run((sel) => commands.toggleLinePrefix(sel, "> ", /^>\s?/)) },
    { label: "Callout", icon: MessageSquareQuote, run: run((sel) => commands.callout(sel)) },
    { label: "Code block", icon: Code2, run: run((sel) => commands.codeBlock(sel)) },
    { label: "Table", icon: Table2, run: run((sel) => commands.table(sel)) },
    { label: "Wiki link [[page]]", icon: Link2, run: run((sel) => commands.wrapSelection(sel, "[[", "]]", "Page title")) },
    { label: "Image (https link)", icon: ImageIcon, run: run((sel) => commands.image(sel)) }
  ];

  return (
    <div className={styles.editor}>
      {!readOnly ? (
        <div className={styles.bar} role="toolbar" aria-label="Formatting">
          {FORMATS.map((format) => {
            const Icon = format.icon;
            return (
              <button
                key={format.label}
                type="button"
                className={controls.iconButton}
                title={format.label}
                aria-label={format.label}
                onMouseDown={(event) => event.preventDefault()}
                onClick={format.run}
              >
                <Icon size={14} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      ) : null}
      <div className={styles.field}>
        <textarea
          ref={textareaRef}
          className={styles.textarea}
          aria-label={label}
          value={value}
          readOnly={readOnly}
          spellCheck
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onKeyUp={(event) => {
            if (!["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(event.key)) refreshWiki();
          }}
          onClick={refreshWiki}
          onInput={refreshWiki}
          onBlur={() => window.setTimeout(() => setWiki(null), 150)}
          onScroll={() => setWiki(null)}
        />
        {wiki && suggestions.length > 0 ? (
          <ul role="listbox" aria-label="Link to page" className={styles.suggestions} style={{ top: wiki.top, left: wiki.left }}>
            {suggestions.map((suggestion, index) => (
              <li
                key={suggestion.kind === "page" ? suggestion.page.id : "new"}
                role="option"
                aria-selected={index === active}
                className={styles.suggestion}
                data-active={index === active}
                onMouseDown={(event) => {
                  event.preventDefault();
                  acceptSuggestion(suggestion);
                }}
                onMouseEnter={() => setActive(index)}
              >
                {suggestion.kind === "page" ? (
                  <>
                    <EntityIcon type={suggestion.page.entityType} />
                    <span className={styles.suggestionTitle}>{suggestion.page.title}</span>
                    {suggestion.page.folderPath ? <span className={styles.suggestionPath}>{suggestion.page.folderPath}</span> : null}
                  </>
                ) : (
                  <span className={styles.suggestionTitle}>Link to new page &quot;{suggestion.title}&quot;</span>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

export default MarkdownEditor;
