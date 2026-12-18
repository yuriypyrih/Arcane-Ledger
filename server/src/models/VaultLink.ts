import mongoose, { Schema, model, type Model, type Types } from "mongoose";

/** A [[wiki link]] found in a page's markdown; derived data, rebuilt on every content save. */
export type VaultLinkRecord = {
  campaignId: Types.ObjectId;
  sourcePageId: Types.ObjectId;
  /** Null while the link is unresolved (a "broken" link). */
  targetPageId: Types.ObjectId | null;
  /** Normalized target text without heading or alias. */
  targetKey: string;
  /** Target text as written, without heading or alias. */
  targetText: string;
  heading: string | null;
  displayText: string | null;
  /** The whole `[[...]]` as written; unique per source page. */
  rawText: string;
};

export type VaultLinkLean = VaultLinkRecord & { _id: Types.ObjectId };

const vaultLinkSchema = new Schema<VaultLinkRecord>(
  {
    campaignId: { type: Schema.Types.ObjectId, ref: "Campaign", required: true },
    sourcePageId: { type: Schema.Types.ObjectId, ref: "VaultPage", required: true },
    targetPageId: { type: Schema.Types.ObjectId, ref: "VaultPage", default: null },
    targetKey: { type: String, required: true, maxlength: 400 },
    targetText: { type: String, required: true, maxlength: 200 },
    heading: { type: String, default: null, maxlength: 200 },
    displayText: { type: String, default: null, maxlength: 200 },
    rawText: { type: String, required: true, maxlength: 700 }
  },
  { collection: "vaultLinks", minimize: false }
);

vaultLinkSchema.index({ campaignId: 1, sourcePageId: 1, rawText: 1 }, { unique: true });
vaultLinkSchema.index({ campaignId: 1, targetPageId: 1 });
vaultLinkSchema.index({ campaignId: 1, targetKey: 1, targetPageId: 1 });

export const VaultLink =
  (mongoose.models.VaultLink as Model<VaultLinkRecord> | undefined) ??
  model<VaultLinkRecord>("VaultLink", vaultLinkSchema);
