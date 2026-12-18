import mongoose, { Schema, model, type Model, type Types } from "mongoose";
import { VAULT_CANON_STATUSES, type VaultCanonStatus } from "./VaultPage.js";

export const VAULT_RELATIONSHIP_TYPES = [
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
export type VaultRelationshipType = (typeof VAULT_RELATIONSHIP_TYPES)[number];

/** Types that only appear as the reverse side of a stored relationship. */
export const VAULT_INVERSE_ONLY_TYPES = ["has-member", "led-by", "contains", "owned-by"] as const;
export type VaultInverseRelationshipType =
  | VaultRelationshipType
  | (typeof VAULT_INVERSE_ONLY_TYPES)[number];

export const VAULT_RELATIONSHIP_CREATED_BY = ["user", "ai"] as const;
export type VaultRelationshipCreatedBy = (typeof VAULT_RELATIONSHIP_CREATED_BY)[number];

export const VAULT_RELATIONSHIP_LABEL_MAX_LENGTH = 100;
export const VAULT_RELATIONSHIP_NOTES_MAX_LENGTH = 2000;

/** Stored once, reading "from <type> to"; the view from the other page uses inverseType. */
export type VaultRelationshipRecord = {
  campaignId: Types.ObjectId;
  fromPageId: Types.ObjectId;
  toPageId: Types.ObjectId;
  type: VaultRelationshipType;
  inverseType: VaultInverseRelationshipType;
  label: string;
  inverseLabel: string;
  notes: string;
  canonStatus: VaultCanonStatus;
  createdBy: VaultRelationshipCreatedBy;
  createdAt: Date;
  updatedAt: Date;
};

export type VaultRelationshipLean = VaultRelationshipRecord & { _id: Types.ObjectId };

const vaultRelationshipSchema = new Schema<VaultRelationshipRecord>(
  {
    campaignId: { type: Schema.Types.ObjectId, ref: "Campaign", required: true },
    fromPageId: { type: Schema.Types.ObjectId, ref: "VaultPage", required: true },
    toPageId: { type: Schema.Types.ObjectId, ref: "VaultPage", required: true },
    type: { type: String, enum: VAULT_RELATIONSHIP_TYPES, required: true },
    inverseType: {
      type: String,
      enum: [...VAULT_RELATIONSHIP_TYPES, ...VAULT_INVERSE_ONLY_TYPES],
      required: true
    },
    label: { type: String, default: "", trim: true, maxlength: VAULT_RELATIONSHIP_LABEL_MAX_LENGTH },
    inverseLabel: { type: String, default: "", trim: true, maxlength: VAULT_RELATIONSHIP_LABEL_MAX_LENGTH },
    notes: { type: String, default: "", maxlength: VAULT_RELATIONSHIP_NOTES_MAX_LENGTH },
    canonStatus: { type: String, enum: VAULT_CANON_STATUSES, default: "canon", required: true },
    createdBy: { type: String, enum: VAULT_RELATIONSHIP_CREATED_BY, default: "user", required: true }
  },
  { collection: "vaultRelationships", minimize: false, timestamps: true }
);

vaultRelationshipSchema.index(
  { campaignId: 1, fromPageId: 1, toPageId: 1, type: 1 },
  { unique: true }
);
vaultRelationshipSchema.index({ campaignId: 1, toPageId: 1 });

export const VaultRelationship =
  (mongoose.models.VaultRelationship as Model<VaultRelationshipRecord> | undefined) ??
  model<VaultRelationshipRecord>("VaultRelationship", vaultRelationshipSchema);
