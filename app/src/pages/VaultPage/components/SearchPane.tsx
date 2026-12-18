import { useCallback, useEffect, useRef, useState } from "react";
import SearchField from "../../../components/SearchField";
import { isApiAbortError } from "../../../api/client";
import {
  searchVault,
  VAULT_CANON_STATUSES,
  VAULT_ENTITY_TYPES,
  type VaultCanonStatus,
  type VaultEntityType,
  type VaultSearchResult
} from "../../../api/vault";
import EntityIcon from "../EntityIcon";
import { ENTITY_META, CANON_META } from "../entityMeta";
import { useVault } from "../model/VaultContext";
import { folderPathOf } from "../model/useVaultTree";
import styles from "./SearchPane.module.css";
import controls from "../vaultControls.module.css";

/** Highest search request already applied, so remounting the pane does not replay it. */
let consumedRequest = 0;

const PAGE_SIZE = 20;
const MAX_OFFSET = 200;

function parseTags(text: string) {
  return text
    .split(/[\s,]+/)
    .map((tag) => tag.replace(/^#/, "").toLowerCase())
    .filter(Boolean);
}

/** Full-text search with filters, shown in the left panel. */
function SearchPane() {
  const { campaignId, tree, explorerRequest, openPage } = useVault();
  const [q, setQ] = useState("");
  const [tagText, setTagText] = useState("");
  const [folderId, setFolderId] = useState("");
  const [entityType, setEntityType] = useState<"" | VaultEntityType>("");
  const [canonStatus, setCanonStatus] = useState<"" | VaultCanonStatus>("");
  const [results, setResults] = useState<VaultSearchResult[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const generation = useRef(0);

  useEffect(() => {
    if (explorerRequest?.kind !== "search" || explorerRequest.nonce <= consumedRequest) return;
    consumedRequest = explorerRequest.nonce;
    setQ(explorerRequest.q);
    setTagText(explorerRequest.tags.join(" "));
    setResetSignal((value) => value + 1);
  }, [explorerRequest]);

  const run = useCallback(
    async (offset: number) => {
      const run = ++generation.current;
      const tags = parseTags(tagText);
      if (!q.trim()) {
        setResults([]);
        setHasMore(false);
        setState("idle");
        return;
      }

      setState("loading");
      try {
        const response = await searchVault(
          campaignId,
          {
            q: q.trim(),
            tags,
            folderId: folderId || undefined,
            entityType: entityType || undefined,
            canonStatus: canonStatus || undefined,
            limit: PAGE_SIZE,
            offset
          },
          { suppressFailureToast: true }
        );
        if (run !== generation.current) return;
        setResults((current) => (offset === 0 ? response.items : [...current, ...response.items]));
        setHasMore(response.hasMore && offset + PAGE_SIZE * 2 <= MAX_OFFSET);
        setError(null);
        setState("idle");
      } catch (caught) {
        if (isApiAbortError(caught) || run !== generation.current) return;
        setError(caught instanceof Error ? caught.message : "Search failed.");
        setState("error");
      }
    },
    [campaignId, canonStatus, entityType, folderId, q, tagText]
  );

  useEffect(() => {
    void run(0);
  }, [run]);

  return (
    <div className={styles.pane}>
      <SearchField
        value={q}
        onValueChange={setQ}
        resetSignal={resetSignal}
        debounceMs={250}
        className={controls.input}
        placeholder="Search titles, aliases, tags, text"
        aria-label="Search the vault"
        autoFocus
      />
      <div className={styles.filters}>
        <input
          className={controls.input}
          aria-label="Filter by tags"
          placeholder="Tags (space separated)"
          value={tagText}
          onChange={(event) => setTagText(event.target.value)}
        />
        <select className={controls.select} aria-label="Filter by folder" value={folderId} onChange={(event) => setFolderId(event.target.value)}>
          <option value="">All folders</option>
          <option value="root">Top level only</option>
          {tree.folders.map((folder) => (
            <option key={folder.id} value={folder.id}>
              {folderPathOf(folder.id, tree.foldersById).map((item) => item.name).join(" / ")}
            </option>
          ))}
        </select>
        <select className={controls.select} aria-label="Filter by entity type" value={entityType} onChange={(event) => setEntityType(event.target.value as "" | VaultEntityType)}>
          <option value="">Any type</option>
          {VAULT_ENTITY_TYPES.map((type) => (
            <option key={type} value={type}>
              {ENTITY_META[type].label}
            </option>
          ))}
        </select>
        <select className={controls.select} aria-label="Filter by canon status" value={canonStatus} onChange={(event) => setCanonStatus(event.target.value as "" | VaultCanonStatus)}>
          <option value="">Any canon status</option>
          {VAULT_CANON_STATUSES.map((status) => (
            <option key={status} value={status}>
              {CANON_META[status].label}
            </option>
          ))}
        </select>
      </div>

      <div aria-live="polite" className={styles.results}>
        {state === "error" ? <p className={controls.error}>{error}</p> : null}
        {!q.trim() ? <p className={controls.empty}>Type to search. Whole words match inside text; titles and aliases match by prefix.</p> : null}
        {q.trim() && state === "idle" && results.length === 0 ? <p className={controls.empty}>No pages match.</p> : null}
        <ul className={styles.list}>
          {results.map((result) => (
            <li key={result.id}>
              <button type="button" className={styles.result} onClick={() => openPage(result.id)}>
                <span className={styles.resultTitle}>
                  <EntityIcon type={result.entityType} />
                  <span className={styles.titleText}>{result.title}</span>
                  <span className={styles.matchedOn}>{result.matchedOn}</span>
                </span>
                {result.snippet ? <span className={styles.snippet}>{result.snippet}</span> : null}
                {result.tags.length > 0 ? <span className={styles.tags}>{result.tags.map((tag) => `#${tag}`).join(" ")}</span> : null}
              </button>
            </li>
          ))}
        </ul>
        {state === "loading" ? <p className={controls.muted}>Searching...</p> : null}
        {hasMore && state !== "loading" ? (
          <button type="button" className={controls.textButton} onClick={() => void run(results.length)}>
            Load more
          </button>
        ) : null}
      </div>
    </div>
  );
}

export default SearchPane;
