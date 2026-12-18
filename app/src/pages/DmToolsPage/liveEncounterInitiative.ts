import type {
  CampaignLiveEncounterTrackerCreatureRecord,
  CampaignLiveEncounterTrackerParticipantRecord,
  CampaignLiveEncounterTrackerRecord
} from "../../api/campaigns";
import { rollD20 } from "../../utils/dice";
import { getMonsterInitiativeBonus } from "../../utils/monsters/normalizeMonsterRecord";

export const INITIATIVE_MIN = -100;
export const INITIATIVE_MAX = 100;

/** Highest value first; ties keep their current relative order; unrolled participants stay last. */
export function sortInitiativeOrder<T extends CampaignLiveEncounterTrackerParticipantRecord>(
  order: T[]
): T[] {
  return order
    .map((participant, index) => ({ index, participant }))
    .sort((left, right) => {
      const leftValue = left.participant.initiative ?? null;
      const rightValue = right.participant.initiative ?? null;

      if (leftValue === rightValue) {
        return left.index - right.index;
      }

      if (leftValue === null) {
        return 1;
      }

      if (rightValue === null) {
        return -1;
      }

      return rightValue - leftValue;
    })
    .map(({ participant }) => participant);
}

export function clampInitiative(value: number) {
  return Math.min(INITIATIVE_MAX, Math.max(INITIATIVE_MIN, Math.trunc(value)));
}

function withInitiative<T extends CampaignLiveEncounterTrackerParticipantRecord>(
  participant: T,
  initiative: number | null
): T {
  return { ...participant, initiative };
}

/** Sets one participant's initiative wherever it lives, and re-sorts the order if it is in it. */
export function setParticipantInitiative(
  tracker: CampaignLiveEncounterTrackerRecord,
  participantId: string,
  initiative: number | null
): CampaignLiveEncounterTrackerRecord {
  const update = <T extends CampaignLiveEncounterTrackerParticipantRecord>(list: T[]) =>
    list.map((participant) =>
      participant.participantId === participantId
        ? withInitiative(participant, initiative)
        : participant
    );
  const isInOrder = tracker.initiativeOrder.some((entry) => entry.participantId === participantId);
  const initiativeOrder = update(tracker.initiativeOrder);

  return {
    ...tracker,
    partyMembers: update(tracker.partyMembers),
    creatures: update(tracker.creatures),
    initiativeOrder: isInOrder ? sortInitiativeOrder(initiativeOrder) : initiativeOrder
  };
}

export function rollCreatureInitiative(creature: CampaignLiveEncounterTrackerCreatureRecord) {
  const bonus = creature.creature.inheritedCreatureEntry
    ? (getMonsterInitiativeBonus(creature.creature.inheritedCreatureEntry as never) ?? 0)
    : 0;

  return clampInitiative(rollD20("normal").total + bonus);
}

/**
 * Rolls d20 + initiative bonus for the creatures already in the initiative order that have no value
 * yet (or all of them), then sorts the order. Creatures still waiting in the creature list stay
 * there, and party members are never rolled for: players submit their own.
 */
export function rollCreatureInitiatives(
  tracker: CampaignLiveEncounterTrackerRecord,
  options: { rerollAll?: boolean } = {}
): CampaignLiveEncounterTrackerRecord {
  const rolledValueById = new Map<string, number>();

  tracker.initiativeOrder.forEach((participant) => {
    if (
      participant.kind === "creature" &&
      (options.rerollAll || participant.initiative === null || participant.initiative === undefined)
    ) {
      rolledValueById.set(participant.participantId, rollCreatureInitiative(participant));
    }
  });

  if (rolledValueById.size === 0) {
    return tracker;
  }

  const initiativeOrder = sortInitiativeOrder(
    tracker.initiativeOrder.map((participant) =>
      rolledValueById.has(participant.participantId)
        ? withInitiative(participant, rolledValueById.get(participant.participantId) ?? null)
        : participant
    )
  );

  return {
    ...tracker,
    activeParticipantId: tracker.activeParticipantId ?? initiativeOrder[0]?.participantId ?? null,
    initiativeOrder
  };
}

/** Brings every creature waiting in the creature list into the initiative order, unrolled, at the end. */
export function addAllCreaturesToInitiative(
  tracker: CampaignLiveEncounterTrackerRecord
): CampaignLiveEncounterTrackerRecord {
  if (tracker.creatures.length === 0) {
    return tracker;
  }

  return {
    ...tracker,
    creatures: [],
    initiativeOrder: [...tracker.initiativeOrder, ...tracker.creatures]
  };
}

/** Clears group ids that no longer mean anything: a pack needs at least two neighbouring creatures. */
export function normalizeInitiativeGroups<T extends CampaignLiveEncounterTrackerParticipantRecord>(
  order: T[]
): T[] {
  return order.map((participant, index) => {
    const groupId = participant.groupId ?? null;

    if (!groupId) {
      return participant;
    }

    const hasNeighbour =
      order[index - 1]?.groupId === groupId || order[index + 1]?.groupId === groupId;

    return hasNeighbour && participant.kind === "creature"
      ? participant
      : { ...participant, groupId: null };
  });
}

export type InitiativeSlotInfo = {
  groupPosition: "single" | "first" | "middle" | "last";
  isActive: boolean;
  slotNumber: number;
};

/** Per participant: its turn slot number (a pack shares one), its place in the pack, and whether its slot is up. */
export function getInitiativeSlotInfo(
  order: CampaignLiveEncounterTrackerParticipantRecord[],
  activeParticipantId: string | null
): Map<string, InitiativeSlotInfo> {
  const activeGroupId = order.find(
    (participant) => participant.participantId === activeParticipantId
  )?.groupId;
  const info = new Map<string, InitiativeSlotInfo>();
  let slotNumber = 0;

  order.forEach((participant, index) => {
    const groupId = participant.groupId ?? null;
    const startsSlot = !groupId || order[index - 1]?.groupId !== groupId;
    const endsSlot = !groupId || order[index + 1]?.groupId !== groupId;

    if (startsSlot) {
      slotNumber += 1;
    }

    info.set(participant.participantId, {
      groupPosition: !groupId ? "single" : startsSlot ? "first" : endsSlot ? "last" : "middle",
      isActive:
        participant.participantId === activeParticipantId ||
        (Boolean(activeGroupId) && groupId === activeGroupId),
      slotNumber
    });
  });

  return info;
}

function createGroupId() {
  return `pack-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** Creatures count as the same kind when they come from the same monster entry (or share a name). */
export function getCreatureTypeKey(participant: CampaignLiveEncounterTrackerParticipantRecord) {
  return participant.kind === "creature"
    ? (participant.creature.inheritedCreatureEntry?.key ?? participant.creature.name)
    : null;
}

/**
 * Puts the chosen creatures into one pack: they sit together where the first of them was, share its
 * turn and initiative value, and take along the rest of any pack they already belonged to.
 */
export function groupParticipants(
  tracker: CampaignLiveEncounterTrackerRecord,
  participantIds: string[]
): CampaignLiveEncounterTrackerRecord {
  const order = tracker.initiativeOrder;
  const picked = order.filter(
    (participant) =>
      participant.kind === "creature" && participantIds.includes(participant.participantId)
  );

  if (picked.length < 2) {
    return tracker;
  }

  // Whole existing packs travel together, so a pack is never split by grouping part of it.
  const pickedGroupIds = new Set(picked.flatMap((participant) => participant.groupId ?? []));
  const members = order.filter(
    (participant) =>
      participant.kind === "creature" &&
      (participantIds.includes(participant.participantId) ||
        (participant.groupId != null && pickedGroupIds.has(participant.groupId)))
  );
  const lead = members[0]!;
  const groupId = lead.groupId ?? createGroupId();
  const initiative = lead.initiative ?? null;
  const memberIds = new Set(members.map((participant) => participant.participantId));
  const packed = members.map((participant) => ({ ...participant, groupId, initiative }));
  const initiativeOrder = order.flatMap((participant) => {
    if (participant.participantId === lead.participantId) {
      return packed;
    }

    return memberIds.has(participant.participantId) ? [] : [participant];
  });

  return { ...tracker, initiativeOrder: normalizeInitiativeGroups(initiativeOrder) };
}

/** Takes the chosen creatures out of their packs. A pack left with one creature dissolves. */
export function ungroupParticipants(
  tracker: CampaignLiveEncounterTrackerRecord,
  participantIds: string[]
): CampaignLiveEncounterTrackerRecord {
  return {
    ...tracker,
    initiativeOrder: normalizeInitiativeGroups(
      tracker.initiativeOrder.map((participant) =>
        participantIds.includes(participant.participantId)
          ? { ...participant, groupId: null }
          : participant
      )
    )
  };
}

type TypeBucket = { packIds: Set<string>; packLeadId: string | null; unpackedIds: string[] };

function bucketCreaturesByType(tracker: CampaignLiveEncounterTrackerRecord) {
  const buckets = new Map<string, TypeBucket>();

  tracker.initiativeOrder.forEach((participant) => {
    const key = getCreatureTypeKey(participant);

    if (!key) {
      return;
    }

    const bucket = buckets.get(key) ?? { packIds: new Set(), packLeadId: null, unpackedIds: [] };

    if (participant.groupId) {
      bucket.packIds.add(participant.groupId);
      bucket.packLeadId ??= participant.participantId;
    } else {
      bucket.unpackedIds.push(participant.participantId);
    }

    buckets.set(key, bucket);
  });

  return [...buckets.values()];
}

/** The ids that "group same type" would pack for one kind of creature, or null when there is nothing to do. */
function getSameTypeGroup(bucket: TypeBucket) {
  // Two or more loose creatures of a kind form a new pack.
  if (bucket.unpackedIds.length >= 2) {
    return bucket.unpackedIds;
  }

  // One loose creature joins the pack of its kind, when there is exactly one such pack.
  if (bucket.unpackedIds.length === 1 && bucket.packIds.size === 1 && bucket.packLeadId) {
    return [bucket.packLeadId, bucket.unpackedIds[0]!];
  }

  return null;
}

/**
 * Packs creatures of the same kind, for example all the goblins: loose ones form a pack, and a
 * single loose one joins the existing pack of its kind. Separate packs of one kind stay separate.
 */
export function groupSameType(
  tracker: CampaignLiveEncounterTrackerRecord
): CampaignLiveEncounterTrackerRecord {
  return bucketCreaturesByType(tracker)
    .map(getSameTypeGroup)
    .reduce<CampaignLiveEncounterTrackerRecord>(
      (next, ids) => (ids ? groupParticipants(next, ids) : next),
      tracker
    );
}

/** How many kinds of creature "group same type" would pack. */
export function countGroupableTypes(tracker: CampaignLiveEncounterTrackerRecord) {
  return bucketCreaturesByType(tracker).filter((bucket) => getSameTypeGroup(bucket) !== null)
    .length;
}

/** Takes a creature out of its pack. A pack left with one creature dissolves. */
export function leaveGroup(
  tracker: CampaignLiveEncounterTrackerRecord,
  participantId: string
): CampaignLiveEncounterTrackerRecord {
  return {
    ...tracker,
    initiativeOrder: normalizeInitiativeGroups(
      tracker.initiativeOrder.map((participant) =>
        participant.participantId === participantId
          ? { ...participant, groupId: null }
          : participant
      )
    )
  };
}

/** Approves or denies a player's re-roll request. Approving applies the new value and re-sorts the order. */
export function resolveInitiativeRequest(
  tracker: CampaignLiveEncounterTrackerRecord,
  participantId: string,
  approve: boolean
): CampaignLiveEncounterTrackerRecord {
  const pending = [...tracker.partyMembers, ...tracker.initiativeOrder].find(
    (participant) => participant.participantId === participantId
  )?.pendingInitiative;
  const applied =
    approve && typeof pending === "number"
      ? setParticipantInitiative(tracker, participantId, pending)
      : tracker;
  const clear = <T extends CampaignLiveEncounterTrackerParticipantRecord>(list: T[]) =>
    list.map((participant) =>
      participant.participantId === participantId
        ? { ...participant, pendingInitiative: null }
        : participant
    );

  return {
    ...applied,
    partyMembers: clear(applied.partyMembers),
    initiativeOrder: clear(applied.initiativeOrder)
  };
}
