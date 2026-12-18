import type {
  EncounterCreatureWriteRecord,
  EncounterTemplateCreatureRecord
} from "./encounterTemplates";
import type {
  CharacterAvatarMetadata,
  MonsterRecord,
  PortableEncounterCompanionSummary,
  PortableCharacterSheetSummary,
  PortableEncounterStatBlock
} from "../types";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut, type ApiRequestOptions } from "./client";

export type CampaignVisibilitySettings = {
  showVitalityStatus: boolean;
  showHpBar: boolean;
  showDeathSaves: boolean;
  showMonsterType: boolean;
  showBaseStatBlockDescription: boolean;
  showDmDescription: boolean;
  showArmorClass: boolean;
  showChallengeRating: boolean;
  showAbilityScoresAndSavingThrows: boolean;
  showResistancesAndImmunities: boolean;
  showSkills: boolean;
  showSenses: boolean;
  showLanguages: boolean;
  showActionsAndReactions: boolean;
};

export type PlayerVisibilitySettings = CampaignVisibilitySettings & {
  /** Creature level: resistance/immunity entries players may see (`<field>:<entry>`); unset shows all. */
  revealedDefenses?: string[];
};

export type CampaignSelectedPartySummary = {
  id: string;
  name: string;
  memberCount: number;
};

export type CampaignSessionNoteRecord = {
  id: string;
  name?: string;
  description: string;
};

export type CampaignPreparedEncounterRecord = {
  id: string;
  name: string;
  visibilitySettings: PlayerVisibilitySettings | null;
  creatures: CampaignPreparedEncounterCreatureRecord[];
};

export type CampaignPreparedEncounterCreatureRecord = EncounterTemplateCreatureRecord & {
  visibilitySettings?: PlayerVisibilitySettings | null;
};

export type CampaignLiveEncounterTrackerCreatureStatBlockRecord = Partial<MonsterRecord> &
  Pick<MonsterRecord, "key" | "name">;

export type CampaignLiveEncounterTrackerCreaturePayloadRecord = Omit<
  Partial<EncounterTemplateCreatureRecord>,
  "id" | "inheritedCreatureEntry" | "name"
> &
  Pick<EncounterTemplateCreatureRecord, "id" | "name"> & {
    effectivePlayerVisibilitySettings: PlayerVisibilitySettings;
    inheritedCreatureEntry?: CampaignLiveEncounterTrackerCreatureStatBlockRecord;
    isMakingDeathSaves?: boolean;
    statBlockNameHidden?: boolean;
    visibilitySettings?: PlayerVisibilitySettings | null;
    vitalityStatusLabel?: string;
  };

export type CampaignLiveEncounterTrackerParticipantKind =
  | "party-member"
  | "party-companion"
  | "creature";

export type CampaignLiveEncounterTrackerParticipantRefRecord = {
  participantId: string;
  kind: CampaignLiveEncounterTrackerParticipantKind;
  characterId?: string;
  companionId?: string;
  creatureId?: string;
  /** Initiative value; null until rolled or entered. */
  initiative?: number | null;
  /** A re-roll the player proposed; it only applies if the GM approves it. */
  pendingInitiative?: number | null;
  /** Creatures sharing a group id take one turn together as a pack. */
  groupId?: string | null;
};

export type CampaignLiveEncounterTrackerStatusRecord =
  | {
      state: "valid";
    }
  | {
      state: "invalid";
      code: string;
      message: string;
    };

export type CampaignLiveEncounterTrackerCharacterSummary = Omit<
  PortableCharacterSheetSummary,
  "localId"
> & {
  localId?: number;
};

export type CampaignLiveEncounterTrackerPartyMemberRecord =
  CampaignLiveEncounterTrackerParticipantRefRecord & {
    kind: "party-member";
    characterId: string;
    ownerId: string;
    user: {
      id: string;
      nickname: string;
    };
    summary: CampaignLiveEncounterTrackerCharacterSummary;
    statBlock?: PortableEncounterStatBlock;
    companions: PortableEncounterCompanionSummary[];
    avatar: CharacterAvatarMetadata | null;
    updatedAt: string | null;
  };

export type CampaignLiveEncounterTrackerPartyCompanionRecord =
  CampaignLiveEncounterTrackerParticipantRefRecord & {
    kind: "party-companion";
    characterId: string;
    companionId: string;
    ownerId: string;
    user: {
      id: string;
      nickname: string;
    };
    summary: CampaignLiveEncounterTrackerCharacterSummary;
    companion: PortableEncounterCompanionSummary;
    avatar: CharacterAvatarMetadata | null;
    updatedAt: string | null;
  };

export type CampaignLiveEncounterTrackerPartyParticipantRecord =
  | CampaignLiveEncounterTrackerPartyMemberRecord
  | CampaignLiveEncounterTrackerPartyCompanionRecord;

export type CampaignLiveEncounterTrackerCreatureRecord =
  CampaignLiveEncounterTrackerParticipantRefRecord & {
    kind: "creature";
    creatureId: string;
    creature: CampaignLiveEncounterTrackerCreaturePayloadRecord;
  };

export type CampaignLiveEncounterTrackerParticipantRecord =
  | CampaignLiveEncounterTrackerPartyCompanionRecord
  | CampaignLiveEncounterTrackerPartyMemberRecord
  | CampaignLiveEncounterTrackerCreatureRecord;

export type CampaignLiveEncounterTrackerRecord = {
  preparedEncounterId: string;
  preparedEncounterName: string;
  partyGroupId: string;
  activeParticipantId: string | null;
  roundNumber: number;
  status: CampaignLiveEncounterTrackerStatusRecord;
  partyMembers: CampaignLiveEncounterTrackerPartyParticipantRecord[];
  creatures: CampaignLiveEncounterTrackerCreatureRecord[];
  initiativeOrder: CampaignLiveEncounterTrackerParticipantRecord[];
  /** True while the last turn action can still be undone. */
  canUndo?: boolean;
  revision: number;
  createdAt: string | null;
  updatedAt: string | null;
};

export type CampaignRecord = {
  id: string;
  name: string;
  /** Optional https picture link; empty when none. */
  imageUrl: string;
  ownerId: string;
  selectedPartyId: string | null;
  sessionNoteCount: number;
  preparedEncounterCount: number;
  createdAt: string | null;
  updatedAt: string | null;
};

/** The picture the GM is showing on the table view right now. */
export type CampaignTablePicture = {
  imageUrl: string;
  caption: string;
  shownAt: string;
};

/** A picture the GM saved by link so it can be shown again. */
export type CampaignTablePictureEntry = {
  id: string;
  title: string;
  imageUrl: string;
};

export type CampaignDetailRecord = CampaignRecord & {
  tablePicture: CampaignTablePicture | null;
  tablePictures: CampaignTablePictureEntry[];
  maxSessionNotes: number;
  visibilitySettings: CampaignVisibilitySettings;
  selectedParty: CampaignSelectedPartySummary | null;
  maxPreparedEncounters: number;
  sessionNotes: CampaignSessionNoteRecord[];
  preparedEncounters: CampaignPreparedEncounterRecord[];
  liveEncounterTracker: CampaignLiveEncounterTrackerRecord | null;
};

export type CampaignListEnvelope = {
  campaigns: CampaignRecord[];
};

export type CampaignEnvelope = {
  campaign: CampaignRecord;
};

export type CampaignDetailEnvelope = {
  campaign: CampaignDetailRecord;
};

export type CampaignDeleteEnvelope = {
  campaignId: string;
};

export type CampaignPatchRecord = Partial<
  Pick<
    CampaignDetailRecord,
    | "name"
    | "imageUrl"
    | "selectedPartyId"
    | "visibilitySettings"
    | "selectedParty"
    | "liveEncounterTracker"
    | "sessionNotes"
    | "sessionNoteCount"
    | "preparedEncounters"
    | "preparedEncounterCount"
    | "tablePicture"
    | "tablePictures"
    | "updatedAt"
  >
>;

export type CampaignPatchEnvelope = {
  campaignId: string;
  patch: CampaignPatchRecord;
};

export type CampaignSessionNoteInput = {
  name?: string;
  description: string;
};

export type CampaignLiveEncounterTrackerUpdateInput = {
  activeParticipantId: string | null;
  roundNumber: number;
  partyMembers: CampaignLiveEncounterTrackerParticipantRefRecord[];
  creatures: CampaignLiveEncounterTrackerParticipantRefRecord[];
  initiativeOrder: CampaignLiveEncounterTrackerParticipantRefRecord[];
  revision: number;
};

export function listCampaigns(options?: ApiRequestOptions) {
  return apiGet<CampaignListEnvelope>("/campaigns", options);
}

export function createCampaign(name: string, options?: ApiRequestOptions) {
  return apiPost<CampaignEnvelope>("/campaigns", { name }, options);
}

export function getCampaign(campaignId: string, options?: ApiRequestOptions) {
  return apiGet<CampaignDetailEnvelope>(`/campaigns/${campaignId}`, options);
}

/** Renames the campaign and/or sets its picture link (an empty link removes the picture). */
export function updateCampaign(
  campaignId: string,
  changes: { imageUrl?: string; name?: string },
  options?: ApiRequestOptions
) {
  return apiPatch<CampaignPatchEnvelope>(`/campaigns/${campaignId}`, changes, options);
}

export function deleteCampaign(campaignId: string, options?: ApiRequestOptions) {
  return apiDelete<CampaignDeleteEnvelope>(`/campaigns/${campaignId}`, options);
}

export function updateCampaignVisibilitySettings(
  campaignId: string,
  visibilitySettings: CampaignVisibilitySettings,
  options?: ApiRequestOptions
) {
  return apiPatch<CampaignPatchEnvelope>(
    `/campaigns/${campaignId}/visibility-settings`,
    visibilitySettings,
    options
  );
}

export function updateCampaignSelectedParty(
  campaignId: string,
  partyGroupId: string | null,
  options?: ApiRequestOptions
) {
  return apiPatch<CampaignPatchEnvelope>(
    `/campaigns/${campaignId}/selected-party`,
    { partyGroupId },
    options
  );
}

export function startCampaignLiveEncounterTracker(
  campaignId: string,
  preparedEncounterId: string,
  options?: ApiRequestOptions
) {
  return apiPost<CampaignPatchEnvelope>(
    `/campaigns/${campaignId}/live-encounter`,
    { preparedEncounterId },
    options
  );
}

export function updateCampaignLiveEncounterTracker(
  campaignId: string,
  tracker: CampaignLiveEncounterTrackerUpdateInput,
  options?: ApiRequestOptions
) {
  return apiPatch<CampaignPatchEnvelope>(
    `/campaigns/${campaignId}/live-encounter`,
    tracker,
    options
  );
}

export function removeCampaignLiveEncounterTracker(
  campaignId: string,
  options?: ApiRequestOptions
) {
  return apiDelete<CampaignPatchEnvelope>(`/campaigns/${campaignId}/live-encounter`, options);
}

export function createCampaignSessionNote(
  campaignId: string,
  sessionNote: CampaignSessionNoteInput,
  options?: ApiRequestOptions
) {
  return apiPost<CampaignPatchEnvelope>(
    `/campaigns/${campaignId}/session-notes`,
    sessionNote,
    options
  );
}

export function updateCampaignSessionNote(
  campaignId: string,
  sessionNoteId: string,
  sessionNote: CampaignSessionNoteInput,
  options?: ApiRequestOptions
) {
  return apiPut<CampaignPatchEnvelope>(
    `/campaigns/${campaignId}/session-notes/${sessionNoteId}`,
    sessionNote,
    options
  );
}

export function removeCampaignSessionNote(
  campaignId: string,
  sessionNoteId: string,
  options?: ApiRequestOptions
) {
  return apiDelete<CampaignPatchEnvelope>(
    `/campaigns/${campaignId}/session-notes/${sessionNoteId}`,
    options
  );
}

export function createCampaignPreparedEncounter(
  campaignId: string,
  name: string,
  options?: ApiRequestOptions
) {
  return apiPost<CampaignPatchEnvelope>(
    `/campaigns/${campaignId}/prepared-encounters`,
    { name },
    options
  );
}

export function copyEncounterTemplateToCampaign(
  campaignId: string,
  encounterTemplateId: string,
  options?: ApiRequestOptions
) {
  return apiPost<CampaignPatchEnvelope>(
    `/campaigns/${campaignId}/prepared-encounters/from-template`,
    { encounterTemplateId },
    options
  );
}

export function updateCampaignPreparedEncounter(
  campaignId: string,
  preparedEncounterId: string,
  name: string,
  options?: ApiRequestOptions
) {
  return apiPatch<CampaignPatchEnvelope>(
    `/campaigns/${campaignId}/prepared-encounters/${preparedEncounterId}`,
    { name },
    options
  );
}

export function updateCampaignPreparedEncounterVisibilitySettings(
  campaignId: string,
  preparedEncounterId: string,
  visibilitySettings: PlayerVisibilitySettings | null,
  options?: ApiRequestOptions
) {
  return apiPatch<CampaignPatchEnvelope>(
    `/campaigns/${campaignId}/prepared-encounters/${preparedEncounterId}/visibility-settings`,
    visibilitySettings,
    options
  );
}

export function removeCampaignPreparedEncounter(
  campaignId: string,
  preparedEncounterId: string,
  options?: ApiRequestOptions
) {
  return apiDelete<CampaignPatchEnvelope>(
    `/campaigns/${campaignId}/prepared-encounters/${preparedEncounterId}`,
    options
  );
}

export function upsertCampaignPreparedEncounterCreature(
  campaignId: string,
  preparedEncounterId: string,
  creature: EncounterCreatureWriteRecord,
  options?: ApiRequestOptions
) {
  return apiPut<CampaignPatchEnvelope>(
    `/campaigns/${campaignId}/prepared-encounters/${preparedEncounterId}/creatures/${creature.id}`,
    creature,
    options
  );
}

export function removeCampaignPreparedEncounterCreature(
  campaignId: string,
  preparedEncounterId: string,
  creatureId: string,
  options?: ApiRequestOptions
) {
  return apiDelete<CampaignPatchEnvelope>(
    `/campaigns/${campaignId}/prepared-encounters/${preparedEncounterId}/creatures/${creatureId}`,
    options
  );
}

export function updateCampaignPreparedEncounterCreatureVisibilitySettings(
  campaignId: string,
  preparedEncounterId: string,
  creatureId: string,
  visibilitySettings: PlayerVisibilitySettings | null,
  options?: ApiRequestOptions
) {
  return apiPatch<CampaignPatchEnvelope>(
    `/campaigns/${campaignId}/prepared-encounters/${preparedEncounterId}/creatures/${creatureId}/visibility-settings`,
    visibilitySettings,
    options
  );
}

export type CampaignLiveEncounterTurnAction = "next" | "previous" | "skip" | "delay" | "undo";

export function applyCampaignLiveEncounterTurn(
  campaignId: string,
  payload: {
    action: CampaignLiveEncounterTurnAction;
    afterParticipantId?: string;
    revision: number;
  },
  options?: ApiRequestOptions
) {
  return apiPost<CampaignPatchEnvelope>(
    `/campaigns/${campaignId}/live-encounter/turn`,
    payload,
    options
  );
}

export function linkCampaignPreparedEncounterCreatureTypes(
  campaignId: string,
  preparedEncounterId: string,
  options?: ApiRequestOptions
) {
  return apiPost<CampaignPatchEnvelope & { linkedCount: number }>(
    `/campaigns/${campaignId}/prepared-encounters/${preparedEncounterId}/link-creature-types`,
    {},
    options
  );
}

/** Shows a picture (an app picture path or an https link) on the table view. */
export function showCampaignTablePicture(
  campaignId: string,
  picture: { caption?: string; imageUrl: string },
  options?: ApiRequestOptions
) {
  return apiPut<CampaignPatchEnvelope>(`/campaigns/${campaignId}/table-picture`, picture, options);
}

export function hideCampaignTablePicture(campaignId: string, options?: ApiRequestOptions) {
  return apiDelete<CampaignPatchEnvelope>(`/campaigns/${campaignId}/table-picture`, options);
}

export function saveCampaignTablePicture(
  campaignId: string,
  picture: { imageUrl: string; title: string },
  options?: ApiRequestOptions
) {
  return apiPost<CampaignPatchEnvelope>(`/campaigns/${campaignId}/table-pictures`, picture, options);
}

export function removeCampaignTablePicture(
  campaignId: string,
  pictureId: string,
  options?: ApiRequestOptions
) {
  return apiDelete<CampaignPatchEnvelope>(
    `/campaigns/${campaignId}/table-pictures/${pictureId}`,
    options
  );
}
