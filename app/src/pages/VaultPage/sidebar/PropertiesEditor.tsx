import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { VaultProperties, VaultPropertyValue } from "../../../api/vault";
import controls from "../vaultControls.module.css";
import styles from "./sidebar.module.css";

type PropertiesEditorProps = {
  properties: VaultProperties;
  disabled: boolean;
  onChange: (properties: VaultProperties) => void;
};

type ValueKind = "text" | "number" | "yesno" | "list";

const KEY_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_ -]{0,39}$/;
const MAX_PROPERTIES = 50;

function kindOf(value: VaultPropertyValue): ValueKind {
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "yesno";
  if (Array.isArray(value)) return "list";
  return "text";
}

function defaultFor(kind: ValueKind): VaultPropertyValue {
  return kind === "number" ? 0 : kind === "yesno" ? false : kind === "list" ? [] : "";
}

function ListValue({ value, disabled, label, onCommit }: { value: string[]; disabled: boolean; label: string; onCommit: (value: string[]) => void }) {
  const [text, setText] = useState<string | null>(null);

  function commit() {
    if (text === null) return;
    const items = text.split(",").map((item) => item.trim().slice(0, 100)).filter(Boolean).slice(0, 30);
    setText(null);
    onCommit(items);
  }

  return (
    <input
      className={controls.input}
      aria-label={label}
      placeholder="a, b, c"
      readOnly={disabled}
      value={text ?? value.join(", ")}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit();
      }}
    />
  );
}

/** Flat key/value properties. Keys are validated like the server does; values keep their type. */
function PropertiesEditor({ properties, disabled, onChange }: PropertiesEditorProps) {
  const entries = Object.entries(properties);
  const [pendingKey, setPendingKey] = useState("");
  const [pendingKind, setPendingKind] = useState<ValueKind>("text");
  const [keyError, setKeyError] = useState<string | null>(null);

  function setValue(key: string, value: VaultPropertyValue) {
    onChange({ ...properties, [key]: value });
  }

  function renameKey(oldKey: string, nextKey: string) {
    const trimmed = nextKey.trim();
    if (trimmed === oldKey) return;
    if (!KEY_PATTERN.test(trimmed) || (trimmed in properties)) {
      setKeyError(trimmed in properties ? "That name is already used." : "Use letters, numbers, spaces, _ or - (40 max).");
      return;
    }
    setKeyError(null);
    onChange(Object.fromEntries(entries.map(([key, value]) => [key === oldKey ? trimmed : key, value])));
  }

  function remove(key: string) {
    onChange(Object.fromEntries(entries.filter(([name]) => name !== key)));
  }

  function add() {
    const key = pendingKey.trim();
    if (!KEY_PATTERN.test(key) || key in properties) {
      setKeyError(key in properties ? "That name is already used." : "Use letters, numbers, spaces, _ or - (40 max).");
      return;
    }
    setKeyError(null);
    setPendingKey("");
    onChange({ ...properties, [key]: defaultFor(pendingKind) });
  }

  return (
    <div className={styles.section}>
      {entries.map(([key, value]) => {
        const kind = kindOf(value);
        return (
          <div key={key} className={styles.propRow}>
            <input
              className={controls.input}
              aria-label={`Property name ${key}`}
              defaultValue={key}
              readOnly={disabled}
              maxLength={40}
              onBlur={(event) => {
                renameKey(key, event.target.value);
                if (!disabled && event.target.value.trim() !== key) event.target.value = key;
              }}
            />
            <select
              className={controls.select}
              aria-label={`Type of ${key}`}
              value={kind}
              disabled={disabled}
              onChange={(event) => setValue(key, defaultFor(event.target.value as ValueKind))}
            >
              <option value="text">Text</option>
              <option value="number">Number</option>
              <option value="yesno">Yes/no</option>
              <option value="list">List</option>
            </select>
            {kind === "text" ? (
              <input className={controls.input} aria-label={`Value of ${key}`} maxLength={500} readOnly={disabled} value={value as string} onChange={(event) => setValue(key, event.target.value)} />
            ) : null}
            {kind === "number" ? (
              <input className={controls.input} type="number" aria-label={`Value of ${key}`} readOnly={disabled} value={value as number} onChange={(event) => {
                const next = event.target.valueAsNumber;
                if (Number.isFinite(next)) setValue(key, next);
              }} />
            ) : null}
            {kind === "yesno" ? (
              <label className={styles.fieldLabel}>
                <input type="checkbox" aria-label={`Value of ${key}`} disabled={disabled} checked={value as boolean} onChange={(event) => setValue(key, event.target.checked)} />
              </label>
            ) : null}
            {kind === "list" ? <ListValue value={value as string[]} disabled={disabled} label={`Value of ${key}`} onCommit={(items) => setValue(key, items)} /> : null}
            {!disabled ? (
              <button type="button" className={controls.iconButton} aria-label={`Remove property ${key}`} onClick={() => remove(key)}>
                <Trash2 size={13} aria-hidden="true" />
              </button>
            ) : <span />}
          </div>
        );
      })}
      {entries.length === 0 ? <p className={controls.muted}>No properties.</p> : null}
      {!disabled && entries.length < MAX_PROPERTIES ? (
        <div className={styles.propRow}>
          <input
            className={controls.input}
            aria-label="New property name"
            placeholder="New property"
            maxLength={40}
            value={pendingKey}
            onChange={(event) => setPendingKey(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") add();
            }}
          />
          <select className={controls.select} aria-label="New property type" value={pendingKind} onChange={(event) => setPendingKind(event.target.value as ValueKind)}>
            <option value="text">Text</option>
            <option value="number">Number</option>
            <option value="yesno">Yes/no</option>
            <option value="list">List</option>
          </select>
          <span />
          <button type="button" className={controls.iconButton} aria-label="Add property" onClick={add}>
            <Plus size={14} aria-hidden="true" />
          </button>
        </div>
      ) : null}
      {keyError ? <p className={controls.error} role="alert">{keyError}</p> : null}
    </div>
  );
}

export default PropertiesEditor;
