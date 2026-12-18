import {
  OverlayBody,
  OverlayCloseButton,
  OverlayHeader,
  OverlayHeaderContent,
  OverlayTitle,
  SheetModal
} from "../../../components/Overlay";
import type { VaultCommand } from "../model/commands";
import styles from "./ShortcutsDialog.module.css";

const EDITOR_SHORTCUTS = [
  { keys: "Ctrl/Cmd+K", label: "Command palette" },
  { keys: "Ctrl/Cmd+B", label: "Bold (in the editor)" },
  { keys: "Ctrl/Cmd+I", label: "Italic (in the editor)" },
  { keys: "Ctrl/Cmd+S", label: "Save now (in the editor)" },
  { keys: "[[", label: "Link to a page (suggestions appear)" },
  { keys: "Enter / Tab", label: "Continue a list / change its depth (in a list)" }
];

const TREE_SHORTCUTS = [
  { keys: "Arrow keys", label: "Move through files; Right/Left open or close a folder" },
  { keys: "Enter", label: "Open a page or toggle a folder" },
  { keys: "F2", label: "Rename" },
  { keys: "Delete", label: "Archive a page / delete a folder" },
  { keys: "Shift+F10", label: "Open the context menu" }
];

function ShortcutsDialog({ commands, onClose }: { commands: VaultCommand[]; onClose: () => void }) {
  return (
    <SheetModal titleId="vault-shortcuts-title" size="medium" onClose={onClose}>
      <OverlayHeader>
        <OverlayHeaderContent>
          <OverlayTitle id="vault-shortcuts-title">Keyboard shortcuts</OverlayTitle>
        </OverlayHeaderContent>
        <OverlayCloseButton label="Close shortcuts" onClick={onClose} />
      </OverlayHeader>
      <OverlayBody>
        <p className={styles.note}>
          Alt shortcuts avoid browser-reserved keys. On a Mac, Option can type symbols, so they only run there when
          the cursor is outside a text field; Ctrl/Cmd+K works everywhere.
        </p>
        <h4 className={styles.heading}>Workspace</h4>
        <dl className={styles.list}>
          {commands.filter((command) => command.shortcut).map((command) => (
            <div key={command.id} className={styles.row}>
              <dt>{command.title}</dt>
              <dd><kbd>{command.shortcut}</kbd></dd>
            </div>
          ))}
        </dl>
        <h4 className={styles.heading}>Editor</h4>
        <dl className={styles.list}>
          {EDITOR_SHORTCUTS.map((item) => (
            <div key={item.keys} className={styles.row}>
              <dt>{item.label}</dt>
              <dd><kbd>{item.keys}</kbd></dd>
            </div>
          ))}
        </dl>
        <h4 className={styles.heading}>File tree</h4>
        <dl className={styles.list}>
          {TREE_SHORTCUTS.map((item) => (
            <div key={item.keys} className={styles.row}>
              <dt>{item.label}</dt>
              <dd><kbd>{item.keys}</kbd></dd>
            </div>
          ))}
        </dl>
      </OverlayBody>
    </SheetModal>
  );
}

export default ShortcutsDialog;
