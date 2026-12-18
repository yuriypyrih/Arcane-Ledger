import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import styles from "./FileTree.module.css";

type InlineNameInputProps = {
  initialValue?: string;
  label: string;
  placeholder?: string;
  icon: ReactNode;
  depth: number;
  /** Extra control shown beside the field, for example the entity type picker. */
  trailing?: ReactNode;
  onCommit: (value: string) => void;
  onCancel: () => void;
};

/** A one-line field that replaces a tree label for renaming or creating, without a modal. */
function InlineNameInput({
  initialValue = "",
  label,
  placeholder,
  icon,
  depth,
  trailing,
  onCommit,
  onCancel
}: InlineNameInputProps) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef(false);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  function finish(commit: boolean) {
    if (doneRef.current) return;
    doneRef.current = true;
    const trimmed = value.trim();
    if (commit && trimmed && trimmed !== initialValue) onCommit(trimmed);
    else onCancel();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    }
    event.stopPropagation();
  }

  return (
    <div className={styles.inlineRow} style={{ paddingLeft: `${0.4 + depth * 0.9}rem` }}>
      {icon}
      <input
        ref={inputRef}
        className={styles.inlineInput}
        aria-label={label}
        placeholder={placeholder}
        value={value}
        maxLength={200}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={(event) => {
          // Moving into the row's own type picker must not cancel the draft.
          if (event.relatedTarget instanceof HTMLElement && event.relatedTarget.dataset.inlineTrailing) return;
          finish(true);
        }}
      />
      {trailing}
    </div>
  );
}

export default InlineNameInput;
