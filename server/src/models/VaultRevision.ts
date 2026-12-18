import mongoose, { Schema, model, type Model, type Types } from "mongoose";
import { VAULT_CONTENT_MAX_LENGTH, VAULT_TITLE_MAX_LENGTH } from "./VaultPage.js";

export const VAULT_REVISION_SOURCES = ["user", "ai", "import", "restore"] as const;
export type VaultRevisionSource = (typeof VAULT_REVISION_SOURCES)[number];

/** Newest revisions kept per page. */
export const VAULT_REVISIONS_KEPT = 50;

export type VaultRevisionRecord = {
  campaignId: Types.ObjectId;
  pageId: Types.ObjectId;
  revision: number;
  title: string;
  content: string;
  source: VaultRevisionSource;
  savedAt: Date;
};

export type VaultRevisionLean = VaultRevisionRecord & { _id: Types.ObjectId };

const vaultRevisionSchema = new Schema<VaultRevisionRecord>(
  {
    campaignId: { type: Schema.Types.ObjectId, ref: "Campaign", required: true },
    pageId: { type: Schema.Types.ObjectId, ref: "VaultPage", required: true },
    revision: { type: Number, required: true, min: 1 },
    title: { type: String, required: true, maxlength: VAULT_TITLE_MAX_LENGTH },
    content: { type: String, default: "", maxlength: VAULT_CONTENT_MAX_LENGTH },
    source: { type: String, enum: VAULT_REVISION_SOURCES, required: true },
    savedAt: { type: Date, default: () => new Date() }
  },
  { collection: "vaultRevisions", minimize: false }
);

vaultRevisionSchema.index({ campaignId: 1, pageId: 1, revision: -1 }, { unique: true });

export const VaultRevision =
  (mongoose.models.VaultRevision as Model<VaultRevisionRecord> | undefined) ??
  model<VaultRevisionRecord>("VaultRevision", vaultRevisionSchema);
