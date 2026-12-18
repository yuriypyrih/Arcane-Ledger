import { Folder, FolderOpen, X } from "lucide-react";
import { useMemo, useState } from "react";
import ActionButton from "../../../components/ActionButton";
import {
  OverlayBody,
  OverlayCloseButton,
  OverlayFooter,
  OverlayHeader,
  OverlayHeaderContent,
  OverlayTitle,
  SheetModal
} from "../../../components/Overlay";
import type { VaultFolderDeleteMode, VaultFolder } from "../../../api/vault";
import styles from "./FolderModals.module.css";

type FolderPickerModalProps = {
  title: string;
  folders: VaultFolder[];
  /** Folder ids that cannot be chosen (the folder being moved and its descendants). */
  disabledIds?: ReadonlySet<string>;
  currentFolderId: string | null;
  onCancel: () => void;
  onPick: (folderId: string | null) => void;
};

function flatten(folders: VaultFolder[]) {
  const children = new Map<string | null, VaultFolder[]>();
  for (const folder of folders) {
    const list = children.get(folder.parentId) ?? [];
    list.push(folder);
    children.set(folder.parentId, list);
  }

  const rows: Array<{ folder: VaultFolder; depth: number }> = [];
  function walk(parentId: string | null, depth: number) {
    const list = [...(children.get(parentId) ?? [])].sort(
      (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)
    );
    for (const folder of list) {
      rows.push({ folder, depth });
      walk(folder.id, depth + 1);
    }
  }
  walk(null, 0);
  return rows;
}

export function FolderPickerModal({
  title,
  folders,
  disabledIds,
  currentFolderId,
  onCancel,
  onPick
}: FolderPickerModalProps) {
  const rows = useMemo(() => flatten(folders), [folders]);

  return (
    <SheetModal titleId="vault-folder-picker-title" onClose={onCancel}>
      <OverlayHeader>
        <OverlayHeaderContent>
          <OverlayTitle id="vault-folder-picker-title">{title}</OverlayTitle>
        </OverlayHeaderContent>
        <OverlayCloseButton label="Close folder picker" onClick={onCancel} />
      </OverlayHeader>
      <OverlayBody>
        <ul className={styles.list} role="listbox" aria-label="Destination folder">
          <li role="option" aria-selected={currentFolderId === null}>
            <button type="button" className={styles.option} onClick={() => onPick(null)}>
              <FolderOpen size={14} aria-hidden="true" />
              Top level
            </button>
          </li>
          {rows.map(({ folder, depth }) => {
            const disabled = disabledIds?.has(folder.id) ?? false;
            return (
              <li key={folder.id} role="option" aria-selected={currentFolderId === folder.id} aria-disabled={disabled}>
                <button
                  type="button"
                  className={styles.option}
                  style={{ paddingLeft: `${0.6 + depth * 0.9}rem` }}
                  disabled={disabled}
                  onClick={() => onPick(folder.id)}
                >
                  <Folder size={14} aria-hidden="true" />
                  {folder.name}
                </button>
              </li>
            );
          })}
        </ul>
      </OverlayBody>
    </SheetModal>
  );
}

type DeleteFolderModalProps = {
  folderName: string;
  onCancel: () => void;
  onConfirm: (mode: VaultFolderDeleteMode) => Promise<void>;
};

const DELETE_MODES: Array<{ mode: VaultFolderDeleteMode; label: string; hint: string }> = [
  { mode: "empty-only", label: "Delete only if empty", hint: "Fails if the folder still has pages or folders." },
  { mode: "move-to-parent", label: "Delete folder, keep contents", hint: "Pages and sub-folders move up one level." },
  { mode: "archive", label: "Delete folder and archive its pages", hint: "Pages go to the archive; you can restore them later." }
];

export function DeleteFolderModal({ folderName, onCancel, onConfirm }: DeleteFolderModalProps) {
  const [mode, setMode] = useState<VaultFolderDeleteMode>("move-to-parent");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    try {
      await onConfirm(mode);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetModal titleId="vault-delete-folder-title" onClose={onCancel} isBusy={busy} busyLabel="Deleting folder">
      <OverlayHeader>
        <OverlayHeaderContent>
          <OverlayTitle id="vault-delete-folder-title">Delete folder &quot;{folderName}&quot;</OverlayTitle>
        </OverlayHeaderContent>
        <OverlayCloseButton label="Close" onClick={onCancel} />
      </OverlayHeader>
      <OverlayBody>
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>What happens to what is inside?</legend>
          {DELETE_MODES.map((option) => (
            <label key={option.mode} className={styles.radioRow}>
              <input
                type="radio"
                name="vault-delete-mode"
                checked={mode === option.mode}
                onChange={() => setMode(option.mode)}
              />
              <span>
                <strong>{option.label}</strong>
                <span className={styles.hint}>{option.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </OverlayBody>
      <OverlayFooter>
        <div className={styles.footer}>
          <ActionButton variant="OUTLINE" fullWidth={false} icon={<X size={16} aria-hidden="true" />} onClick={onCancel}>
            Cancel
          </ActionButton>
          <ActionButton actionType="ERROR" fullWidth={false} onClick={() => void submit()}>
            Delete folder
          </ActionButton>
        </div>
      </OverlayFooter>
    </SheetModal>
  );
}
