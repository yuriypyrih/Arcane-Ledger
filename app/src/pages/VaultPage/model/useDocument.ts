import { useEffect, useSyncExternalStore } from "react";
import type { DocumentState } from "./documentStore";
import { useVault } from "./VaultContext";

/** Subscribes to one open document and makes sure it is loaded. */
export function useDocument(pageId: string): DocumentState | undefined {
  const { docs } = useVault();
  const state = useSyncExternalStore(
    docs.subscribe,
    () => docs.get(pageId),
    () => undefined
  );

  useEffect(() => {
    void docs.load(pageId);
  }, [docs, pageId]);

  return state;
}

/** Re-renders when any document changes (tab dirty dots, unload guard). */
export function useDocumentsVersion(): number {
  const { docs } = useVault();
  return useSyncExternalStore(docs.subscribe, docs.getVersion, () => 0);
}
