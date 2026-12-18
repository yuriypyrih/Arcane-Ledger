import mongoose, { Schema, model, type Model, type Types } from "mongoose";

export const VAULT_FOLDER_NAME_MAX_LENGTH = 80;

export type VaultFolderRecord = {
  campaignId: Types.ObjectId;
  ownerId: Types.ObjectId;
  parentId: Types.ObjectId | null;
  name: string;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
};

export type VaultFolderLean = VaultFolderRecord & { _id: Types.ObjectId };

const vaultFolderSchema = new Schema<VaultFolderRecord>(
  {
    campaignId: { type: Schema.Types.ObjectId, ref: "Campaign", required: true },
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    parentId: { type: Schema.Types.ObjectId, ref: "VaultFolder", default: null },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: VAULT_FOLDER_NAME_MAX_LENGTH },
    sortOrder: { type: Number, default: 0 }
  },
  { collection: "vaultFolders", minimize: false, timestamps: true }
);

vaultFolderSchema.index({ campaignId: 1, parentId: 1, sortOrder: 1 });

export const VaultFolder =
  (mongoose.models.VaultFolder as Model<VaultFolderRecord> | undefined) ??
  model<VaultFolderRecord>("VaultFolder", vaultFolderSchema);
