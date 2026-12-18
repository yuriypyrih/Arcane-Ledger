import mongoose, { Schema, model, type Model, type Types } from "mongoose";

export const VAULT_AI_OPERATION_STATUSES = ["applied", "undone", "failed"] as const;
export type VaultAiOperationStatus = (typeof VAULT_AI_OPERATION_STATUSES)[number];

export const VAULT_AI_CHANGE_ACTIONS = [
  "create_page",
  "append_to_page",
  "create_relationship",
  "create_folder"
] as const;
export type VaultAiChangeAction = (typeof VAULT_AI_CHANGE_ACTIONS)[number];

/** One applied write. `before`/`after` hold only what undo needs to verify and reverse it. */
export type VaultAiChange = {
  action: VaultAiChangeAction;
  pageId?: Types.ObjectId;
  relationshipId?: Types.ObjectId;
  folderId?: Types.ObjectId;
  before: Record<string, unknown> | null;
  after: Record<string, unknown>;
  undone: boolean;
};

export type VaultAiCitation = { pageId: Types.ObjectId; title: string };

export type VaultAiOperationRecord = {
  campaignId: Types.ObjectId;
  ownerId: Types.ObjectId;
  prompt: string;
  status: VaultAiOperationStatus;
  summary: string;
  changes: VaultAiChange[];
  citations: VaultAiCitation[];
  error?: { code: string; message: string };
  createdAt: Date;
  updatedAt: Date;
};

export type VaultAiOperationLean = VaultAiOperationRecord & { _id: Types.ObjectId };

const changeSchema = new Schema<VaultAiChange>(
  {
    action: { type: String, enum: VAULT_AI_CHANGE_ACTIONS, required: true },
    pageId: { type: Schema.Types.ObjectId },
    relationshipId: { type: Schema.Types.ObjectId },
    folderId: { type: Schema.Types.ObjectId },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: {} },
    undone: { type: Boolean, default: false }
  },
  { _id: false, minimize: false }
);

const vaultAiOperationSchema = new Schema<VaultAiOperationRecord>(
  {
    campaignId: { type: Schema.Types.ObjectId, ref: "Campaign", required: true },
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    prompt: { type: String, required: true },
    status: { type: String, enum: VAULT_AI_OPERATION_STATUSES, required: true },
    summary: { type: String, default: "" },
    changes: { type: [changeSchema], default: [] },
    citations: {
      type: [
        new Schema<VaultAiCitation>(
          { pageId: { type: Schema.Types.ObjectId, required: true }, title: { type: String, required: true } },
          { _id: false }
        )
      ],
      default: []
    },
    error: { type: new Schema({ code: String, message: String }, { _id: false }), default: undefined }
  },
  { collection: "vaultAiOperations", minimize: false, timestamps: true }
);

vaultAiOperationSchema.index({ campaignId: 1, ownerId: 1, createdAt: -1 });

export const VaultAiOperation =
  (mongoose.models.VaultAiOperation as Model<VaultAiOperationRecord> | undefined) ??
  model<VaultAiOperationRecord>("VaultAiOperation", vaultAiOperationSchema);
