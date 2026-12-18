import type { Types } from "mongoose";
import { AppError } from "../errors/AppError.js";
import { VAULT_CANON_STATUSES, VaultPage } from "../models/VaultPage.js";
import {
  VAULT_RELATIONSHIP_LABEL_MAX_LENGTH,
  VAULT_RELATIONSHIP_NOTES_MAX_LENGTH,
  VAULT_RELATIONSHIP_TYPES,
  VaultRelationship,
  type VaultRelationshipCreatedBy,
  type VaultRelationshipLean,
  type VaultRelationshipType
} from "../models/VaultRelationship.js";
import { isDuplicateKeyError } from "./vaultPageService.js";
import { VAULT_INVERSE_TYPES, toRelationshipViewFor } from "./vaultRelationshipViews.js";
import {
  invalidInput,
  parseVaultObjectId,
  readBodyObject,
  readEnum,
  readQueryString,
  readString,
  type VaultContext
} from "./vaultValidation.js";

export const VAULT_MAX_RELATIONSHIPS = 10_000;
const RELATIONSHIPS_PER_PAGE_MAX = 500;

function notFound() {
  return new AppError("Relationship was not found.", 404, "VAULT_RELATIONSHIP_NOT_FOUND");
}

function exists() {
  return new AppError(
    "These pages already have that relationship.",
    409,
    "VAULT_RELATIONSHIP_EXISTS"
  );
}

async function assertLivePage(ctx: VaultContext, pageId: Types.ObjectId, field: string) {
  if (!(await VaultPage.exists({ _id: pageId, campaignId: ctx.campaignId, archivedAt: null }).exec())) {
    throw new AppError("Page was not found.", 404, "VAULT_PAGE_NOT_FOUND", { field });
  }
}

/** The same relationship may not be stored twice, nor once from each side. */
async function assertNotDuplicate(
  ctx: VaultContext,
  options: {
    fromPageId: Types.ObjectId;
    toPageId: Types.ObjectId;
    type: VaultRelationshipType;
    ignoreId?: Types.ObjectId;
  }
) {
  const duplicate = await VaultRelationship.exists({
    campaignId: ctx.campaignId,
    ...(options.ignoreId ? { _id: { $ne: options.ignoreId } } : {}),
    $or: [
      { fromPageId: options.fromPageId, toPageId: options.toPageId, type: options.type },
      {
        fromPageId: options.toPageId,
        toPageId: options.fromPageId,
        type: VAULT_INVERSE_TYPES[options.type]
      }
    ]
  }).exec();

  if (duplicate) {
    throw exists();
  }
}

function readText(value: unknown, field: string, max: number) {
  return value === undefined ? undefined : readString(value, field, { max, trim: field !== "notes" });
}

export async function createRelationship(
  ctx: VaultContext,
  body: unknown,
  options: { createdBy?: VaultRelationshipCreatedBy } = {}
) {
  const input = readBodyObject(body);
  const fromPageId = parseVaultObjectId(input.fromPageId, "fromPageId");
  const toPageId = parseVaultObjectId(input.toPageId, "toPageId");
  const type = readEnum(input.type, "type", VAULT_RELATIONSHIP_TYPES);
  const label = readText(input.label, "label", VAULT_RELATIONSHIP_LABEL_MAX_LENGTH) ?? "";

  if (fromPageId.equals(toPageId)) {
    throw new AppError("A page cannot be related to itself.", 400, "VAULT_RELATIONSHIP_SELF");
  }

  if (type === "custom" && label.length === 0) {
    throw invalidInput("A custom relationship needs a label.", "label");
  }

  await assertLivePage(ctx, fromPageId, "fromPageId");
  await assertLivePage(ctx, toPageId, "toPageId");

  if ((await VaultRelationship.countDocuments({ campaignId: ctx.campaignId }).exec()) >= VAULT_MAX_RELATIONSHIPS) {
    throw new AppError("The relationship limit has been reached.", 409, "VAULT_RELATIONSHIP_LIMIT_REACHED", {
      limit: VAULT_MAX_RELATIONSHIPS
    });
  }

  await assertNotDuplicate(ctx, { fromPageId, toPageId, type });

  try {
    const created = await VaultRelationship.create({
      campaignId: ctx.campaignId,
      fromPageId,
      toPageId,
      type,
      inverseType: VAULT_INVERSE_TYPES[type],
      label,
      inverseLabel: readText(input.inverseLabel, "inverseLabel", VAULT_RELATIONSHIP_LABEL_MAX_LENGTH) ?? "",
      notes: readText(input.notes, "notes", VAULT_RELATIONSHIP_NOTES_MAX_LENGTH) ?? "",
      canonStatus:
        input.canonStatus === undefined ? "canon" : readEnum(input.canonStatus, "canonStatus", VAULT_CANON_STATUSES),
      createdBy: options.createdBy ?? "user"
    });

    return (await viewFor(ctx, created.toObject() as VaultRelationshipLean, fromPageId))[0];
  } catch (error) {
    throw isDuplicateKeyError(error) ? exists() : error;
  }
}

async function viewFor(
  ctx: VaultContext,
  relationship: VaultRelationshipLean,
  viewerPageId: Types.ObjectId
) {
  return toRelationshipViewFor(ctx, viewerPageId, [relationship], { includeArchived: true });
}

async function findRelationship(ctx: VaultContext, relationshipId: Types.ObjectId) {
  const relationship = await VaultRelationship.findOne({ _id: relationshipId, campaignId: ctx.campaignId })
    .lean<VaultRelationshipLean>()
    .exec();

  if (!relationship) {
    throw notFound();
  }

  return relationship;
}

/** Both directions for one page, each read from that page's side. */
export async function listPageRelationships(ctx: VaultContext, query: Record<string, unknown>) {
  const pageId = parseVaultObjectId(readQueryString(query.pageId, "pageId", 24), "pageId");
  const relationships = await VaultRelationship.find({
    campaignId: ctx.campaignId,
    $or: [{ fromPageId: pageId }, { toPageId: pageId }]
  })
    .sort({ createdAt: 1, _id: 1 })
    .limit(RELATIONSHIPS_PER_PAGE_MAX)
    .lean<VaultRelationshipLean[]>()
    .exec();

  return { items: await toRelationshipViewFor(ctx, pageId, relationships) };
}

export async function getRelationship(
  ctx: VaultContext,
  relationshipId: Types.ObjectId,
  query: Record<string, unknown>
) {
  const relationship = await findRelationship(ctx, relationshipId);
  const requested = readQueryString(query.pageId, "pageId", 24);
  const viewer = requested ? parseVaultObjectId(requested, "pageId") : relationship.fromPageId;

  if (!viewer.equals(relationship.fromPageId) && !viewer.equals(relationship.toPageId)) {
    throw invalidInput("pageId must be one of the related pages.", "pageId");
  }

  return (await viewFor(ctx, relationship, viewer))[0];
}

export async function updateRelationship(
  ctx: VaultContext,
  relationshipId: Types.ObjectId,
  body: unknown
) {
  const input = readBodyObject(body);
  const existing = await findRelationship(ctx, relationshipId);
  const set: Record<string, unknown> = {};
  const type =
    input.type === undefined ? existing.type : readEnum(input.type, "type", VAULT_RELATIONSHIP_TYPES);

  if (input.type !== undefined) {
    set.type = type;
    set.inverseType = VAULT_INVERSE_TYPES[type];
  }

  for (const [field, max] of [
    ["label", VAULT_RELATIONSHIP_LABEL_MAX_LENGTH],
    ["inverseLabel", VAULT_RELATIONSHIP_LABEL_MAX_LENGTH],
    ["notes", VAULT_RELATIONSHIP_NOTES_MAX_LENGTH]
  ] as const) {
    const value = readText(input[field], field, max);

    if (value !== undefined) {
      set[field] = value;
    }
  }

  if (input.canonStatus !== undefined) {
    set.canonStatus = readEnum(input.canonStatus, "canonStatus", VAULT_CANON_STATUSES);
  }

  const label = (set.label as string | undefined) ?? existing.label;

  if (type === "custom" && label.length === 0) {
    throw invalidInput("A custom relationship needs a label.", "label");
  }

  if (input.type !== undefined) {
    await assertNotDuplicate(ctx, {
      fromPageId: existing.fromPageId,
      toPageId: existing.toPageId,
      type,
      ignoreId: existing._id
    });
  }

  try {
    const updated = await VaultRelationship.findOneAndUpdate(
      { _id: relationshipId, campaignId: ctx.campaignId },
      { $set: set },
      { new: true, runValidators: true }
    )
      .lean<VaultRelationshipLean>()
      .exec();

    if (!updated) {
      throw notFound();
    }

    return (await viewFor(ctx, updated, updated.fromPageId))[0];
  } catch (error) {
    throw isDuplicateKeyError(error) ? exists() : error;
  }
}

export async function deleteRelationship(ctx: VaultContext, relationshipId: Types.ObjectId) {
  const result = await VaultRelationship.deleteOne({ _id: relationshipId, campaignId: ctx.campaignId }).exec();

  if (result.deletedCount === 0) {
    throw notFound();
  }

  return { deleted: true };
}
