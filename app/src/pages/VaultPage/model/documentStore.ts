import {
  getVaultPage,
  updateVaultPage,
  VAULT_PAGE_CONFLICT,
  type UpdateVaultPageBody,
  type VaultPage
} from "../../../api/vault";
import { ApiRequestFailedError, isApiAbortError, isApiOfflineError } from "../../../api/client";

export type DraftField =
  | "title"
  | "content"
  | "aliases"
  | "tags"
  | "entityType"
  | "canonStatus"
  | "properties"
  | "profile";

export type SaveState = "saved" | "dirty" | "saving" | "offline" | "conflict" | "error";

export type DocumentState = {
  pageId: string;
  phase: "loading" | "ready" | "error";
  loadError: string | null;
  /** Last page the server confirmed. */
  server: VaultPage | null;
  /** What the editors show: the server page with unsaved edits applied. */
  draft: VaultPage | null;
  dirty: readonly DraftField[];
  save: SaveState;
  saveError: string | null;
  /** The newer page the server holds when a save lost the race. */
  conflict: VaultPage | null;
};

type Notice = { text: string; type: "info" | "warning" | "error" | "success" };

type StoreOptions = {
  campaignId: string;
  onPageSaved: (page: VaultPage) => void;
  onNotice: (notice: Notice) => void;
};

const AUTOSAVE_DEBOUNCE_MS = 900;
const OFFLINE_RETRY_MS = 10_000;
const QUIET = { suppressFailureToast: true } as const;
const DRAFT_FIELDS: readonly DraftField[] = [
  "title",
  "content",
  "aliases",
  "tags",
  "entityType",
  "canonStatus",
  "properties",
  "profile"
];

function sameValue(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * Open vault documents, shared by every tab and pane that shows the same page. It owns autosave:
 * a save sends only the fields that changed, guarded by `baseRevision`; a failed or conflicting
 * write is never reported as saved, and the typed text stays in the draft until it is stored or
 * the user explicitly takes the other version.
 */
export class VaultDocumentStore {
  private readonly docs = new Map<string, DocumentState>();
  private readonly listeners = new Set<() => void>();
  private readonly timers = new Map<string, number>();
  private readonly inFlight = new Set<string>();

  constructor(private readonly options: StoreOptions) {
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.handleOnline);
    }
  }

  dispose() {
    window.removeEventListener("online", this.handleOnline);
    for (const timer of this.timers.values()) window.clearTimeout(timer);
    this.timers.clear();
    this.listeners.clear();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get(pageId: string): DocumentState | undefined {
    return this.docs.get(pageId);
  }

  /** True while anything typed is not stored on the server. */
  hasUnsaved(): boolean {
    for (const doc of this.docs.values()) {
      if (doc.dirty.length > 0 || doc.save === "saving") return true;
    }
    return false;
  }

  /** A version counter for components that summarize all documents (tab dirty dots, window title). */
  private version = 0;
  getVersion = () => this.version;

  private emit() {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }

  private put(pageId: string, next: DocumentState) {
    this.docs.set(pageId, next);
    this.emit();
  }

  private patch(pageId: string, changes: Partial<DocumentState>) {
    const current = this.docs.get(pageId);
    if (!current) return;
    this.put(pageId, { ...current, ...changes });
  }

  async load(pageId: string, force = false) {
    const existing = this.docs.get(pageId);
    if (existing && !force && existing.phase !== "error") return;
    if (existing && existing.dirty.length > 0 && existing.phase === "ready") return;

    this.put(pageId, {
      pageId,
      phase: "loading",
      loadError: null,
      server: null,
      draft: null,
      dirty: [],
      save: "saved",
      saveError: null,
      conflict: null
    });

    try {
      const page = await getVaultPage(this.options.campaignId, pageId, QUIET);
      this.put(pageId, {
        pageId,
        phase: "ready",
        loadError: null,
        server: page,
        draft: page,
        dirty: [],
        save: "saved",
        saveError: null,
        conflict: null
      });
    } catch (error) {
      if (isApiAbortError(error)) return;
      this.patch(pageId, {
        phase: "error",
        loadError: isApiOfflineError(error)
          ? "You appear to be offline."
          : errorMessage(error, "This page could not be loaded.")
      });
    }
  }

  /** Replaces a document with a page returned by another operation (restore, move, archive). */
  adopt(page: VaultPage) {
    const current = this.docs.get(page.id);
    if (current && current.dirty.length > 0 && current.save !== "saved") {
      // Keep unsaved edits; only refresh the server copy's metadata so the next save uses the new revision.
      this.put(page.id, {
        ...current,
        server: page,
        draft: { ...page, ...this.pickDirty(current) }
      });
      return;
    }

    this.put(page.id, {
      pageId: page.id,
      phase: "ready",
      loadError: null,
      server: page,
      draft: page,
      dirty: [],
      save: "saved",
      saveError: null,
      conflict: null
    });
  }

  private pickDirty(doc: DocumentState): Partial<VaultPage> {
    const picked: Record<string, unknown> = {};
    for (const field of doc.dirty) {
      if (doc.draft) picked[field] = doc.draft[field];
    }
    return picked as Partial<VaultPage>;
  }

  edit(pageId: string, changes: Partial<Pick<VaultPage, DraftField>>, immediate = false) {
    const doc = this.docs.get(pageId);
    if (!doc || !doc.draft || !doc.server || doc.draft.archivedAt) return;

    const dirty = new Set(doc.dirty);
    const draft = { ...doc.draft };

    for (const field of DRAFT_FIELDS) {
      if (!(field in changes)) continue;
      const value = changes[field];
      if (sameValue(value, draft[field])) continue;
      (draft as Record<string, unknown>)[field] = value;
      if (sameValue(value, doc.server[field])) dirty.delete(field);
      else dirty.add(field);
    }

    const stuck = doc.save === "conflict" || doc.save === "offline";
    this.put(pageId, {
      ...doc,
      draft,
      dirty: [...dirty],
      save: stuck ? doc.save : dirty.size > 0 ? (doc.save === "saving" ? "saving" : "dirty") : doc.save === "saving" ? "saving" : "saved",
      saveError: stuck ? doc.saveError : null
    });

    if (!stuck && dirty.size > 0) {
      if (immediate) void this.flush(pageId);
      else this.schedule(pageId);
    }
  }

  private schedule(pageId: string, delay = AUTOSAVE_DEBOUNCE_MS) {
    const existing = this.timers.get(pageId);
    if (existing !== undefined) window.clearTimeout(existing);
    this.timers.set(
      pageId,
      window.setTimeout(() => {
        this.timers.delete(pageId);
        void this.flush(pageId);
      }, delay)
    );
  }

  flushAll() {
    for (const pageId of this.docs.keys()) void this.flush(pageId);
  }

  private handleOnline = () => {
    for (const [pageId, doc] of this.docs) {
      if (doc.save === "offline") void this.flush(pageId);
    }
  };

  async flush(pageId: string): Promise<void> {
    const timer = this.timers.get(pageId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      this.timers.delete(pageId);
    }

    const doc = this.docs.get(pageId);
    if (!doc || !doc.draft || !doc.server || doc.dirty.length === 0) return;
    if (doc.save === "conflict" || this.inFlight.has(pageId)) return;

    const sent: Partial<Record<DraftField, unknown>> = {};
    for (const field of doc.dirty) sent[field] = doc.draft[field];
    if (sent.entityType !== undefined && sent.profile === undefined) sent.profile = doc.draft.profile;

    const body: UpdateVaultPageBody = {
      baseRevision: doc.server.revision,
      ...(sent as Omit<UpdateVaultPageBody, "baseRevision">)
    };
    if (sent.title !== undefined) body.rewriteLinks = true;

    this.inFlight.add(pageId);
    this.patch(pageId, { save: "saving", saveError: null });

    try {
      const saved = await updateVaultPage(this.options.campaignId, pageId, body, QUIET);
      this.inFlight.delete(pageId);
      this.finishSave(pageId, saved, sent);
    } catch (error) {
      this.inFlight.delete(pageId);
      this.failSave(pageId, error, sent);
    }
  }

  private finishSave(pageId: string, saved: VaultPage, sent: Partial<Record<DraftField, unknown>>) {
    const doc = this.docs.get(pageId);
    if (!doc || !doc.draft) return;

    const remaining = doc.dirty.filter((field) => {
      const wasSent = field in sent || (field === "profile" && "profile" in sent);
      return !wasSent || !sameValue(doc.draft![field], sent[field]);
    });
    const draft: VaultPage = { ...saved };
    for (const field of remaining) (draft as Record<string, unknown>)[field] = doc.draft[field];
    // Keep what was typed for fields that were stored, so the caret never jumps on normalization.
    for (const field of DRAFT_FIELDS) {
      if (field in sent && !remaining.includes(field) && field === "content") {
        draft.content = doc.draft.content;
      }
    }

    this.put(pageId, {
      ...doc,
      server: saved,
      draft,
      dirty: remaining,
      save: remaining.length > 0 ? "dirty" : "saved",
      saveError: null,
      conflict: null
    });
    this.options.onPageSaved(saved);
    if (remaining.length > 0) this.schedule(pageId, 200);
  }

  private failSave(pageId: string, error: unknown, sent: Partial<Record<DraftField, unknown>>) {
    const doc = this.docs.get(pageId);
    if (!doc) return;

    if (isApiAbortError(error)) {
      this.patch(pageId, { save: doc.dirty.length > 0 ? "dirty" : "saved" });
      return;
    }

    if (isApiOfflineError(error)) {
      this.patch(pageId, { save: "offline", saveError: "Offline. Your changes are kept and will save when the connection returns." });
      this.schedule(pageId, OFFLINE_RETRY_MS);
      return;
    }

    if (error instanceof ApiRequestFailedError) {
      if (error.code === VAULT_PAGE_CONFLICT) {
        const details = error.details as { page?: VaultPage } | undefined;
        if (details?.page) {
          this.patch(pageId, { save: "conflict", conflict: details.page, saveError: null });
          return;
        }
      }

      const detailField = (error.details as { field?: string } | undefined)?.field;
      const titleRejected =
        "title" in sent &&
        (error.code === "VAULT_TITLE_CONFLICT" ||
          (error.code === "INVALID_VAULT_INPUT" && detailField === "title"));

      if (titleRejected && doc.server && doc.draft) {
        // Keep the rest of the edits: only the rename is dropped.
        const dirty = doc.dirty.filter((field) => field !== "title");
        this.put(pageId, {
          ...doc,
          draft: { ...doc.draft, title: doc.server.title },
          dirty,
          save: dirty.length > 0 ? "dirty" : "saved",
          saveError: null
        });
        this.options.onNotice({ text: `Not renamed: ${error.message}`, type: "warning" });
        if (dirty.length > 0) this.schedule(pageId, 200);
        return;
      }
    }

    this.patch(pageId, {
      save: "error",
      saveError: errorMessage(error, "Could not save. Your changes are kept here.")
    });
    this.schedule(pageId, OFFLINE_RETRY_MS * 3);
  }

  /** Re-applies my edited fields on top of the newer server page, then saves. */
  keepMine(pageId: string) {
    const doc = this.docs.get(pageId);
    if (!doc || !doc.conflict || !doc.draft) return;

    const draft: VaultPage = { ...doc.conflict, ...this.pickDirty(doc) };
    this.put(pageId, {
      ...doc,
      server: doc.conflict,
      draft,
      conflict: null,
      save: "dirty",
      saveError: null
    });
    void this.flush(pageId);
  }

  /** Drops my unsaved edits in favor of the newer server page. */
  takeTheirs(pageId: string) {
    const doc = this.docs.get(pageId);
    if (!doc || !doc.conflict) return;

    this.put(pageId, {
      pageId,
      phase: "ready",
      loadError: null,
      server: doc.conflict,
      draft: doc.conflict,
      dirty: [],
      save: "saved",
      saveError: null,
      conflict: null
    });
    this.options.onPageSaved(doc.conflict);
  }

  forget(pageId: string) {
    const doc = this.docs.get(pageId);
    if (doc && (doc.dirty.length > 0 || doc.save === "saving")) return;
    this.docs.delete(pageId);
    this.emit();
  }
}
