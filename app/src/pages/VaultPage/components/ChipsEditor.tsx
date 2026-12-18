import { X } from "lucide-react";
import { useState, type KeyboardEvent } from "react";
import controls from "../vaultControls.module.css";
import styles from "./ChipsEditor.module.css";

type ChipsEditorProps = {
  label: string;
  values: string[];
  placeholder?: string;
  max: number;
  disabled?: boolean;
  /** Returns the cleaned value to store, or null to reject the entry. */
  normalize: (raw: string) => string | null;
  prefix?: string;
  onChange: (values: string[]) => void;
};

/** A list of short strings edited as removable chips (tags, aliases, affiliations). */
function ChipsEditor({ label, values, placeholder, max, disabled = false, normalize, prefix = "", onChange }: ChipsEditorProps) {
  const [draft, setDraft] = useState("");

  function commit(raw: string) {
    const value = normalize(raw);
    setDraft("");
    if (!value || values.includes(value) || values.length >= max) return;
    onChange([...values, value]);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      commit(draft);
    } else if (event.key === "Backspace" && draft === "" && values.length > 0 && !disabled) {
      onChange(values.slice(0, -1));
    }
  }

  return (
    <div className={styles.wrap}>
      <ul className={styles.chips} aria-label={label}>
        {values.map((value) => (
          <li key={value} className={controls.chip}>
            {prefix}
            {value}
            {!disabled ? (
              <button type="button" className={controls.chipRemove} aria-label={`Remove ${value}`} onClick={() => onChange(values.filter((item) => item !== value))}>
                <X size={11} aria-hidden="true" />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {!disabled && values.length < max ? (
        <input
          className={controls.input}
          aria-label={`Add to ${label}`}
          placeholder={placeholder}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={() => draft.trim() && commit(draft)}
        />
      ) : null}
    </div>
  );
}

export default ChipsEditor;
