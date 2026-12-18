import type { Types } from "mongoose";
import { VaultPage, type VaultCanonStatus, type VaultEntityType } from "../models/VaultPage.js";
import type {
  VaultInverseRelationshipType,
  VaultRelationshipCreatedBy,
  VaultRelationshipLean,
  VaultRelationshipType
} from "../models/VaultRelationship.js";
import type { VaultContext } from "./vaultValidation.js";

/** How a stored "from <type> to" relationship reads from the other page. */
export const VAULT_INVERSE_TYPES: Record<VaultRelationshipType, VaultInverseRelationshipType> = {
  ally: "ally",
  enemy: "enemy",
  family: "family",
  employer: "employee",
  employee: "employer",
  servant: "master",
  master: "servant",
  rival: "rival",
  member: "has-member",
  leader: "led-by",
  "located-in": "contains",
  owns: "owned-by",
  knows: "knows",
  custom: "custom"
};

export type VaultRelationshipView = {
  id: string;
  /** The page this view is for. */
  pageId: string;
  /** outbound: the page is the stored `from` side; inbound: it is the `to` side. */
  direction: "outbound" | "inbound";
  otherPage: { id: string; title: string; entityType: VaultEntityType; archived: boolean };
  /** Type as read from `pageId` (the stored inverse when inbound). */
  type: VaultInverseRelationshipType;
  label: string;
  fromPageId: string;
  toPageId: string;
  /** Type as stored, always from `fromPageId` to `toPageId`. */
  storedType: VaultRelationshipType;
  storedInverseType: VaultInverseRelationshipType;
  storedLabel: string;
  storedInverseLabel: string;
  notes: string;
  canonStatus: VaultCanonStatus;
  createdBy: VaultRelationshipCreatedBy;
  createdAt: string;
  updatedAt: string;
};

/** Builds per-page views, dropping relationships whose other page is archived or gone. */
export async function toRelationshipViewFor(
  ctx: VaultContext,
  viewerPageId: Types.ObjectId,
  relationships: VaultRelationshipLean[],
  options: { includeArchived?: boolean } = {}
): Promise<VaultRelationshipView[]> {
  const viewerId = viewerPageId.toString();
  const otherIds = [
    ...new Set(
      relationships.map((relationship) =>
        relationship.fromPageId.toString() === viewerId
          ? relationship.toPageId.toString()
          : relationship.fromPageId.toString()
      )
    )
  ];
  const others = await VaultPage.find({ _id: { $in: otherIds }, campaignId: ctx.campaignId })
    .select({ title: 1, entityType: 1, archivedAt: 1 })
    .lean<
      Array<{ _id: Types.ObjectId; title: string; entityType: VaultEntityType; archivedAt: Date | null }>
    >()
    .exec();
  const otherById = new Map(others.map((other) => [other._id.toString(), other]));

  return relationships.flatMap((relationship) => {
    const outbound = relationship.fromPageId.toString() === viewerId;
    const other = otherById.get(
      (outbound ? relationship.toPageId : relationship.fromPageId).toString()
    );

    if (!other || (other.archivedAt && !options.includeArchived)) {
      return [];
    }

    return [
      {
        id: relationship._id.toString(),
        pageId: viewerId,
        direction: outbound ? ("outbound" as const) : ("inbound" as const),
        otherPage: {
          id: other._id.toString(),
          title: other.title,
          entityType: other.entityType,
          archived: other.archivedAt !== null
        },
        type: outbound ? relationship.type : relationship.inverseType,
        label: outbound ? relationship.label : relationship.inverseLabel || relationship.label,
        fromPageId: relationship.fromPageId.toString(),
        toPageId: relationship.toPageId.toString(),
        storedType: relationship.type,
        storedInverseType: relationship.inverseType,
        storedLabel: relationship.label,
        storedInverseLabel: relationship.inverseLabel,
        notes: relationship.notes,
        canonStatus: relationship.canonStatus,
        createdBy: relationship.createdBy,
        createdAt: relationship.createdAt.toISOString(),
        updatedAt: relationship.updatedAt.toISOString()
      }
    ];
  });
}
