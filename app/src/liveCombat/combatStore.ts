import { useSyncExternalStore } from "react";
import { getMyCombat, type MyCombat, type MyCombatPrompt } from "../api";

// What the signed-in player must do right now, shared by the global prompt and the
// character sheet's initiative roll. It is refetched whenever the server reports a change.
const EMPTY: MyCombat = { prompts: [], yourTurn: [] };
let state: MyCombat = EMPTY;
const listeners = new Set<() => void>();

function emit(next: MyCombat) {
  state = next;
  listeners.forEach((listener) => listener());
}

export async function refreshMyCombat() {
  try {
    emit(await getMyCombat({ suppressFailureToast: true }));
  } catch {
    // Keep the last known state. A failed refresh must not clear a pending prompt.
  }
}

export function clearMyCombat() {
  emit(EMPTY);
}

export function useMyCombat(): MyCombat {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    () => state
  );
}

/** The pending initiative request for a cloud character, if the GM asked for one. */
export function getPendingInitiative(remoteCharacterId: string | undefined): MyCombatPrompt | null {
  if (!remoteCharacterId) {
    return null;
  }

  return state.prompts.find((prompt) => prompt.characterId === remoteCharacterId) ?? null;
}
