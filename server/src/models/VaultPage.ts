import mongoose, { Schema, model, type Model, type Types } from "mongoose";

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

export const VAULT_CREATED_BY = ["user", "ai", "import"] as const;
export type VaultCreatedBy = (typeof VAULT_CREATED_BY)[number];

export const VAULT_TITLE_MAX_LENGTH = 200;
export const VAULT_CONTENT_MAX_LENGTH = 200_000;

export type VaultPropertyValue = string | number | boolean | string[];

export type VaultPageRecord = {
  campaignId: Types.ObjectId;
  ownerId: Types.ObjectId;
  folderId: Types.ObjectId | null;
  title: string;
  /** Normalized title (see normalizeTitleKey); unique per campaign among non-archived pages. */
  titleKey: string;
  aliases: string[];
  /** Normalized aliases, used to resolve [[links]]. */
  aliasKeys: string[];
  tags: string[];
  entityType: VaultEntityType;
  canonStatus: VaultCanonStatus;
  /** Reserved for future player sharing; every vault page is GM-only today. */
  gmOnly: boolean;
  properties: Record<string, VaultPropertyValue>;
  profile: Record<string, unknown>;
  content: string;
  revision: number;
  sortOrder: number;
  archivedAt: Date | null;
  createdBy: VaultCreatedBy;
  createdAt: Date;
  updatedAt: Date;
};

export type VaultPageLean = VaultPageRecord & { _id: Types.ObjectId };

const vaultPageSchema = new Schema<VaultPageRecord>(
  {
    campaignId: { type: Schema.Types.ObjectId, ref: "Campaign", required: true },
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    folderId: { type: Schema.Types.ObjectId, ref: "VaultFolder", default: null },
    title: { type: String, required: true, trim: true, minlength: 1, maxlength: VAULT_TITLE_MAX_LENGTH },
    titleKey: { type: String, required: true, maxlength: VAULT_TITLE_MAX_LENGTH * 2 },
    aliases: { type: [String], default: [] },
    aliasKeys: { type: [String], default: [] },
    tags: { type: [String], default: [] },
    entityType: { type: String, enum: VAULT_ENTITY_TYPES, default: "note", required: true },
    canonStatus: { type: String, enum: VAULT_CANON_STATUSES, default: "canon", required: true },
    gmOnly: { type: Boolean, default: true },
    properties: { type: Schema.Types.Mixed, default: {} },
    profile: { type: Schema.Types.Mixed, default: {} },
    content: { type: String, default: "", maxlength: VAULT_CONTENT_MAX_LENGTH },
    revision: { type: Number, default: 1, min: 1 },
    sortOrder: { type: Number, default: 0 },
    archivedAt: { type: Date, default: null },
    createdBy: { type: String, enum: VAULT_CREATED_BY, default: "user", required: true }
  },
  { collection: "vaultPages", minimize: false, timestamps: true }
);

vaultPageSchema.index({ campaignId: 1, folderId: 1, sortOrder: 1 });
vaultPageSchema.index({ campaignId: 1, entityType: 1 });
vaultPageSchema.index({ campaignId: 1, tags: 1 });
vaultPageSchema.index({ campaignId: 1, aliasKeys: 1 });
vaultPageSchema.index({ campaignId: 1, updatedAt: -1 });
// One live page per normalized title; archived pages free their title.
vaultPageSchema.index(
  { campaignId: 1, titleKey: 1 },
  { unique: true, partialFilterExpression: { archivedAt: { $type: "null" } }, name: "campaign_titleKey_active" }
);
vaultPageSchema.index(
  { campaignId: 1, title: "text", aliases: "text", tags: "text", content: "text" },
  {
    name: "vault_page_text",
    default_language: "none",
    weights: { title: 10, aliases: 8, tags: 4, content: 1 }
  }
);

export const VaultPage =
  (mongoose.models.VaultPage as Model<VaultPageRecord> | undefined) ??
  model<VaultPageRecord>("VaultPage", vaultPageSchema);
