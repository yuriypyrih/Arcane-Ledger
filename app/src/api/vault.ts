import { apiDelete, apiGet, apiPatch, apiPost, type ApiRequestOptions } from "./client";

/** Typed client for the GM Vault API. Contract: docs/gm-vault.md. */

export const VAULT_ENTITY_TYPES = [
  "note",
  "npc",
  "location",
  "faction",
  "quest",
  "session",
  "encounter",
  "item",
  "deity",
  "lore",
  "pc",
  "daily",
  "map"
] as const;
export type VaultEntityType = (typeof VAULT_ENTITY_TYPES)[number];

export const VAULT_CANON_STATUSES = ["canon", "rumor", "speculation", "secret"] as const;
export type VaultCanonStatus = (typeof VAULT_CANON_STATUSES)[number];

export type VaultPropertyValue = string | number | boolean | string[];
export type VaultProperties = Record<string, VaultPropertyValue>;

export type VaultFolder = {
  id: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
};

export type VaultPageSummary = {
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

export type VaultPage = VaultPageSummary & {
  properties: VaultProperties;
  profile: Record<string, unknown>;
  content: string;
};

export type NpcProfile = Partial<{
  portraitUrl: string;
  race: string;
  species: string;
  age: string;
  gender: string;
  occupation: string;
  alignment: string;
  currentLocation: string;
  status: string;
  personality: string;
  appearance: string;
  voice: string;
  mannerisms: string;
  motivations: string;
  fears: string;
  desires: string;
  secrets: string;
  background: string;
  gmOnlyNotes: string;
  playerKnowledge: string;
  aliases: string[];
  affiliations: string[];
  customFields: Array<{ label: string; value: string }>;
}>;

export type Paged<T> = { items: T[]; total: number; limit: number; offset: number };

export type VaultRevisionSummary = {
  revision: number;
  title: string;
  source: "user" | "ai" | "import" | "restore";
  savedAt: string;
  contentLength: number;
};

export const VAULT_CREATABLE_RELATIONSHIP_TYPES = [
  "ally",
  "enemy",
  "family",
  "employer",
  "employee",
  "servant",
  "master",
  "rival",
  "member",
  "leader",
  "located-in",
  "owns",
  "knows",
  "custom"
] as const;
export type VaultRelationshipType = (typeof VAULT_CREATABLE_RELATIONSHIP_TYPES)[number];
export type VaultInverseRelationshipType =
  | VaultRelationshipType
  | "has-member"
  | "led-by"
  | "contains"
  | "owned-by";

export type VaultRelationshipView = {
  id: string;
  pageId: string;
  direction: "outbound" | "inbound";
  otherPage: { id: string; title: string; entityType: VaultEntityType; archived: boolean };
  type: VaultInverseRelationshipType;
  label: string;
  fromPageId: string;
  toPageId: string;
  storedType: VaultRelationshipType;
  storedInverseType: VaultInverseRelationshipType;
  storedLabel: string;
  storedInverseLabel: string;
  notes: string;
  canonStatus: VaultCanonStatus;
  createdBy: "user" | "ai";
  createdAt: string;
  updatedAt: string;
};

export type VaultBacklinks = {
  pageId: string;
  links: Array<{
    source: VaultPageSummary;
    rawText: string;
    heading: string | null;
    context: string;
  }>;
  relationships: VaultRelationshipView[];
};

export type VaultOutgoingLink = {
  rawText: string;
  targetText: string;
  targetKey: string;
  heading: string | null;
  displayText: string | null;
  resolved: boolean;
  target: VaultPageSummary | null;
};

export type VaultSearchResult = {
  id: string;
  title: string;
  aliases: string[];
  tags: string[];
  entityType: VaultEntityType;
  canonStatus: VaultCanonStatus;
  folderId: string | null;
  matchedOn: "title" | "alias" | "content";
  snippet: string;
};

export type VaultQuickSwitchItem = {
  id: string;
  title: string;
  aliases: string[];
  entityType: VaultEntityType;
  folderPath: string;
};

export type VaultGraphNode = {
  id: string;
  title: string;
  entityType: VaultEntityType;
  tags: string[];
  folderId: string | null;
};

export type VaultGraphEdge =
  | { id: string; kind: "link"; source: string; target: string; count: number }
  | {
      id: string;
      kind: "relationship";
      source: string;
      target: string;
      type: string;
      label: string;
    };

export type VaultGraph = {
  nodes: VaultGraphNode[];
  edges: VaultGraphEdge[];
  truncated: boolean;
  nodeCap: number;
  focusId: string | null;
};

export type VaultTemplate = {
  entityType: VaultEntityType;
  name: string;
  content: string;
  profile: Record<string, unknown>;
  tags: string[];
};

export type VaultBrokenLink = {
  targetKey: string;
  targetText: string;
  count: number;
  sources: Array<{ id: string; title: string }>;
};

export type CreateVaultPageBody = {
  title: string;
  folderId?: string | null;
  aliases?: string[];
  tags?: string[];
  entityType?: VaultEntityType;
  canonStatus?: VaultCanonStatus;
  gmOnly?: boolean;
  properties?: VaultProperties;
  profile?: Record<string, unknown>;
  content?: string;
  useTemplate?: boolean;
};

export type UpdateVaultPageBody = Partial<Omit<CreateVaultPageBody, "useTemplate">> & {
  baseRevision: number;
  rewriteLinks?: boolean;
};

export type PageListQuery = {
  folderId?: string;
  entityType?: VaultEntityType;
  tags?: string[];
  canonStatus?: VaultCanonStatus;
  archived?: "exclude" | "include" | "only";
  titlePrefix?: string;
  sort?: "manual" | "title" | "updated";
  limit?: number;
  offset?: number;
};

export type SearchQuery = {
  q: string;
  tags?: string[];
  folderId?: string;
  entityType?: VaultEntityType;
  canonStatus?: VaultCanonStatus;
  limit?: number;
  offset?: number;
};

export type GraphQuery = {
  mode?: "global" | "local";
  pageId?: string;
  depth?: number;
  tags?: string[];
  folderId?: string;
  entityType?: VaultEntityType;
  links?: boolean;
  relationships?: boolean;
  nodeCap?: number;
};

export type CreateRelationshipBody = {
  fromPageId: string;
  toPageId: string;
  type: VaultRelationshipType;
  label?: string;
  inverseLabel?: string;
  notes?: string;
  canonStatus?: VaultCanonStatus;
};

export type UpdateRelationshipBody = Partial<Omit<CreateRelationshipBody, "fromPageId" | "toPageId">>;

export const VAULT_PAGE_CONFLICT = "VAULT_PAGE_CONFLICT";

function vaultBase(campaignId: string) {
  return `campaigns/${encodeURIComponent(campaignId)}/vault`;
}

type QueryValue = string | number | boolean | string[] | undefined;

function toQuery(params: Record<string, QueryValue>): string {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || (Array.isArray(value) && value.length === 0)) continue;
    search.set(key, Array.isArray(value) ? value.join(",") : String(value));
  }

  const text = search.toString();

  return text ? `?${text}` : "";
}

export function listVaultFolders(campaignId: string, options?: ApiRequestOptions) {
  return apiGet<{ items: VaultFolder[] }>(`${vaultBase(campaignId)}/folders`, options);
}

export function createVaultFolder(
  campaignId: string,
  body: { name: string; parentId?: string | null; sortOrder?: number },
  options?: ApiRequestOptions
) {
  return apiPost<VaultFolder>(`${vaultBase(campaignId)}/folders`, body, options);
}

export function updateVaultFolder(
  campaignId: string,
  folderId: string,
  body: { name?: string; parentId?: string | null; sortOrder?: number },
  options?: ApiRequestOptions
) {
  return apiPatch<VaultFolder>(`${vaultBase(campaignId)}/folders/${folderId}`, body, options);
}

export type VaultFolderDeleteMode = "empty-only" | "move-to-parent" | "archive";

export function deleteVaultFolder(
  campaignId: string,
  folderId: string,
  mode: VaultFolderDeleteMode,
  options?: ApiRequestOptions
) {
  return apiDelete<{ deletedFolders: number; archivedPages: number; movedPages: number }>(
    `${vaultBase(campaignId)}/folders/${folderId}${toQuery({ mode })}`,
    options
  );
}

export function listVaultPages(
  campaignId: string,
  query: PageListQuery = {},
  options?: ApiRequestOptions
) {
  return apiGet<Paged<VaultPageSummary>>(
    `${vaultBase(campaignId)}/pages${toQuery({ ...query })}`,
    options
  );
}

export function createVaultPage(
  campaignId: string,
  body: CreateVaultPageBody,
  options?: ApiRequestOptions
) {
  return apiPost<VaultPage>(`${vaultBase(campaignId)}/pages`, body, options);
}

export function getVaultPage(campaignId: string, pageId: string, options?: ApiRequestOptions) {
  return apiGet<VaultPage>(`${vaultBase(campaignId)}/pages/${pageId}`, options);
}

export function updateVaultPage(
  campaignId: string,
  pageId: string,
  body: UpdateVaultPageBody,
  options?: ApiRequestOptions
) {
  return apiPatch<VaultPage>(`${vaultBase(campaignId)}/pages/${pageId}`, body, options);
}

export function archiveVaultPage(campaignId: string, pageId: string, options?: ApiRequestOptions) {
  return apiDelete<VaultPage>(`${vaultBase(campaignId)}/pages/${pageId}`, options);
}

export function restoreVaultPage(campaignId: string, pageId: string, options?: ApiRequestOptions) {
  return apiPost<VaultPage>(`${vaultBase(campaignId)}/pages/${pageId}/restore`, {}, options);
}

export function moveVaultPage(
  campaignId: string,
  pageId: string,
  body: { folderId?: string | null; sortOrder?: number; baseRevision?: number },
  options?: ApiRequestOptions
) {
  return apiPost<VaultPage>(`${vaultBase(campaignId)}/pages/${pageId}/move`, body, options);
}

export function renameVaultPage(
  campaignId: string,
  pageId: string,
  body: { title: string; rewriteLinks?: boolean; baseRevision?: number },
  options?: ApiRequestOptions
) {
  return apiPost<{ page: VaultPage; rewrittenPages: number }>(
    `${vaultBase(campaignId)}/pages/${pageId}/rename`,
    body,
    options
  );
}

export function getVaultBacklinks(campaignId: string, pageId: string, options?: ApiRequestOptions) {
  return apiGet<VaultBacklinks>(`${vaultBase(campaignId)}/pages/${pageId}/backlinks`, options);
}

export function getVaultOutgoingLinks(
  campaignId: string,
  pageId: string,
  options?: ApiRequestOptions
) {
  return apiGet<{ pageId: string; items: VaultOutgoingLink[] }>(
    `${vaultBase(campaignId)}/pages/${pageId}/links`,
    options
  );
}

export function listVaultRevisions(
  campaignId: string,
  pageId: string,
  query: { limit?: number; offset?: number } = {},
  options?: ApiRequestOptions
) {
  return apiGet<Paged<VaultRevisionSummary>>(
    `${vaultBase(campaignId)}/pages/${pageId}/revisions${toQuery({ ...query })}`,
    options
  );
}

export function getVaultRevision(
  campaignId: string,
  pageId: string,
  revision: number,
  options?: ApiRequestOptions
) {
  return apiGet<VaultRevisionSummary & { content: string }>(
    `${vaultBase(campaignId)}/pages/${pageId}/revisions/${revision}`,
    options
  );
}

export function restoreVaultRevision(
  campaignId: string,
  pageId: string,
  revision: number,
  body: { baseRevision?: number },
  options?: ApiRequestOptions
) {
  return apiPost<VaultPage>(
    `${vaultBase(campaignId)}/pages/${pageId}/revisions/${revision}/restore`,
    body,
    options
  );
}

export function listVaultBrokenLinks(
  campaignId: string,
  query: { limit?: number; offset?: number } = {},
  options?: ApiRequestOptions
) {
  return apiGet<Paged<VaultBrokenLink>>(
    `${vaultBase(campaignId)}/broken-links${toQuery({ ...query })}`,
    options
  );
}

export function createPageFromBrokenLink(
  campaignId: string,
  body: {
    targetKey: string;
    entityType?: VaultEntityType;
    folderId?: string | null;
    useTemplate?: boolean;
  },
  options?: ApiRequestOptions
) {
  return apiPost<{ page: VaultPage; resolvedLinks: number }>(
    `${vaultBase(campaignId)}/broken-links/create-page`,
    body,
    options
  );
}

export function searchVault(campaignId: string, query: SearchQuery, options?: ApiRequestOptions) {
  return apiGet<{ items: VaultSearchResult[]; limit: number; offset: number; hasMore: boolean }>(
    `${vaultBase(campaignId)}/search${toQuery({ ...query })}`,
    options
  );
}

export function quickSwitchVault(
  campaignId: string,
  query: { q?: string; limit?: number } = {},
  options?: ApiRequestOptions
) {
  return apiGet<{ items: VaultQuickSwitchItem[] }>(
    `${vaultBase(campaignId)}/quick-switch${toQuery({ ...query })}`,
    options
  );
}

export function getVaultGraph(campaignId: string, query: GraphQuery, options?: ApiRequestOptions) {
  return apiGet<VaultGraph>(
    `${vaultBase(campaignId)}/graph${toQuery({
      ...query,
      links: query.links === false ? false : undefined,
      relationships: query.relationships === false ? false : undefined
    })}`,
    options
  );
}

export function listVaultTemplates(campaignId: string, options?: ApiRequestOptions) {
  return apiGet<{ items: VaultTemplate[] }>(`${vaultBase(campaignId)}/templates`, options);
}

export function openVaultDailyNote(
  campaignId: string,
  body: { date?: string; folderId?: string | null },
  options?: ApiRequestOptions
) {
  return apiPost<{ page: VaultPage; created: boolean }>(
    `${vaultBase(campaignId)}/daily-note`,
    body,
    options
  );
}

export function listVaultRelationships(
  campaignId: string,
  pageId: string,
  options?: ApiRequestOptions
) {
  return apiGet<{ items: VaultRelationshipView[] }>(
    `${vaultBase(campaignId)}/relationships${toQuery({ pageId })}`,
    options
  );
}

export function createVaultRelationship(
  campaignId: string,
  body: CreateRelationshipBody,
  options?: ApiRequestOptions
) {
  return apiPost<VaultRelationshipView>(`${vaultBase(campaignId)}/relationships`, body, options);
}

export function updateVaultRelationship(
  campaignId: string,
  relationshipId: string,
  body: UpdateRelationshipBody,
  options?: ApiRequestOptions
) {
  return apiPatch<VaultRelationshipView>(
    `${vaultBase(campaignId)}/relationships/${relationshipId}`,
    body,
    options
  );
}

export function deleteVaultRelationship(
  campaignId: string,
  relationshipId: string,
  options?: ApiRequestOptions
) {
  return apiDelete<{ deleted: true }>(
    `${vaultBase(campaignId)}/relationships/${relationshipId}`,
    options
  );
}
