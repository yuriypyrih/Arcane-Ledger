import type { Types } from "mongoose";
import { AppError } from "../errors/AppError.js";
import type { VaultPageLean } from "../models/VaultPage.js";
import {
  VAULT_REVISIONS_KEPT,
  VaultRevision,
  type VaultRevisionLean,
  type VaultRevisionSource
} from "../models/VaultRevision.js";
import { toRevisionSummary } from "./vaultSerializers.js";
import { readPagination, type VaultContext } from "./vaultValidation.js";

/** Stores the page as saved at its current revision and trims history to the newest 50. */
export async function snapshotPageRevision(
  ctx: VaultContext,
  page: VaultPageLean,
  source: VaultRevisionSource
) {
  await VaultRevision.updateOne(
    { campaignId: ctx.campaignId, pageId: page._id, revision: page.revision },
    {
      $set: { title: page.title, content: page.content, source, savedAt: new Date() }
    },
    { upsert: true }
  ).exec();
  await VaultRevision.deleteMany({
    campaignId: ctx.campaignId,
    pageId: page._id,
    revision: { $lte: page.revision - VAULT_REVISIONS_KEPT }
  }).exec();
}

export async function listPageRevisions(
  ctx: VaultContext,
  pageId: Types.ObjectId,
  query: Record<string, unknown>
) {
  const { limit, offset } = readPagination(query, {
    defaultLimit: VAULT_REVISIONS_KEPT,
    maxLimit: VAULT_REVISIONS_KEPT
  });
  const filter = { campaignId: ctx.campaignId, pageId };
  const [revisions, total] = await Promise.all([
    VaultRevision.find(filter)
      .sort({ revision: -1 })
      .skip(offset)
      .limit(limit)
      .lean<VaultRevisionLean[]>()
      .exec(),
    VaultRevision.countDocuments(filter).exec()
  ]);

  return { items: revisions.map(toRevisionSummary), total, limit, offset };
}

export async function getPageRevision(
  ctx: VaultContext,
  pageId: Types.ObjectId,
  revision: number
) {
  const found = await VaultRevision.findOne({ campaignId: ctx.campaignId, pageId, revision })
    .lean<VaultRevisionLean>()
    .exec();

  if (!found) {
    throw new AppError("Revision was not found.", 404, "VAULT_REVISION_NOT_FOUND");
  }

  return found;
}
