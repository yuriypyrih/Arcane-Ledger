import type { VaultAiChange, VaultAiChangeAction } from "../models/VaultAiOperation.js";

/** Pure undo planning: decides, from the current state, whether each recorded change can be reversed. */

export type UndoPageState = { revision: number; archived: boolean; content: string };
export type UndoRelationshipState = { updatedAt: string };
export type UndoFolderState = { childFolders: number; livePages: number };

export type UndoState = {
  pages: Map<string, UndoPageState | null>;
  relationships: Map<string, UndoRelationshipState | null>;
  folders: Map<string, UndoFolderState | null>;
};

export type UndoVerdict = "revert" | "already-undone" | "already-gone" | "kept" | "conflict";

export type UndoStep = {
  index: number;
  action: VaultAiChangeAction;
  verdict: UndoVerdict;
  reason: string;
  pageId?: string;
  relationshipId?: string;
  folderId?: string;
};

function decide(change: VaultAiChange, state: UndoState): Pick<UndoStep, "verdict" | "reason"> {
  if (change.undone) {
    return { verdict: "already-undone", reason: "Already reverted." };
  }

  if (change.action === "create_page") {
    const page = state.pages.get(change.pageId?.toString() ?? "") ?? null;

    if (!page || page.archived) {
      return { verdict: "already-gone", reason: "The page no longer exists in the vault." };
    }

    return page.revision === change.after.revision
      ? { verdict: "revert", reason: "The page is unedited since it was created; it will be archived." }
      : { verdict: "conflict", reason: "The page was edited after it was created, so it was not archived." };
  }

  if (change.action === "append_to_page") {
    const page = state.pages.get(change.pageId?.toString() ?? "") ?? null;
    const appended = typeof change.after.appended === "string" ? change.after.appended : "";
    const originalLength = Number(change.before?.contentLength);

    if (!page) {
      return { verdict: "already-gone", reason: "The page no longer exists in the vault." };
    }

    if (page.archived) {
      return { verdict: "conflict", reason: "The page is archived; restore it before undoing the addition." };
    }

    if (
      page.revision !== change.after.revision ||
      page.content.length !== originalLength + appended.length ||
      !page.content.endsWith(appended)
    ) {
      return { verdict: "conflict", reason: "The page was edited after the addition, so the text was not removed." };
    }

    return { verdict: "revert", reason: "The page is unchanged since the addition; the added text will be removed." };
  }

  if (change.action === "create_relationship") {
    const relationship = state.relationships.get(change.relationshipId?.toString() ?? "") ?? null;

    if (!relationship) {
      return { verdict: "already-gone", reason: "The relationship no longer exists." };
    }

    return relationship.updatedAt === change.after.updatedAt
      ? { verdict: "revert", reason: "The relationship is unedited; it will be removed." }
      : { verdict: "conflict", reason: "The relationship was edited after it was created, so it was not removed." };
  }

  const folder = state.folders.get(change.folderId?.toString() ?? "") ?? null;

  if (!folder) {
    return { verdict: "already-gone", reason: "The folder no longer exists." };
  }

  return folder.childFolders === 0 && folder.livePages === 0
    ? { verdict: "revert", reason: "The folder is empty; it will be removed." }
    : { verdict: "kept", reason: "The folder now holds other content, so it was kept." };
}

/** One step per recorded change, in reverse order of application. */
export function planUndo(changes: VaultAiChange[], state: UndoState): UndoStep[] {
  return changes
    .map((change, index): UndoStep => ({
      index,
      action: change.action,
      ...decide(change, state),
      ...(change.pageId ? { pageId: change.pageId.toString() } : {}),
      ...(change.relationshipId ? { relationshipId: change.relationshipId.toString() } : {}),
      ...(change.folderId ? { folderId: change.folderId.toString() } : {})
    }))
    .reverse();
}

/** Any conflict blocks the whole undo; nothing is reverted until every change is reversible. */
export const hasUndoConflict = (steps: UndoStep[]) => steps.some((step) => step.verdict === "conflict");
