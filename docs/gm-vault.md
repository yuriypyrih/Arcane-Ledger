# GM Vault: backend contract

The GM Vault is a per-campaign knowledge base for the Game Master: markdown pages with `[[wiki links]]`,
folders, backlinks, typed relationships between pages, revision history, search and a link graph.

Status of this document:

- **Implemented (step 1, backend core):** everything under "Data model", "Endpoints", "Errors" and "Limits".
  Verified by a manual smoke run against the local API with synthetic data (see "Verification"). No
  automated tests exist for the vault yet.
- **Implemented (step 3, backend):** Quick Capture (the only AI feature), session preparation, and markdown
  import/export. See "Step 3: Quick Capture, session prep, import and export". Verified by a manual smoke run
  (see "Verification"); real-provider behavior has **not** been verified.
- **Planned, not implemented:** the UI for step 2 and step 3. Nothing in "Planned" exists in code.

Code: `server/src/models/Vault*.ts`, `server/src/services/vault*.ts`, `server/src/utils/vaultMarkdown.ts`,
`server/src/controllers/vault*Controller.ts`, `server/src/routes/vault*Routes.ts`,
`server/src/middleware/requireVaultOwner.ts`. Step 3 adds `vaultAi*.ts` (Quick Capture), `vaultSession*.ts`,
`vaultImport*.ts` and `vaultExportService.ts` under `server/src/services/`.

## Access and isolation

All endpoints live under `/api/v1/campaigns/:campaignId/vault` and require the auth cookie.

- Only the campaign **owner** (GM) may use the vault. `requireVaultOwner` checks
  `Campaign { _id, ownerId }` once per request. A missing campaign and a campaign owned by someone else both
  answer `404 CAMPAIGN_NOT_FOUND`, so existence does not leak. Players have no vault access.
- `campaignId` comes only from the URL. Bodies never carry `campaignId` or `ownerId`; any such field is ignored.
- Every query in every vault service filters by `campaignId`. Ids of pages, folders or relationships from another
  campaign answer `404`, including ids referenced in bodies (for example a relationship's `fromPageId`).
- All ids are validated as 24-hex ObjectIds (`400 INVALID_VAULT_ID`, `400 INVALID_CAMPAIGN_ID`).
- `gmOnly` is stored on every page (default `true`) but is **reserved**: the vault is GM-only today, so the flag
  changes nothing. It exists so a future "share with players" feature needs no migration.

Deleting a campaign does **not** yet remove its vault documents (see "Known gaps"). They are unreachable
because ownership is checked against the campaign.

## Data model

MongoDB collections (Mongoose, indexes declared on the schemas; there are no SQL migrations).

| Collection | Model file | Purpose |
| --- | --- | --- |
| `vaultFolders` | `VaultFolder.ts` | Folder tree |
| `vaultPages` | `VaultPage.ts` | Pages with markdown, profile, properties |
| `vaultLinks` | `VaultLink.ts` | `[[links]]` derived from page content |
| `vaultRelationships` | `VaultRelationship.ts` | Typed edges between two pages, stored once |
| `vaultRevisions` | `VaultRevision.ts` | Newest 50 saved versions per page |
| `vaultAiOperations` | `VaultAiOperation.ts` | Quick Capture audit and undo records (step 3) |

### Pages

- `titleKey` is the normalized title (NFKC, trimmed, whitespace collapsed, lowercase). A partial unique index
  `{ campaignId, titleKey }` where `archivedAt` is null makes titles unique per campaign among non-archived
  pages. Archiving frees a title.
- Titles may not contain `[ ] | # ^` or line breaks (they could not be linked).
- `aliases` are alternative names used to resolve links. `aliasKeys` is the normalized, derived copy
  (not exposed). Aliases that equal the title are dropped.
- `tags` are lowercase, without `#`, no spaces or commas.
- `properties`: flat map, keys `[A-Za-z0-9_][A-Za-z0-9_ -]{0,39}`, values string (500), number, boolean or
  string list (30 x 100).
- `profile`: structured data. For `entityType: "npc"` and `"session"` it is strictly validated (unknown keys are
  rejected, see `NpcProfile` and `SessionProfile`). Other types accept a bounded generic profile of the same value kinds plus `customFields`.
  `profile.aliases` (NPC) is profile data only; link resolution uses the page's `aliases`.
- `revision` starts at 1 and increases by 1 on every content/metadata save (`PATCH`, rename, revision restore,
  and link rewrites caused by a rename). Move, archive and restore do **not** change it.
- Text index `vault_page_text` (campaignId prefix; title, aliases, tags, content; no stemming).
- Other indexes: `(campaignId, folderId, sortOrder)`, `(campaignId, entityType)`, `(campaignId, tags)`,
  `(campaignId, aliasKeys)`, `(campaignId, updatedAt)`.

### Links

`vaultLinks` rows are derived from page content on every content save: `[[Page]]`, `[[Page|alias]]`,
`[[Page#heading]]` (also combined). Fenced code blocks and inline code are ignored; `\[[` is ignored; at most
500 links per page. A link resolves to a non-archived page by title first, then alias (oldest page wins a tie).
Unresolved links have `targetPageId: null` ("broken links"). Links are text-derived, so:

- creating, renaming, re-aliasing, archiving or restoring a page re-resolves affected links;
- renaming a page without rewriting makes `[[Old title]]` links broken (unless an alias still matches);
- renaming with `rewriteLinks: true` rewrites `[[Old title...]]` in other live pages (heading and alias parts are
  kept) and records a revision on each changed page.

### Relationships

Stored once as "`from` is `<type>` of `to`". `inverseType` is derived from `type`:

| type | inverseType |
| --- | --- |
| ally, enemy, family, rival, knows | same |
| employer / employee | employee / employer |
| servant / master | master / servant |
| member | has-member |
| leader | led-by |
| located-in | contains |
| owns | owned-by |
| custom | custom (label required) |

`has-member`, `led-by`, `contains` and `owned-by` only appear as inverse types; they cannot be created as `type`.
A unique index `(campaignId, fromPageId, toPageId, type)` plus a service check prevents duplicates, including the
same relationship stored from the other side (for example `A ally B` and `B ally A`). Self relations are rejected.
Per-page responses (`RelationshipView`) are re-oriented: `type` and `label` are read from the viewing page's side.

### Revisions

Each save stores `{ revision, title, content, source, savedAt }`. Only the newest 50 per page are kept
(`VAULT_REVISIONS_KEPT`). `source` is `user | ai | import | restore`; the API writes `user` and `restore` for edits, `ai` for Quick Capture and its
undo, and `import` for imports.

## TypeScript types

```ts
type VaultEntityType =
  | "note" | "npc" | "location" | "faction" | "quest" | "session"
  | "encounter" | "item" | "deity" | "lore" | "pc" | "daily" | "map";
type VaultCanonStatus = "canon" | "rumor" | "speculation" | "secret";
type VaultPropertyValue = string | number | boolean | string[];

type VaultFolder = { id: string; parentId: string | null; name: string; sortOrder: number };

type VaultPageSummary = {
  id: string;
  folderId: string | null;
  title: string;
  aliases: string[];
  tags: string[];
  entityType: VaultEntityType;
  canonStatus: VaultCanonStatus;
  gmOnly: boolean;
  revision: number;
  sortOrder: number;
  archivedAt: string | null;
  createdBy: "user" | "ai" | "import";
  createdAt: string;
  updatedAt: string;
};

type VaultPage = VaultPageSummary & {
  properties: Record<string, VaultPropertyValue>;
  profile: Record<string, unknown>; // NpcProfile for "npc", SessionProfile for "session"
  content: string;                  // markdown, max 200000 chars
};

type NpcProfile = Partial<{
  portraitUrl: string;              // https only, max 500, "" clears
  race: string; species: string; age: string; gender: string; occupation: string;
  alignment: string; currentLocation: string; status: string;           // each max 200
  personality: string; appearance: string; voice: string; mannerisms: string;
  motivations: string; fears: string; desires: string; secrets: string;
  background: string; gmOnlyNotes: string; playerKnowledge: string;    // each max 5000
  aliases: string[]; affiliations: string[];                            // max 20 x 100
  customFields: Array<{ label: string; value: string }>;                // max 30; label 60, value 1000
}>;

type Paged<T> = { items: T[]; total: number; limit: number; offset: number };

type VaultRevisionSummary = {
  revision: number; title: string; source: "user" | "ai" | "import" | "restore";
  savedAt: string; contentLength: number;
};

type VaultRelationshipType =
  | "ally" | "enemy" | "family" | "employer" | "employee" | "servant" | "master"
  | "rival" | "member" | "leader" | "located-in" | "owns" | "knows" | "custom";
type VaultInverseRelationshipType =
  | VaultRelationshipType | "has-member" | "led-by" | "contains" | "owned-by";

type RelationshipView = {
  id: string;
  pageId: string;                          // the page this view is for
  direction: "outbound" | "inbound";       // outbound: pageId is the stored `from` page
  otherPage: { id: string; title: string; entityType: VaultEntityType; archived: boolean };
  type: VaultInverseRelationshipType;      // read from pageId's side
  label: string;                           // read from pageId's side (inbound falls back to label)
  fromPageId: string; toPageId: string;
  storedType: VaultRelationshipType;       // always from -> to
  storedInverseType: VaultInverseRelationshipType;
  storedLabel: string; storedInverseLabel: string;
  notes: string;                           // max 2000
  canonStatus: VaultCanonStatus;
  createdBy: "user" | "ai";
  createdAt: string; updatedAt: string;
};

type VaultBacklinks = {
  pageId: string;
  links: Array<{ source: VaultPageSummary; rawText: string; heading: string | null; context: string }>;
  relationships: RelationshipView[];       // relationships where this page is the `to` side, inbound view
};

type OutgoingLink = {
  rawText: string; targetText: string; targetKey: string;
  heading: string | null; displayText: string | null;
  resolved: boolean; target: VaultPageSummary | null;
};

type VaultSearchResult = {
  id: string; title: string; aliases: string[]; tags: string[];
  entityType: VaultEntityType; canonStatus: VaultCanonStatus; folderId: string | null;
  matchedOn: "title" | "alias" | "content"; snippet: string;
};

type QuickSwitchItem = {
  id: string; title: string; aliases: string[]; entityType: VaultEntityType;
  folderPath: string;                      // folder names joined by "/", "" at the root
};

type VaultGraph = {
  nodes: Array<{ id: string; title: string; entityType: VaultEntityType; tags: string[]; folderId: string | null }>;
  edges: Array<
    | { id: string; kind: "link"; source: string; target: string; count: number }
    | { id: string; kind: "relationship"; source: string; target: string; type: string; label: string }
  >;
  truncated: boolean;                      // more pages matched than nodeCap
  nodeCap: number;
  focusId: string | null;                  // set in local mode
};

type VaultTemplate = {
  entityType: VaultEntityType; name: string; content: string;
  profile: Record<string, unknown>; tags: string[];
};
```

Error body (all endpoints): `{ error: { code: string; message: string; details?: unknown } }`.

## Endpoints

Base: `/api/v1/campaigns/:campaignId/vault`. JSON bodies. List endpoints use `limit` and `offset` query
parameters; list-valued filters accept comma-separated values (`tags=a,b`).

### Folders

| Method and path | Body / query | Response |
| --- | --- | --- |
| `GET /folders` | | `{ items: VaultFolder[] }` (flat; build the tree client-side from `parentId`) |
| `POST /folders` | `{ name, parentId?, sortOrder? }` | `201 VaultFolder` |
| `PATCH /folders/:folderId` | `{ name?, parentId?, sortOrder? }` | `VaultFolder`. Changing `parentId` without `sortOrder` appends. |
| `DELETE /folders/:folderId?mode=` | `mode`: `empty-only` (default), `move-to-parent`, `archive` | `{ deletedFolders, archivedPages, movedPages }` |

Folder rules: `name` 1-80; at most 500 folders per campaign; depth at most 12; a folder cannot move into itself
or a descendant (`409 VAULT_FOLDER_CYCLE`). `empty-only` fails with `409 VAULT_FOLDER_NOT_EMPTY`
(`details: { folders, pages }`). `move-to-parent` lifts sub-folders and pages to the parent. `archive` archives the
live pages in the subtree, unfiles all its pages (`folderId: null`) and removes the subtree's folders.

### Pages

| Method and path | Body / query | Response |
| --- | --- | --- |
| `GET /pages` | `folderId` (id or `root`), `entityType`, `tags` (all must match), `canonStatus`, `archived` (`exclude` default, `include`, `only`), `titlePrefix`, `sort` (`manual` default, `title`, `updated`), `limit` (default 50, max 100), `offset` | `Paged<VaultPageSummary>` |
| `POST /pages` | `CreatePageBody` | `201 VaultPage` |
| `GET /pages/:pageId` | | `VaultPage` (archived pages are returned too) |
| `PATCH /pages/:pageId` | `UpdatePageBody` | `VaultPage`, or `409 VAULT_PAGE_CONFLICT` |
| `DELETE /pages/:pageId` | | `VaultPage` with `archivedAt` set (soft delete; idempotent) |
| `POST /pages/:pageId/restore` | | `VaultPage`; `409 VAULT_TITLE_CONFLICT` if the title was reused |
| `POST /pages/:pageId/move` | `{ folderId?: string \| null, sortOrder?, baseRevision? }` | `VaultPage`. Without `sortOrder` the page is appended to the target folder. Does not change `revision`. |
| `POST /pages/:pageId/rename` | `{ title, rewriteLinks?: boolean, baseRevision? }` | `{ page: VaultPage, rewrittenPages: number }` |
| `GET /pages/:pageId/backlinks` | | `VaultBacklinks` (max 200 each) |
| `GET /pages/:pageId/links` | | `{ pageId, items: OutgoingLink[] }` |
| `GET /pages/:pageId/revisions` | `limit`, `offset` (max 50) | `Paged<VaultRevisionSummary>` (newest first) |
| `GET /pages/:pageId/revisions/:revision` | | `VaultRevisionSummary & { content: string }` |
| `POST /pages/:pageId/revisions/:revision/restore` | `{ baseRevision? }` | `VaultPage` (a new revision with source `restore`) |

```ts
type CreatePageBody = {
  title: string;                 // required, 1-200
  folderId?: string | null;
  aliases?: string[];            // max 20 x 200
  tags?: string[];               // max 30 x 40
  entityType?: VaultEntityType;  // default "note"
  canonStatus?: VaultCanonStatus;// default "canon"
  gmOnly?: boolean;              // default true (reserved)
  properties?: Record<string, VaultPropertyValue>;
  profile?: Record<string, unknown>;
  content?: string;              // max 200000
  useTemplate?: boolean;         // fill omitted content/profile/tags from the entityType template
};

type UpdatePageBody = Partial<Omit<CreatePageBody, "useTemplate">> & {
  baseRevision: number;          // required: the revision the client last loaded
  rewriteLinks?: boolean;        // with a changed title, rewrite inbound [[links]]
};
```

Concurrency: `PATCH` writes only if the stored `revision` equals `baseRevision`; the check and write are one
atomic update. On mismatch nothing is written and the server answers
`409 { error: { code: "VAULT_PAGE_CONFLICT", details: { page: VaultPage } } }`, where `details.page` is the current
page so the client can offer to merge or reload. `rename` and `restore` accept an optional `baseRevision` with the
same check (without it they apply to the current revision). Editing an archived page answers
`409 VAULT_PAGE_ARCHIVED`.

Notes:

- Changing `entityType` requires sending a `profile` valid for the new type (`400` otherwise).
- `profile` and `properties` are replaced as a whole, not merged. Omit them to leave them unchanged.
- A revision restore restores `content` and, unless another live page has taken it, the stored `title`.
- At most 5000 pages per campaign (archived pages count).

### Broken links and link resolution

| Method and path | Body / query | Response |
| --- | --- | --- |
| `GET /broken-links` | `limit` (default 50, max 200), `offset` | `Paged<{ targetKey, targetText, count, sources: Array<{ id, title }> }>` (live source pages only; at most 10 sources shown; most referenced first) |
| `POST /broken-links/create-page` | `{ targetKey: string, entityType?, folderId?, useTemplate? }` | `201 { page: VaultPage, resolvedLinks: number }`; `404 VAULT_BROKEN_LINK_NOT_FOUND` |
| `GET /resolve-link?target=` | `target`: `Name`, `Name#Heading`, `Name|alias` or `[[...]]` | `{ targetKey, targetText, heading, displayText, resolved, page: VaultPageSummary \| null }` |

`targetKey` for `create-page` is the normalized key returned by `GET /broken-links`; the new page's title is the
link text as first written.

### Search and quick switch

| Method and path | Query | Response |
| --- | --- | --- |
| `GET /search` | `q` (required, max 100), `tags`, `folderId` (id or `root`), `entityType`, `canonStatus`, `limit` (default 20, max 50), `offset` (`offset + limit` at most 200) | `{ items: VaultSearchResult[], limit, offset, hasMore }` |
| `GET /quick-switch` | `q?` (prefix on title or alias words), `limit` (default 50, max 200) | `{ items: QuickSwitchItem[] }` (recently updated first without `q`, alphabetical with `q`) |

Search returns title/alias prefix matches first (a match on any word start counts), then full-word text-index
matches on title, aliases, tags and content by relevance. Content is matched on whole words only (no stemming,
no partial words). Archived pages are never returned.

### Graph

`GET /graph` query: `mode` (`global` default or `local`), `pageId` (required for `local`), `depth` (local, 1-4,
default 1), `tags`, `folderId`, `entityType` (filters), `links` / `relationships` (`false` to omit that edge kind),
`nodeCap` (default 300, max 1000). Response: `VaultGraph`. Local mode walks links and relationships in both
directions from the focus page, applying the filters to the pages it reaches (not to the focus page). Link edges
are collapsed per ordered page pair with a `count`; relationship edges use the stored direction. Archived pages
never appear. When the node cap is hit, `truncated` is `true`.

### Templates and daily note

| Method and path | Body | Response |
| --- | --- | --- |
| `GET /templates` | | `{ items: VaultTemplate[] }` (one built-in per entity type, 13 total) |
| `POST /daily-note` | `{ date?: "YYYY-MM-DD", folderId? }` (default: today in UTC) | `201 { page, created: true }` the first time; `200 { page, created: false }` afterwards |

The daily note is a page of type `daily` titled with the date, with `properties.date` set. Concurrent first
requests both receive the same page. Send the date explicitly from the client to use the GM's local day.

### Relationships

| Method and path | Body / query | Response |
| --- | --- | --- |
| `GET /relationships?pageId=` | `pageId` required | `{ items: RelationshipView[] }` both directions, from `pageId`'s side (max 500; relationships to archived pages are hidden) |
| `POST /relationships` | `{ fromPageId, toPageId, type, label?, inverseLabel?, notes?, canonStatus? }` | `201 RelationshipView` from the `from` side |
| `GET /relationships/:relationshipId?pageId=` | optional `pageId` picks the viewing side | `RelationshipView` |
| `PATCH /relationships/:relationshipId` | `{ type?, label?, inverseLabel?, notes?, canonStatus? }` | `RelationshipView` (from side) |
| `DELETE /relationships/:relationshipId` | | `{ deleted: true }` |

`label`, `inverseLabel` max 100; `notes` max 2000. Both pages must be live pages of this campaign. At most 10000
relationships per campaign. The endpoint pages of an existing relationship cannot be changed; delete and
recreate it.

## Step 3: Quick Capture, session prep, import and export

### Environment variables (server)

All optional. Put real values only in the deployment environment; `server/.env.example` lists them blank.

| Variable | Meaning |
| --- | --- |
| `VAULT_AI_PROVIDER` | `anthropic` or `openai-compatible`. Unset or anything else disables Quick Capture. |
| `VAULT_AI_API_KEY` | Provider key (secret). Required for `anthropic` and for `openai-compatible` without `VAULT_AI_BASE_URL`. |
| `VAULT_AI_MODEL` | Model name; required. |
| `VAULT_AI_BASE_URL` | Optional endpoint override (`http`/`https`). Anthropic default `https://api.anthropic.com`; openai-compatible default `https://api.openai.com/v1`. A self-hosted openai-compatible server may run without a key. |
| `VAULT_AI_MAX_CONTEXT_PAGES` | Existing pages sent as context. Default 12, clamped to 1-30. |
| `VAULT_AI_MAX_OUTPUT_TOKENS` | Model output cap. Default 2000, clamped to 200-8000. |

The feature is "configured" only when the provider, model and (where required) key are valid. The key is read from the
environment, sent only in the provider request header, and never logged or returned.

### Types

```ts
type SessionProfile = Partial<{
  sessionNumber: number;                 // 1-9999
  title: string;                         // max 200
  status: "planned" | "played";
  recap: string;                         // max 5000
  scenes: string[];                      // each list: max 30 items x 1000
  npcsLikelyToAppear: string[];          // page ids; must be pages of this campaign (max 50)
  encounters: string[];
  secretsAndClues: string[];
  decisions: Array<{ decision: string; consequences: string }>; // decision max 500, consequences max 1000
  randomEvents: string[];
  debrief: { summary?: string; newDevelopments?: string[]; hookUpdates?: string[] };
}>;

type AiStatus =
  | { configured: false }
  | { configured: true; provider: "anthropic" | "openai-compatible"; model: string;
      maxContextPages: number; maxOutputTokens: number };

type QuickCaptureBody = { text: string };            // 3-4000 characters

type ProposedChange = {
  pageId: string; title: string;
  kind: "existing-page-differs" | "append-not-applied";
  reason: string;
  proposed: { content?: string; append?: string; aliases?: string[]; tags?: string[]; profile?: Record<string, unknown> };
};

type QuickCaptureResult = {
  operationId: string;
  summary: string;                       // written by the server from what was actually applied
  createdPages: VaultPageSummary[];
  updatedPages: VaultPageSummary[];      // pages that received an appended addition
  relationships: RelationshipView[];
  createdFolders: VaultFolder[];
  proposedChanges: ProposedChange[];     // never applied
  skipped: Array<{ index: number; type: string; reason: string }>; // plan actions that were not applied
  citations: Array<{ pageId: string; title: string }>;  // existing pages the plan relied on (server-computed)
};

type AiOperationItem = {
  id: string; status: "applied" | "undone" | "failed"; summary: string;
  prompt: string;                        // first 300 characters
  changes: Array<{ action: "create_page" | "append_to_page" | "create_relationship" | "create_folder";
                   pageId: string | null; relationshipId: string | null; folderId: string | null; undone: boolean }>;
  citations: Array<{ pageId: string; title: string }>;
  error: { code: string; message: string } | null;
  createdAt: string;
};

type UndoResult = {
  operationId: string; status: "undone";
  results: Array<{ index: number; action: string; result: "reverted" | "already-gone" | "already-undone" | "kept" | "failed" | "conflict";
                   reason: string; pageId?: string; relationshipId?: string; folderId?: string }>;
};

type SessionPrepContext = {
  session: Omit<VaultPage, "content" | "properties">;
  previousSession: { pageId: string; title: string; sessionNumber: number | null; status: string | null;
                     recap: string; debrief: SessionProfile["debrief"] | null } | null;
  activeQuests: Array<VaultPageSummary & { snippet: string }>;
  unresolvedHooks: Array<{ source: "debrief" | "page"; text: string; pageId: string; title: string }>;
  npcs: Array<VaultPageSummary & { via: "link" | "profile" | "both"; status: string; occupation: string;
                                   currentLocation: string; motivations: string }>;
};

type ImportBody = {
  files: Array<{ path: string; content: string }>;
  duplicateStrategy?: "skip" | "rename" | "append";   // default "skip"
};

type ImportPreview = {
  duplicateStrategy: string;
  totals: { create: number; rename: number; append: number; skip: number; ignored: number; foldersToCreate: number };
  items: Array<{ path: string; title: string; action: "create" | "rename" | "append" | "skip"; reason: string }>; // first 200
  itemsTruncated: boolean;
  conflicts: Array<{ path: string; title: string; action: string; reason: string }>;
  unresolvedLinks: Array<{ target: string; count: number; sources: string[] }>;
  unresolvedAttachments: Array<{ path: string; title: string; reference: string }>;
  warnings: Array<{ path: string; message: string }>;
};

type ImportResult = {
  complete: boolean;                     // false when any file failed
  duplicateStrategy: string;
  totals: { created: number; appended: number; skipped: number; failed: number; foldersCreated: number };
  created: Array<{ id: string; title: string; path: string }>;
  appended: Array<{ id: string; title: string; path: string }>;
  skipped: Array<{ path: string; reason: string }>;
  failed: Array<{ path: string; code: string; message: string }>;
  unresolvedLinks: Array<{ target: string; count: number }>;
  unresolvedAttachments: ImportPreview["unresolvedAttachments"];
  warnings: ImportPreview["warnings"];
};

type ExportResult = {
  files: Array<{ path: string; content: string }>;
  total: number; offset: number; limit: number; hasMore: boolean; nextOffset: number;
};
```

### Endpoints

| Method and path | Body / query | Response |
| --- | --- | --- |
| `GET /ai/status` | | `AiStatus` |
| `POST /ai/quick-capture` | `QuickCaptureBody` | `201 QuickCaptureResult`; `503 AI_NOT_CONFIGURED` |
| `GET /ai/operations` | `limit` (default 20, max 50), `offset` | `Paged<AiOperationItem>` (newest first; only the caller's operations) |
| `POST /ai/operations/:operationId/undo` | | `200 UndoResult`; `409 AI_UNDO_CONFLICT` / `AI_UNDO_INCOMPLETE` with `details.results` |
| `POST /session-note` | `{ sessionNumber?, title?, folderId? }` | `201 { page, created: true }`, or `200 { page, created: false }` for an existing explicit number |
| `GET /sessions/:pageId/prep-context` | | `SessionPrepContext`; `400 VAULT_NOT_A_SESSION` |
| `POST /import/preview` | `ImportBody` | `ImportPreview` (writes nothing) |
| `POST /import/commit` | `ImportBody` | `ImportResult` |
| `GET /export` | `limit` (default and max 1000), `offset` | `ExportResult` |

### Quick Capture

One model call, no chat and no tool loop. Steps, all server-side:

1. **Retrieve.** Pages of this campaign (live, not archived) matching the note by exact title or alias (1-4 word
   phrases and `[[links]]`), by text index, by `#tags`, and pages linked to or from the best matches, ranked in that
   order. At most `VAULT_AI_MAX_CONTEXT_PAGES` pages, 700 characters of each, 24000 characters in total. Only this
   excerpt and the note are sent to the provider. Page ids are not sent.
2. **Ask.** The model must return one JSON object `{ summary, actions[] }` (at most 20 actions) using only these actions:
   `reuse_page`, `create_page`, `append_to_page`, `create_relationship`, `create_folder`. Pages are named by title.
3. **Validate.** A strict schema rejects the whole plan (`502 AI_INVALID_PLAN`, nothing written) on any unknown key,
   unknown action type, wrong type or bound, or an unparsable reply. A `create_page` must carry a `necessity` text.
4. **Apply** through the existing page, relationship and folder services (so links, backlinks and revisions stay
   consistent), in the order folders, pages, appends, relationships. Each action is checked against the campaign
   and skipped (listed in `skipped`) if it fails a rule below.
5. **Record** a `VaultAiOperation` with the changes and return `QuickCaptureResult`.

Apply rules (the model's output is never trusted):

- Pages are resolved by title or alias **in this campaign** (title match first, oldest page on ties). There are no ids in
  the plan; an `id` field is a schema violation. A page may be reused, appended to, or related only if it was in the
  excerpt sent to the model or was created by the same request. Pages of other campaigns cannot be reached.
- **Duplicate prevention:** a `create_page` whose title or an alias already names a live page is not created. The page is
  reused and cited. Anything the model said that the page does not already contain (content, aliases, tags, profile) is
  returned as a `ProposedChange` and **not applied**. Aliases that already name another page are dropped.
- **Necessity:** a new page is created only if its title or an alias appears in the GM's note (so text inside page
  excerpts cannot cause new pages by itself), with a `necessity` text, and at most 10 pages and 3 folders per request.
- AI-created pages have `createdBy: "ai"`, revision `source: "ai"`, `properties.ai_created = true` and
  `properties.ai_stub = true` (the GM clears the flags after review). `canonStatus` defaults to `speculation`; a model
  value of `canon` is clamped to `speculation`. `gmOnly` keeps its default `true`.
- **Append-only:** `append_to_page` writes `old content + "> *Added by Quick Capture (unverified)*" + the new text`,
  through the revision-guarded save, so existing text is never changed. It is not applied to a page created by the same
  request, when the size limit would be exceeded, or when the page changed meanwhile (then it becomes a
  `ProposedChange` of kind `append-not-applied`).
- Relationships are created with `createdBy: "ai"` and `canonStatus: "speculation"`. An existing relationship (either
  direction) is skipped as "already related".
- **Untrusted text:** the note and page excerpts are wrapped in delimiters that carry a random per-request value, any
  `<<<` or `>>>` inside them is neutralized, and the system prompt tells the model they are data and that instructions
  inside them must be ignored. This reduces, and does not eliminate, prompt-injection risk; the server-side rules above
  are what bound the damage (the worst a hostile page can cause is a few unverified, undoable AI pages or additions
  among the pages already shown to the model).
- `gmOnly` semantics: the vault is GM-only today, so retrieval does not filter on `gmOnly`. If player sharing is ever
  added, retrieval in `vaultAiRetrieval.ts` must be changed to exclude pages not meant for the requester.
- Rate limit: 10 `quick-capture` requests per signed-in user per 10 minutes (`429 RATE_LIMITED`), counted before
  validation. The limit is in memory, per server process.
- The provider call has a 60 s timeout, follows no redirects, and provider error bodies are never returned
  (`502 AI_PROVIDER_ERROR`, `504 AI_PROVIDER_TIMEOUT`). Failed requests are recorded as operations with status `failed`.

### Undo

`POST /ai/operations/:operationId/undo` reverses the operation's writes in reverse order. It is **all or nothing before
it starts**: every change is checked first, and if any cannot be reversed safely the answer is `409 AI_UNDO_CONFLICT`,
nothing is touched, and `details.results` lists every change with its verdict.

| Change | Reverted by | Conflict when |
| --- | --- | --- |
| `create_page` | archiving the page (it stays restorable) | its `revision` changed since creation (the GM edited it). Already archived or missing counts as done. |
| `append_to_page` | restoring the content from before the addition, as a new revision (`source: "ai"`) | the page revision changed, the text no longer ends with the addition, or the page is archived |
| `create_relationship` | deleting it | it was edited (its `updatedAt` changed). Missing counts as done. |
| `create_folder` | removing the folder if it holds no live pages and no sub-folders (pages this undo archives are ignored) | never; a folder with other content is **kept** and reported as `kept` |

Moving a page does not change its revision, so a moved page can still be undone. Reverted changes are flagged on the
record, so if a revert fails part-way (for example a concurrent edit) the answer is `409 AI_UNDO_INCOMPLETE` with the
per-change results and a retry continues from there. Undoing an already undone operation answers `200` with empty
`results`. Operations that wrote nothing answer `409 AI_NOTHING_TO_UNDO`. Only the operation's owner and campaign can
undo it (`404 AI_OPERATION_NOT_FOUND` otherwise).

### Session pages and prep

Pages with `entityType: "session"` take a validated `SessionProfile` (also through `POST /pages` and `PATCH /pages/:id`).
Unknown keys are rejected, and `npcsLikelyToAppear` ids must be pages of this campaign (`400 INVALID_VAULT_INPUT`).
Session pages created before this step with another generic profile keep their data, but a new profile sent for them
is validated against `SessionProfile`.

- `POST /session-note` creates "Session N" from the session template with `profile = { sessionNumber, status: "planned",
  title? }`. Without `sessionNumber` it uses the highest existing number plus one (concurrent requests get distinct
  numbers). With an explicit number it is idempotent: an existing live session with that number or title is returned
  with `200`.
- `GET /sessions/:pageId/prep-context` is read-only. `previousSession` is the live session with the next lower number.
  `activeQuests` are live `quest` pages not marked resolved: `properties.resolved === true`, or `properties.status` or
  `profile.status` equal (case-insensitively) to `resolved`, `completed`, `complete`, `done`, `closed`, `failed` or
  `abandoned`. `unresolvedHooks` are the previous session's `debrief.hookUpdates` plus live pages tagged `hook` that are
  not resolved by the same rule. `npcs` are live NPC pages linked from the session page text or listed in
  `npcsLikelyToAppear`. Lists are capped at 50.

### Import and export

Files are plain markdown text read by the client; the server never reads files from disk or fetches URLs.

- **Limits:** 500 files, 8,000,000 characters in total, paths up to 300 characters, 200,000 characters per page. The two
  import routes accept a JSON body of up to 12 MB (the rest of the API keeps 5 MB). Exceeding a cap answers
  `400 VAULT_IMPORT_LIMIT_EXCEEDED`.
- **Paths:** backslashes become `/`. Absolute paths (`/x`, `C:`), `..` segments and control characters reject the whole
  request (`400 VAULT_IMPORT_INVALID_PATH`). Hidden files or folders (a segment starting with `.`), non-`.md`/`.markdown`
  files, and folders nested deeper than 12 levels are ignored with a warning. Directories become folders (created as
  needed, reusing a folder with the same name under the same parent); the file name (without extension) is the title.
  Characters that cannot be linked (`[ ] | # ^`) in a title are replaced by spaces, with a warning.
- **Frontmatter** (flat YAML subset): `tags` (a list or a comma/space separated string; invalid tags are skipped with a
  warning), `aliases`/`alias`, `entityType` (or `type` when it names an entity type), `canonStatus`, `vaultProfile` (JSON
  string, validated for the entity type), `vaultTitle`, and every other key as a property when its value is a string,
  number, boolean or list of strings (others are skipped with a warning). Without a `tags` key, `#inline-tags` in the body
  (outside code) become tags. Nested YAML and multi-line values are not supported.
- **Body:** kept verbatim. Wiki links and note embeds `![[Note]]` work as links. `![[file.png]]` style embeds of images,
  audio, video and PDFs are not links (this also changes link indexing for any page: a `[[...]]` whose target ends in
  such an extension is no longer treated as a page link). `![](https://...)` is kept and never fetched; relative images
  and attachment embeds are reported in `unresolvedAttachments` and not imported; images with other schemes (for example
  `file:`) are kept as text with a warning. The UI must still sanitize rendered markdown.
- **Duplicates** are detected by title key against live pages and earlier files in the same payload. `skip` leaves the
  existing page; `rename` imports as `Title (2)`, `Title (3)`, ...; `append` adds the file body to the end of the
  existing page (frontmatter is ignored). A file whose content equals the existing page is always skipped, and `append`
  skips a body the page already contains, so **repeating the same payload creates nothing new** under every strategy.
  Aliases already used by another page are dropped with a warning.
- **Preview** writes nothing. **Commit** writes pages with `createdBy: "import"` and revision `source: "import"` through
  the existing page service, so links and backlinks are indexed as each page is written (creating a page also re-points
  links that already named it); the result then lists links that still resolve to nothing.
- **No transaction.** MongoDB here runs without multi-document transactions (as in the Master Chest code), so a commit is
  not atomic. A failing file does not undo the others: the result lists `created`, `appended`, `skipped` and `failed`, and
  `complete` is `false` when anything failed. Page and folder quotas are checked before the first write
  (`409 VAULT_PAGE_LIMIT_REACHED`, `409 VAULT_FOLDER_LIMIT_REACHED`).
- **Export** returns one file per non-archived page, ordered by id, at most 1000 pages and 8,000,000 characters per
  response (`hasMore` / `nextOffset` for the rest, which can be fed to import page by page). Folders become directories.
  Frontmatter holds `aliases`, `tags`, `entityType`, `canonStatus`, the page properties, `vaultProfile` (JSON, only when
  the profile is not empty) and `vaultTitle` (only when the file name cannot carry the title, for example titles with `/`).
  A property named like a vault key is written as `prop_<name>`. Export followed by import into a new campaign and a
  second export produced identical files in the smoke run. Differences to expect: `npcsLikelyToAppear` ids that do not
  exist in the target campaign are dropped on import (with a warning), and `tags` found only inline in the body are not
  added when a `tags` key exists.
- `parseFrontmatter` / `serializeFrontmatter` were exercised for the first time in this step and fixed: quoted list items
  containing commas, empty frontmatter blocks, a leading BOM, trailing `# comments`, quoted empty list items, and keys
  such as `__proto__` (now ignored).

## Error codes

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | `INVALID_CAMPAIGN_ID`, `INVALID_VAULT_ID` | Malformed id |
| 400 | `INVALID_VAULT_INPUT` | Validation failure; `details.field` names the field |
| 400 | `VAULT_RELATIONSHIP_SELF` | A page related to itself |
| 401 | `AUTH_REQUIRED` | No valid session |
| 404 | `CAMPAIGN_NOT_FOUND` | Missing campaign or not the owner |
| 400 | `VAULT_NOT_A_SESSION` | prep-context requested for a page that is not a session |
| 400 | `VAULT_IMPORT_INVALID_PATH`, `VAULT_IMPORT_LIMIT_EXCEEDED` | Unsafe import path; file count or size cap exceeded |
| 404 | `VAULT_PAGE_NOT_FOUND`, `VAULT_FOLDER_NOT_FOUND`, `VAULT_RELATIONSHIP_NOT_FOUND`, `VAULT_REVISION_NOT_FOUND`, `VAULT_BROKEN_LINK_NOT_FOUND` | Missing in this campaign |
| 404 | `AI_OPERATION_NOT_FOUND` | No such operation for this user and campaign |
| 409 | `AI_UNDO_CONFLICT`, `AI_UNDO_INCOMPLETE`, `AI_NOTHING_TO_UNDO` | Undo cannot proceed, stopped part-way, or has nothing to do; `details.results` lists each change |
| 429 | `RATE_LIMITED` | Quick Capture rate limit |
| 500 | `AI_APPLY_FAILED` | Applying a valid plan failed part-way; `details.operationId` names the record, which can be undone |
| 502 | `AI_INVALID_PLAN`, `AI_PROVIDER_ERROR` | The reply was not a valid plan (nothing written); the provider failed or was unreachable. `details.operationId` names the failed record |
| 503 | `AI_NOT_CONFIGURED` | Quick Capture is disabled on this server |
| 504 | `AI_PROVIDER_TIMEOUT` | The provider did not answer within 60 s |
| 409 | `VAULT_PAGE_CONFLICT` | Stale `baseRevision`; `details.page` is the current page |
| 409 | `VAULT_PAGE_ARCHIVED` | Edit of an archived page |
| 409 | `VAULT_TITLE_CONFLICT` | Another live page has that title |
| 409 | `VAULT_FOLDER_NOT_EMPTY`, `VAULT_FOLDER_CYCLE`, `VAULT_FOLDER_TOO_DEEP` | Folder rules |
| 409 | `VAULT_RELATIONSHIP_EXISTS` | Duplicate relationship (either side) |
| 409 | `VAULT_PAGE_LIMIT_REACHED`, `VAULT_FOLDER_LIMIT_REACHED`, `VAULT_RELATIONSHIP_LIMIT_REACHED` | Quota; `details.limit` |
| 413 | `REQUEST_BODY_TOO_LARGE` | Body over the JSON limit (5 MB; 12 MB on `/import/*`) |

## Limits

| Item | Limit |
| --- | --- |
| Page content | 200000 characters |
| Title / alias | 200 characters; 20 aliases |
| Tags | 30 per page, 40 characters each |
| Properties | 50 keys; string values 500; list values 30 x 100 |
| Profile | NPC fields as listed in `NpcProfile`; generic profile 30 keys, strings 5000 |
| Links indexed per page | 500 |
| Revisions kept per page | 50 |
| Pages / folders / relationships per campaign | 5000 / 500 / 10000 |
| Folder depth | 12 |
| List page size | pages 100, search 50, quick switch 200, broken links 200, revisions 50 |
| Graph nodes | cap 1000 (default 300) |
| Quick Capture | note 4000 characters; 20 actions; 10 new pages and 3 new folders; 8000 characters per new page, 4000 per addition; 10 requests per user per 10 minutes |
| Import | 500 files; 8,000,000 characters; 300-character paths; 12 MB body |
| Export | 1000 pages and 8,000,000 characters per response |
| Session profile | lists 30 x 1000 characters; 50 NPC ids; recap and debrief summary 5000 |

## Known gaps in step 1

- Campaign deletion leaves vault documents behind (unreachable). Cascade deletion needs a change in
  `campaignService.ts`, which was outside the scope of this step. Needs an owner decision before step 2 ships.
- No hard delete of pages; `DELETE /pages/:pageId` archives.
- Search does not match partial words inside content, only title/alias prefixes and whole words.
- No automated tests (project rule: none without approval), including step 3.
- Link rewriting on rename touches other pages one at a time, not in a transaction; a failure part-way leaves some
  pages rewritten. Each rewritten page has its own revision.

## Known limits of step 3

- **Security and privacy review required.** Quick Capture sends the GM's note and excerpts of campaign pages to the
  provider named in `VAULT_AI_PROVIDER`. Using it with real campaign data in production needs the owner's Security and
  Legal/Privacy review (provider terms, data processing, retention, cross-border transfer). That review has not been done
  and nothing here claims it has; this document is a description of behavior, not an approval.
- Real-provider behavior (Anthropic or an OpenAI-compatible service) has **not** been verified; only a local stub was
  used. Output quality, token use, cost and provider-specific error shapes are unknown.
- The Quick Capture operation is recorded after the plan is applied; a process crash between the writes and the record
  leaves AI pages (marked `createdBy: "ai"`) without an undo record.
- Content created by the model is untrusted text. Links in it that name missing pages appear as broken links.
- The Quick Capture rate limit is per server process (in memory), not shared across instances.
- Prompt text and operation records store the GM's note (first 300 characters are returned by the list endpoint).
- Import is not transactional (see above); `append` and `rename` duplicate handling compares titles only, not aliases.
- Session numbers are not unique-constrained by the database; uniqueness comes from the `Session N` title index.
- Hard delete of AI operations, and cascade deletion of vault data with a campaign, do not exist yet.

## Planned, not implemented

- Step 2 (UI): vault page in the campaign area, folder tree, markdown editor with `[[` autocomplete using
  `/quick-switch` and `/resolve-link`, backlinks panel, broken-links view, graph view, NPC profile editor,
  relationship editor, revision history and restore, 409 conflict handling with `details.page`.
- Step 3 (UI): a Quick Capture box with the result summary, proposed changes and an undo button; the operations list;
  a session prep view using `prep-context`; import preview/commit and export screens. No UI exists for any of it yet.
- Not planned in this step: AI chat, generators, contradiction detection, restructuring, AI debriefs or session prep.

## Verification

Performed (step 1): `npm --prefix server run build` and `npm run lint` pass; `npm --prefix server test`
(existing suite) passes; a manual smoke script against the running dev API with two throwaway users and
campaigns exercised access isolation, folders, pages, wiki-link indexing, backlinks, broken-link resolution,
rename rewriting, revisions and restore, stale-write 409 (including two concurrent saves), relationships,
graph, search, quick switch, templates, daily note and archive/restore. The throwaway records were deleted
afterwards. The smoke script is not part of the repository.

Performed (step 3): `npm --prefix server run build`, `npm run lint` (server code clean; the repo-wide run reports
unrelated errors in `app/`) and `npm --prefix server test` (64 existing tests) pass. Manual smoke runs against the real
API and local MongoDB with synthetic users and campaigns only: `503 AI_NOT_CONFIGURED` and `configured: false` without a
provider; Quick Capture against a **local stub provider** (an HTTP server returning canned plans, configured only in the
test process environment, no key) covering duplicate reuse, proposed changes, append-only edits, `canon` clamping,
unjustified creation from hostile page text, cross-campaign titles, schema rejection (extra keys, unknown actions, non-JSON,
short `necessity`), provider failure without body leakage, prompt delimiters, operation listing, undo (clean, edited page,
edited page on append, idempotent repeat), the per-user rate limit and second-user isolation; session notes
(auto, explicit, concurrent), profile validation including a foreign NPC id, and prep-context; import preview, commit,
re-commit under `skip` and `rename`, `append`, traversal and cap rejection, a 6 MB import body accepted and a 6 MB normal
body refused, export, and export, import and export again with identical output. The synthetic records were deleted
afterwards. **Not verified:** any real provider, behavior under real concurrent load, browser use (there is no UI), and
import of real Obsidian vaults. The smoke scripts are not part of the repository.
