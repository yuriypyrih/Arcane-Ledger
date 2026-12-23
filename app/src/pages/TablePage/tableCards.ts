import type {
  CampaignLiveEncounterTrackerParticipantRecord,
  CampaignLiveEncounterTrackerRecord
} from "../../api/campaigns";
import { getInitiativeSlotInfo } from "../DmToolsPage/liveEncounterInitiative";

/** What one card on the big screen shows. Built only from the player-visible tracker record. */
export type TableCard = {
  ac: number | null;
  conditionImmunities: string[];
  currentHitPoints: number | null;
  id: string;
  imageUrl: string | null;
  immunities: string[];
  initiative: number | null;
  isActive: boolean;
  isAlly: boolean;
  maxHitPoints: number | null;
  name: string;
  order: number;
  /** Creatures that share a turn form a pack: first, middle and last members. */
  packPosition: "single" | "first" | "middle" | "last";
  passivePerception: number | null;
  resistances: string[];
  subtitle: string;
  temporaryHitPoints: number;
  vitalityLabel: string | null;
  vulnerabilities: string[];
};

function toNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function cleanList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    : [];
}

function splitDamageList(display: unknown, references: unknown): string[] {
  if (typeof display === "string" && display.trim()) {
    return display
      .split(/[;,]/)
      .map((entry) => entry.trim())
      .filter(Boolean);
  }

  return Array.isArray(references)
    ? references
        .map((entry) =>
          entry && typeof entry === "object" ? (entry as { name?: unknown }).name : null
        )
        .filter((name): name is string => typeof name === "string" && name.trim().length > 0)
    : [];
}

function toCard(
  participant: CampaignLiveEncounterTrackerParticipantRecord,
  isActive: boolean,
  order: number,
  packPosition: TableCard["packPosition"]
): TableCard {
  const base = {
    id: participant.participantId,
    initiative: toNumber("initiative" in participant ? participant.initiative : null),
    isActive,
    order,
    packPosition
  };

  if (participant.kind === "party-member") {
    const stats = participant.statBlock;

    return {
      ...base,
      ac: toNumber(stats?.armorClass),
      conditionImmunities: cleanList(stats?.conditionImmunities),
      currentHitPoints: toNumber(stats?.currentHitPoints),
      imageUrl: participant.avatar?.imageUrl ?? null,
      immunities: cleanList(stats?.immunities),
      isAlly: true,
      maxHitPoints: toNumber(stats?.hitPoints),
      name: stats?.name || participant.summary.name,
      passivePerception: toNumber(stats?.passivePerception),
      resistances: cleanList(stats?.resistances),
      subtitle: [participant.summary.species, participant.summary.className]
        .filter(Boolean)
        .join(" "),
      temporaryHitPoints: Math.max(
        0,
        (toNumber(stats?.temporaryHitPoints) ?? 0) + (toNumber(stats?.magicTemporaryHitPoints) ?? 0)
      ),
      vitalityLabel: null,
      vulnerabilities: cleanList(stats?.vulnerabilities)
    };
  }

  if (participant.kind === "party-companion") {
    return {
      ...base,
      ac: null,
      conditionImmunities: [],
      currentHitPoints: toNumber(participant.companion.currentHitPoints),
      imageUrl: null,
      immunities: [],
      isAlly: true,
      maxHitPoints: toNumber(participant.companion.maxHitPoints),
      name: participant.companion.name,
      passivePerception: null,
      resistances: [],
      subtitle: `${participant.summary.name}'s companion`,
      temporaryHitPoints: Math.max(0, toNumber(participant.companion.temporaryHitPoints) ?? 0),
      vitalityLabel: null,
      vulnerabilities: []
    };
  }

  const { creature } = participant;
  const entry = creature.inheritedCreatureEntry;
  const defenses = entry?.resistances_and_immunities;
  const illustration = entry?.illustration?.file_url;

  return {
    ...base,
    ac: toNumber(entry?.armor_class),
    conditionImmunities: splitDamageList(
      defenses?.condition_immunities_display,
      defenses?.condition_immunities
    ),
    currentHitPoints: toNumber(creature.currentHitPoints),
    // A picture the GM attached on purpose wins over the monster illustration.
    imageUrl:
      (typeof creature.imageUrl === "string" && creature.imageUrl.trim()) ||
      (typeof illustration === "string" && illustration.trim()) ||
      null,
    immunities: splitDamageList(defenses?.damage_immunities_display, defenses?.damage_immunities),
    isAlly: false,
    maxHitPoints: toNumber(creature.maxHitPoints),
    name: creature.name,
    passivePerception: toNumber(entry?.passive_perception),
    resistances: splitDamageList(
      defenses?.damage_resistances_display,
      defenses?.damage_resistances
    ),
    subtitle: typeof creature.type === "string" ? creature.type : "",
    temporaryHitPoints: Math.max(0, toNumber(creature.temporaryHitPoints) ?? 0),
    vitalityLabel: creature.vitalityStatusLabel ?? null,
    vulnerabilities: splitDamageList(
      defenses?.damage_vulnerabilities_display,
      defenses?.damage_vulnerabilities
    )
  };
}

export function toTableCards(tracker: CampaignLiveEncounterTrackerRecord): TableCard[] {
  const slots = getInitiativeSlotInfo(tracker.initiativeOrder, tracker.activeParticipantId);

  return tracker.initiativeOrder.map((participant, index) => {
    const slot = slots.get(participant.participantId);

    return toCard(
      participant,
      slot?.isActive ?? false,
      slot?.slotNumber ?? index + 1,
      slot?.groupPosition ?? "single"
    );
  });
}

export type TurnSlot = { card: TableCard; type: "single" } | { cards: TableCard[]; type: "pack" };

/** Creatures that share a turn become one slot, so a pack is drawn as a single box. */
export function toTurnSlots(cards: TableCard[]): TurnSlot[] {
  const slots: TurnSlot[] = [];

  cards.forEach((card) => {
    const last = slots.at(-1);

    if (card.packPosition === "single") {
      slots.push({ card, type: "single" });
    } else if (card.packPosition === "first" || last?.type !== "pack") {
      slots.push({ cards: [card], type: "pack" });
    } else {
      last.cards.push(card);
    }
  });

  return slots;
}

export function getPackTitle(cards: TableCard[]) {
  const names = new Set(cards.map((card) => card.name));

  return names.size === 1 ? `${cards[0]?.name} pack` : `Pack of ${cards.length}`;
}

/** Green when healthy, amber when hurt, red when near death. */
export function getHitPointTone(current: number, max: number) {
  const ratio = max > 0 ? current / max : 0;

  return ratio > 0.5 ? "healthy" : ratio > 0.25 ? "hurt" : "critical";
}
