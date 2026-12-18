import { TriangleAlert } from "lucide-react";
import type { VaultPage } from "../../../api/vault";
import { useVault } from "../model/VaultContext";
import controls from "../vaultControls.module.css";
import styles from "./PageView.module.css";

type ConflictBannerProps = {
  pageId: string;
  mine: VaultPage;
  theirs: VaultPage;
};

/** Shown when a save lost the race. Nothing is overwritten until the user picks a side. */
function ConflictBanner({ pageId, mine, theirs }: ConflictBannerProps) {
  const { docs, notify } = useVault();

  function copyMine() {
    navigator.clipboard
      ?.writeText(mine.content)
      .then(() => notify("Your text was copied.", "success"))
      .catch(() => notify("Could not copy. Select the text in the editor instead.", "warning"));
  }

  return (
    <div className={styles.banner} role="alert" data-tone="danger">
      <p className={styles.bannerText}>
        <TriangleAlert size={14} aria-hidden="true" />
        <span>
          <strong>This page changed elsewhere</strong> (saved {new Date(theirs.updatedAt).toLocaleString()}). Your edits are
          kept here and are not saved yet.
        </span>
      </p>
      <div className={styles.bannerActions}>
        <button type="button" className={controls.textButton} onClick={() => docs.keepMine(pageId)} title="Apply the fields you edited on top of their version, then save.">
          Keep mine (apply on top of theirs)
        </button>
        <button type="button" className={controls.textButton} onClick={() => docs.takeTheirs(pageId)} title="Discard your unsaved edits and load their version.">
          Take theirs
        </button>
        <button type="button" className={controls.textButton} onClick={copyMine}>
          Copy my text
        </button>
      </div>
    </div>
  );
}

export default ConflictBanner;
