import type { FilterQuery, Types } from "mongoose";
import { VaultLink } from "../models/VaultLink.js";
import {
  VAULT_ENTITY_TYPES,
  VaultPage,
  type VaultEntityType,
  type VaultPageLean,
  type VaultPageRecord
} from "../models/VaultPage.js";
import { VaultRelationship, type VaultRelationshipLean } from "../models/VaultRelationship.js";
import {
  invalidInput,
  normalizeTags,
  parseVaultObjectId,
  readEnum,
  readInteger,
  readListQuery,
  readQueryString,
  type VaultContext
} from "./vaultValidation.js";

const GRAPH_NODE_CAP_DEFAULT = 300;
const GRAPH_NODE_CAP_MAX = 1000;
const GRAPH_DEPTH_MAX = 4;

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
  /** True when more pages matched than the node cap allows. */
  truncated: boolean;
  nodeCap: number;
  focusId: string | null;
};

function readNumber(raw: unknown, field: string, fallback: number, min: number, max: number) {
  if (raw === undefined || raw === "") {
    return fallback;
  }

  return readInteger(typeof raw === "string" && /^\d{1,5}$/.test(raw) ? Number(raw) : Number.NaN, field, { min, max });
}

function toNode(page: VaultPageLean): VaultGraphNode {
  return {
    id: page._id.toString(),
    title: page.title,
    entityType: page.entityType,
    tags: page.tags,
    folderId: page.folderId ? page.folderId.toString() : null
  };
}

async function findEdges(
  ctx: VaultContext,
  ids: Types.ObjectId[],
  options: { links: boolean; relationships: boolean; both: boolean }
) {
  // `both` keeps only edges between the given pages; otherwise any edge touching them.
  const touching = (field: "sourcePageId" | "fromPageId", other: "targetPageId" | "toPageId") =>
    options.both
      ? { [field]: { $in: ids }, [other]: { $in: ids } }
      : { $or: [{ [field]: { $in: ids } }, { [other]: { $in: ids } }] };
  const [links, relationships] = await Promise.all([
    options.links
      ? VaultLink.find({
          campaignId: ctx.campaignId,
          targetPageId: { $ne: null },
          ...touching("sourcePageId", "targetPageId")
        })
          .select({ sourcePageId: 1, targetPageId: 1 })
          .limit(20_000)
          .lean<Array<{ sourcePageId: Types.ObjectId; targetPageId: Types.ObjectId }>>()
          .exec()
      : [],
    options.relationships
      ? VaultRelationship.find({ campaignId: ctx.campaignId, ...touching("fromPageId", "toPageId") })
          .limit(20_000)
          .lean<VaultRelationshipLean[]>()
          .exec()
      : []
  ]);

  return { links, relationships };
}

/**
 * Nodes and edges for the graph view. Global mode filters pages by tags/folder/entityType;
 * local mode walks `depth` hops (links and relationships, both directions) around `pageId`.
 * Archived pages never appear. Output is capped at `nodeCap` nodes and flagged `truncated`.
 */
export async function getVaultGraph(ctx: VaultContext, query: Record<string, unknown>): Promise<VaultGraph> {
  const mode = readEnum(readQueryString(query.mode, "mode", 10) ?? "global", "mode", ["global", "local"] as const);
  const nodeCap = readNumber(query.nodeCap, "nodeCap", GRAPH_NODE_CAP_DEFAULT, 1, GRAPH_NODE_CAP_MAX);
  const includeLinks = readQueryString(query.links, "links", 5) !== "false";
  const includeRelationships = readQueryString(query.relationships, "relationships", 5) !== "false";
  const filter: FilterQuery<VaultPageRecord> = { campaignId: ctx.campaignId, archivedAt: null };
  const tags = readListQuery(query.tags, "tags");
  const entityTypes = readListQuery(query.entityType, "entityType");
  const folder = readQueryString(query.folderId, "folderId", 24);

  if (tags.length > 0) {
    filter.tags = { $all: normalizeTags(tags) };
  }

  if (entityTypes.length > 0) {
    filter.entityType = { $in: entityTypes.map((type) => readEnum(type, "entityType", VAULT_ENTITY_TYPES)) };
  }

  if (folder === "root") {
    filter.folderId = null;
  } else if (folder !== undefined) {
    filter.folderId = parseVaultObjectId(folder, "folderId");
  }

  const edgeOptions = { links: includeLinks, relationships: includeRelationships };
  let pages: VaultPageLean[];
  let truncated = false;
  let focusId: string | null = null;

  if (mode === "local") {
    const focus = parseVaultObjectId(readQueryString(query.pageId, "pageId", 24), "pageId");
    const depth = readNumber(query.depth, "depth", 1, 1, GRAPH_DEPTH_MAX);
    const focusPage = await VaultPage.findOne({ _id: focus, campaignId: ctx.campaignId, archivedAt: null })
      .lean<VaultPageLean>()
      .exec();

    if (!focusPage) {
      throw invalidInput("pageId must be a live page of this campaign.", "pageId");
    }

    focusId = focus.toString();

    const visited = new Map<string, VaultPageLean>([[focusId, focusPage]]);
    let frontier: Types.ObjectId[] = [focus];

    for (let hop = 0; hop < depth && frontier.length > 0 && !truncated; hop += 1) {
      const { links, relationships } = await findEdges(ctx, frontier, { ...edgeOptions, both: false });
      const candidateIds = new Set<string>();

      for (const link of links) {
        candidateIds.add(link.sourcePageId.toString());
        candidateIds.add(link.targetPageId.toString());
      }

      for (const relationship of relationships) {
        candidateIds.add(relationship.fromPageId.toString());
        candidateIds.add(relationship.toPageId.toString());
      }

      const fresh = [...candidateIds].filter((id) => !visited.has(id));
      const found = fresh.length
        ? await VaultPage.find({ ...filter, _id: { $in: fresh } })
            .sort({ updatedAt: -1 })
            .limit(nodeCap + 1)
            .lean<VaultPageLean[]>()
            .exec()
        : [];

      frontier = [];

      for (const page of found) {
        if (visited.size >= nodeCap) {
          truncated = true;
          break;
        }

        visited.set(page._id.toString(), page);
        frontier.push(page._id);
      }
    }

    pages = [...visited.values()];
  } else {
    const found = await VaultPage.find(filter)
      .sort({ updatedAt: -1, _id: 1 })
      .limit(nodeCap + 1)
      .lean<VaultPageLean[]>()
      .exec();

    truncated = found.length > nodeCap;
    pages = found.slice(0, nodeCap);
  }

  const ids = pages.map((page) => page._id);
  const { links, relationships } = ids.length
    ? await findEdges(ctx, ids, { ...edgeOptions, both: true })
    : { links: [], relationships: [] };
  const linkCounts = new Map<string, { source: string; target: string; count: number }>();

  for (const link of links) {
    const source = link.sourcePageId.toString();
    const target = link.targetPageId.toString();

    if (source === target) {
      continue;
    }

    const key = `${source}>${target}`;
    const entry = linkCounts.get(key) ?? { source, target, count: 0 };

    entry.count += 1;
    linkCounts.set(key, entry);
  }

  const edges: VaultGraphEdge[] = [
    ...[...linkCounts.entries()].map(([key, entry]) => ({
      id: `link:${key}`,
      kind: "link" as const,
      ...entry
    })),
    ...relationships.map((relationship) => ({
      id: relationship._id.toString(),
      kind: "relationship" as const,
      source: relationship.fromPageId.toString(),
      target: relationship.toPageId.toString(),
      type: relationship.type,
      label: relationship.label
    }))
  ];

  return { nodes: pages.map(toNode), edges, truncated, nodeCap, focusId };
}
