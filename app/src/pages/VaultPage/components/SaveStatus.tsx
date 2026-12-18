import { AlertTriangle, Check, CloudOff, LoaderCircle, Pencil, TriangleAlert } from "lucide-react";
import type { SaveState } from "../model/documentStore";
import styles from "./PageView.module.css";

const LABELS: Record<SaveState, string> = {
  saved: "Saved",
  saving: "Saving...",
  dirty: "Unsaved changes",
  offline: "Offline",
  conflict: "Conflict",
  error: "Not saved"
};

function SaveStatus({ state, detail }: { state: SaveState; detail?: string | null }) {
  const icons = {
    saved: <Check size={13} aria-hidden="true" />,
    saving: <LoaderCircle size={13} className={styles.spin} aria-hidden="true" />,
    dirty: <Pencil size={13} aria-hidden="true" />,
    offline: <CloudOff size={13} aria-hidden="true" />,
    conflict: <TriangleAlert size={13} aria-hidden="true" />,
    error: <AlertTriangle size={13} aria-hidden="true" />
  };

  return (
    <span className={styles.status} data-state={state} role="status" aria-live="polite" title={detail ?? undefined}>
      {icons[state]}
      {LABELS[state]}
    </span>
  );
}

export default SaveStatus;
