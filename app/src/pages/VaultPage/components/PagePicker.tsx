import { useEffect, useState } from "react";
import { isApiAbortError } from "../../../api/client";
import { quickSwitchVault, type VaultQuickSwitchItem } from "../../../api/vault";
import EntityIcon from "../EntityIcon";
import { useVault } from "../model/VaultContext";
import controls from "../vaultControls.module.css";
import styles from "./PagePicker.module.css";

type PagePickerProps = {
  label: string;
  excludeId?: string;
  selected: VaultQuickSwitchItem | null;
  onSelect: (page: VaultQuickSwitchItem | null) => void;
};

/** Search-as-you-type page chooser backed by the quick-switch endpoint. */
function PagePicker({ label, excludeId, selected, onSelect }: PagePickerProps) {
  const { campaignId } = useVault();
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<VaultQuickSwitchItem[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      quickSwitchVault(campaignId, { q: query.trim() || undefined, limit: 8 }, { suppressFailureToast: true })
        .then((result) => {
          if (cancelled) return;
          setItems(result.items.filter((item) => item.id !== excludeId));
          setActive(0);
        })
        .catch((error) => {
          if (!isApiAbortError(error) && !cancelled) setItems([]);
        });
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [campaignId, excludeId, open, query]);

  if (selected) {
    return (
      <div className={styles.selected}>
        <EntityIcon type={selected.entityType} />
        <span className={styles.selectedTitle}>{selected.title}</span>
        <button type="button" className={controls.textButton} onClick={() => onSelect(null)}>
          Change
        </button>
      </div>
    );
  }

  return (
    <div className={styles.picker}>
      <input
        className={controls.input}
        role="combobox"
        aria-expanded={open && items.length > 0}
        aria-controls="vault-page-picker-list"
        aria-label={label}
        placeholder="Search for a page"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActive((current) => Math.min(items.length - 1, current + 1));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((current) => Math.max(0, current - 1));
          } else if (event.key === "Enter" && items[active]) {
            event.preventDefault();
            onSelect(items[active]!);
            setOpen(false);
          } else if (event.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {open && items.length > 0 ? (
        <ul id="vault-page-picker-list" role="listbox" className={styles.list}>
          {items.map((item, index) => (
            <li
              key={item.id}
              role="option"
              aria-selected={index === active}
              data-active={index === active}
              className={styles.option}
              onMouseDown={(event) => {
                event.preventDefault();
                onSelect(item);
                setOpen(false);
              }}
            >
              <EntityIcon type={item.entityType} />
              <span className={styles.optionTitle}>{item.title}</span>
              {item.folderPath ? <span className={styles.path}>{item.folderPath}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export default PagePicker;
