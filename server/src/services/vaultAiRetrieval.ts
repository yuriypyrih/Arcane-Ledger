import { Types } from "mongoose";
import { VaultLink } from "../models/VaultLink.js";
import { VaultPage, type VaultPageLean } from "../models/VaultPage.js";
import {
  extractCandidateTerms,
  rankContextPages,
  type ContextPage,
  type ContextReason
} from "./vaultAiContext.js";
import type { VaultContext } from "./vaultValidation.js";

const NEIGHBOUR_SEEDS = 5;
const NEIGHBOUR_LINKS_MAX = 40;

const toCandidate = (page: VaultPageLean, reason: ContextReason, score = 0): ContextPage => ({
  id: page._id.toString(),
  title: page.title,
  aliases: page.aliases,
  tags: page.tags,
  entityType: page.entityType,
  canonStatus: page.canonStatus,
  content: page.content,
  reason,
  score
});

/**
 * Finds the live pages most relevant to the note: exact title/alias mentions, text-index matches,
 * shared tags, then pages linked to or from the strongest matches. Every query is scoped to the
 * campaign; at most `maxPages` pages come back.
 */
export async function retrieveContextPages(ctx: VaultContext, text: string, maxPages: number) {
  const terms = extractCandidateTerms(text);
  const live = { campaignId: ctx.campaignId, archivedAt: null };
  const candidates: ContextPage[] = [];

  if (terms.phraseKeys.length > 0) {
    const exact = await VaultPage.find({
      ...live,
      $or: [{ titleKey: { $in: terms.phraseKeys } }, { aliasKeys: { $in: terms.phraseKeys } }]
    })
      .limit(maxPages * 2)
      .lean<VaultPageLean[]>()
      .exec();

    candidates.push(...exact.map((page) => toCandidate(page, "title")));
  }

  if (terms.tokens.length > 0) {
    const matched = await VaultPage.find(
      { ...live, $text: { $search: terms.tokens.join(" ") } },
      { score: { $meta: "textScore" } }
    )
      .sort({ score: { $meta: "textScore" } })
      .limit(maxPages * 2)
      .lean<Array<VaultPageLean & { score: number }>>()
      .exec();

    candidates.push(...matched.map((page) => toCandidate(page, "text", page.score)));
  }

  if (terms.hashtags.length > 0) {
    const tagged = await VaultPage.find({ ...live, tags: { $in: terms.hashtags } })
      .limit(maxPages)
      .lean<VaultPageLean[]>()
      .exec();

    candidates.push(...tagged.map((page) => toCandidate(page, "tag")));
  }

  const seeds = rankContextPages(candidates, NEIGHBOUR_SEEDS).map((page) => page.id);

  if (seeds.length > 0) {
    const seedIds = seeds.map((id) => new Types.ObjectId(id));
    const links = await VaultLink.find({
      campaignId: ctx.campaignId,
      $or: [{ sourcePageId: { $in: seedIds } }, { targetPageId: { $in: seedIds } }]
    })
      .select({ sourcePageId: 1, targetPageId: 1 })
      .limit(NEIGHBOUR_LINKS_MAX)
      .lean<Array<{ sourcePageId: Types.ObjectId; targetPageId: Types.ObjectId | null }>>()
      .exec();
    const neighbourIds = new Set<string>();

    for (const link of links) {
      for (const id of [link.sourcePageId, link.targetPageId]) {
        if (id && !seeds.includes(id.toString())) {
          neighbourIds.add(id.toString());
        }
      }
    }

    if (neighbourIds.size > 0) {
      const neighbours = await VaultPage.find({
        ...live,
        _id: { $in: [...neighbourIds].map((id) => new Types.ObjectId(id)) }
      })
        .lean<VaultPageLean[]>()
        .exec();

      candidates.push(...neighbours.map((page) => toCandidate(page, "neighbour")));
    }
  }

  return rankContextPages(candidates, maxPages);
}
