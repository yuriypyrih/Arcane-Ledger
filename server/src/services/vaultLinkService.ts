import type { Types } from "mongoose";
import { VaultLink, type VaultLinkLean } from "../models/VaultLink.js";
import { VaultPage, type VaultPageLean } from "../models/VaultPage.js";
import { VaultRelationship } from "../models/VaultRelationship.js";
import { extractWikiLinks, normalizeTitleKey, snippetAround } from "../utils/vaultMarkdown.js";
import { toRelationshipViewFor, type VaultRelationshipView } from "./vaultRelationshipViews.js";
import { toPageSummary, type VaultPageSummary } from "./vaultSerializers.js";
import { invalidInput, readPagination, type VaultContext } from "./vaultValidation.js";

const BACKLINKS_MAX = 200;
const BROKEN_LINK_SOURCES_SHOWN = 10;
const BROKEN_LINKS_MAX_LIMIT = 200;

/**
 * Maps normalized link targets to live pages. A title match wins over an alias match; among
 * equals the oldest page wins so resolution is stable.
 */
export async function resolveLinkTargets(
  ctx: VaultContext,
  keys: string[]
): Promise<Map<string, Types.ObjectId>> {
  const resolved = new Map<string, Types.ObjectId>();

  if (keys.length === 0) {
    return resolved;
  }

  const pages = await VaultPage.find({
    campaignId: ctx.campaignId,
    archivedAt: null,
    $or: [{ titleKey: { $in: keys } }, { aliasKeys: { $in: keys } }]
  })
    .select({ titleKey: 1, aliasKeys: 1 })
    .sort({ createdAt: 1, _id: 1 })
    .lean<Pick<VaultPageLean, "_id" | "titleKey" | "aliasKeys">[]>()
    .exec();

  for (const page of pages) {
    if (keys.includes(page.titleKey) && !resolved.has(page.titleKey)) {
      resolved.set(page.titleKey, page._id);
    }
  }

  for (const page of pages) {
    for (const aliasKey of page.aliasKeys) {
      if (keys.includes(aliasKey) && !resolved.has(aliasKey)) {
        resolved.set(aliasKey, page._id);
      }
    }
  }

  return resolved;
}

/** Rebuilds the page's outgoing link rows from its markdown. Safe to repeat or run concurrently. */
export async function indexPageLinks(ctx: VaultContext, pageId: Types.ObjectId, content: string) {
  const links = new Map(extractWikiLinks(content).map((link) => [link.rawText, link]));
  const resolved = await resolveLinkTargets(ctx, [
    ...new Set([...links.values()].map((link) => link.targetKey))
  ]);

  await VaultLink.deleteMany({
    campaignId: ctx.campaignId,
    sourcePageId: pageId,
    rawText: { $nin: [...links.keys()] }
  }).exec();

  if (links.size === 0) {
    return;
  }

  await VaultLink.bulkWrite(
    [...links.values()].map((link) => ({
      updateOne: {
        filter: { campaignId: ctx.campaignId, sourcePageId: pageId, rawText: link.rawText },
        update: {
          $set: {
            targetPageId: resolved.get(link.targetKey) ?? null,
            targetKey: link.targetKey,
            targetText: link.targetText,
            heading: link.heading,
            displayText: link.alias
          }
        },
        upsert: true
      }
    })),
    { ordered: false }
  );
}

/**
 * Re-points links after a page was created, renamed, re-aliased, archived or restored. Links are
 * derived from text, so a link whose text no longer names the page becomes unresolved (or
 * resolves to whichever page it now names); links that name the page start resolving to it.
 */
export async function reconcileLinksForPage(ctx: VaultContext, page: VaultPageLean) {
  const claimedKeys = page.archivedAt ? [] : [page.titleKey, ...page.aliasKeys];

  const staleKeys = await VaultLink.distinct("targetKey", {
    campaignId: ctx.campaignId,
    targetPageId: page._id,
    targetKey: { $nin: claimedKeys }
  }).exec();

  if (staleKeys.length > 0) {
    const resolved = await resolveLinkTargets(ctx, staleKeys);

    await Promise.all(
      staleKeys.map((key) =>
        VaultLink.updateMany(
          { campaignId: ctx.campaignId, targetPageId: page._id, targetKey: key },
          { $set: { targetPageId: resolved.get(key) ?? null } }
        ).exec()
      )
    );
  }

  if (claimedKeys.length === 0) {
    return;
  }

  // The title outranks an alias that other links were resolved through.
  await VaultLink.updateMany(
    { campaignId: ctx.campaignId, targetKey: page.titleKey, targetPageId: { $ne: page._id } },
    { $set: { targetPageId: page._id } }
  ).exec();
  await VaultLink.updateMany(
    { campaignId: ctx.campaignId, targetKey: { $in: page.aliasKeys }, targetPageId: null },
    { $set: { targetPageId: page._id } }
  ).exec();
}

export async function listOutgoingLinks(ctx: VaultContext, pageId: Types.ObjectId) {
  const links = await VaultLink.find({ campaignId: ctx.campaignId, sourcePageId: pageId })
    .sort({ _id: 1 })
    .lean<VaultLinkLean[]>()
    .exec();
  const targetIds = [...new Set(links.flatMap((link) => (link.targetPageId ? [link.targetPageId.toString()] : [])))];
  const targets = await VaultPage.find({
    _id: { $in: targetIds },
    campaignId: ctx.campaignId,
    archivedAt: null
  })
    .lean<VaultPageLean[]>()
    .exec();
  const targetById = new Map(targets.map((target) => [target._id.toString(), toPageSummary(target)]));

  return links.map((link) => {
    const target = link.targetPageId ? (targetById.get(link.targetPageId.toString()) ?? null) : null;

    return {
      rawText: link.rawText,
      targetText: link.targetText,
      targetKey: link.targetKey,
      heading: link.heading,
      displayText: link.displayText,
      resolved: target !== null,
      target
    };
  });
}

export type VaultBacklink = {
  source: VaultPageSummary;
  rawText: string;
  heading: string | null;
  context: string;
};

export type VaultBacklinks = {
  pageId: string;
  links: VaultBacklink[];
  relationships: VaultRelationshipView[];
};

/** Pages that link to this page (with the surrounding text) and relationships pointing at it. */
export async function getBacklinks(ctx: VaultContext, pageId: Types.ObjectId): Promise<VaultBacklinks> {
  const links = await VaultLink.find({
    campaignId: ctx.campaignId,
    targetPageId: pageId,
    sourcePageId: { $ne: pageId }
  })
    .limit(BACKLINKS_MAX)
    .lean<VaultLinkLean[]>()
    .exec();
  const sources = await VaultPage.find({
    _id: { $in: [...new Set(links.map((link) => link.sourcePageId.toString()))] },
    campaignId: ctx.campaignId,
    archivedAt: null
  })
    .lean<VaultPageLean[]>()
    .exec();
  const sourceById = new Map(sources.map((source) => [source._id.toString(), source]));

  const backlinks = links.flatMap((link) => {
    const source = sourceById.get(link.sourcePageId.toString());

    if (!source) {
      return [];
    }

    const index = source.content.indexOf(link.rawText);

    return [
      {
        source: toPageSummary(source),
        rawText: link.rawText,
        heading: link.heading,
        context: snippetAround(source.content, index < 0 ? 0 : index)
      }
    ];
  });

  const inbound = await VaultRelationship.find({ campaignId: ctx.campaignId, toPageId: pageId })
    .limit(BACKLINKS_MAX)
    .lean()
    .exec();
  const relationships = await toRelationshipViewFor(ctx, pageId, inbound);

  return {
    pageId: pageId.toString(),
    links: backlinks.sort((a, b) => a.source.title.localeCompare(b.source.title)),
    relationships
  };
}

export type VaultBrokenLink = {
  targetKey: string;
  targetText: string;
  count: number;
  sources: Array<{ id: string; title: string }>;
};

/** Unresolved link targets across live pages, grouped by target. */
export async function listBrokenLinks(ctx: VaultContext, query: Record<string, unknown>) {
  const { limit, offset } = readPagination(query, { defaultLimit: 50, maxLimit: BROKEN_LINKS_MAX_LIMIT });
  const pipeline = [
    { $match: { campaignId: ctx.campaignId, targetPageId: null } },
    {
      $lookup: {
        from: VaultPage.collection.name,
        localField: "sourcePageId",
        foreignField: "_id",
        as: "source"
      }
    },
    { $unwind: "$source" },
    { $match: { "source.archivedAt": null, "source.campaignId": ctx.campaignId } },
    { $sort: { "source.title": 1 as const } },
    {
      $group: {
        _id: "$targetKey",
        targetText: { $first: "$targetText" },
        count: { $sum: 1 },
        sources: { $addToSet: { id: "$source._id", title: "$source.title" } }
      }
    }
  ];
  const [result] = await VaultLink.aggregate<{
    items: Array<{
      _id: string;
      targetText: string;
      count: number;
      sources: Array<{ id: Types.ObjectId; title: string }>;
    }>;
    total: Array<{ count: number }>;
  }>([
    ...pipeline,
    {
      $facet: {
        items: [{ $sort: { count: -1, _id: 1 } }, { $skip: offset }, { $limit: limit }],
        total: [{ $count: "count" }]
      }
    }
  ]).exec();

  return {
    items: (result?.items ?? []).map(
      (item): VaultBrokenLink => ({
        targetKey: item._id,
        targetText: item.targetText,
        count: item.count,
        sources: item.sources
          .slice(0, BROKEN_LINK_SOURCES_SHOWN)
          .map((source) => ({ id: source.id.toString(), title: source.title }))
      })
    ),
    total: result?.total[0]?.count ?? 0,
    limit,
    offset
  };
}

/** Resolves link text such as `Name`, `Name#Heading` or `Name|alias` the way a [[link]] would. */
export async function resolveLinkText(ctx: VaultContext, raw: string) {
  const text = raw.replace(/^\[\[|\]\]$/g, "");
  const [targetPart = "", ...aliasParts] = text.split("|");
  const [target = "", ...headingParts] = targetPart.split("#");
  const targetKey = normalizeTitleKey(target);

  if (targetKey.length === 0) {
    throw invalidInput("target must name a page.", "target");
  }

  const resolved = (await resolveLinkTargets(ctx, [targetKey])).get(targetKey);
  const page = resolved
    ? await VaultPage.findOne({ _id: resolved, campaignId: ctx.campaignId, archivedAt: null })
        .lean<VaultPageLean>()
        .exec()
    : null;

  return {
    targetKey,
    targetText: target.trim(),
    heading: headingParts.length > 0 ? headingParts.join("#").trim() : null,
    displayText: aliasParts.length > 0 ? aliasParts.join("|").trim() : null,
    resolved: page !== null,
    page: page ? toPageSummary(page) : null
  };
}
