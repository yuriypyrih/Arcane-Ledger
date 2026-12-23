import mongoose, { Schema, model, type HydratedDocument, type Model, type Types } from "mongoose";
import {
  encounterTemplateCreatureSchema,
  type EncounterTemplateCreatureRecord
} from "./EncounterTemplate.js";

export type CampaignSessionNoteRecord = {
  id: string;
  name?: string;
  description: string;
};

export type PlayerVisibilityFlagsRecord = {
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

export type PlayerVisibilitySettingsRecord = PlayerVisibilityFlagsRecord & {
  /** Creature level: which resistance/immunity entries players may see; unset shows them all. */
  revealedDefenses?: string[];
};

export type CampaignVisibilitySettingsRecord = PlayerVisibilitySettingsRecord & {
  showHp?: boolean;
};

export type CampaignPreparedEncounterCreatureRecord = EncounterTemplateCreatureRecord & {
  visibilitySettings?: PlayerVisibilitySettingsRecord | null;
};

export type CampaignPreparedEncounterRecord = {
  id: string;
  name: string;
  visibilitySettings?: PlayerVisibilitySettingsRecord | null;
  creatures: CampaignPreparedEncounterCreatureRecord[];
};

export type CampaignLiveEncounterParticipantKindRecord =
  | "party-member"
  | "party-companion"
  | "creature";

export type CampaignLiveEncounterParticipantRefRecord = {
  participantId: string;
  kind: CampaignLiveEncounterParticipantKindRecord;
  characterId?: string;
  companionId?: string;
  creatureId?: string;
  /** Initiative value; null/undefined until rolled or entered. */
  initiative?: number | null;
  /** A value a player proposed after already rolling; it applies only if the GM approves. */
  pendingInitiative?: number | null;
  /** Creatures sharing a group id sit together in the order and take one turn as a pack. */
  groupId?: string | null;
};

export type CampaignLiveEncounterTurnHistoryEntryRecord = {
  activeParticipantId: string | null;
  delayed?: { groupId?: string | null; initiative: number | null; participantId: string } | null;
  orderIds?: string[];
  /** Tracker revision produced by the turn action; undo only applies while it is still current. */
  resultRevision: number;
  roundNumber: number;
};

export type CampaignLiveEncounterInitiativeRequestRecord = {
  characterId: string;
  ownerId: Types.ObjectId;
  status: "requested" | "submitted" | "approved";
  total: number | null;
  updatedAt?: Date;
};

export type CampaignLiveEncounterTrackerRecord = {
  preparedEncounterId: string;
  partyGroupId: Types.ObjectId;
  /** The live game session this encounter was started in, when there was one. */
  gameSessionId?: Types.ObjectId | null;
  activeParticipantId?: string | null;
  roundNumber?: number;
  partyMembers: CampaignLiveEncounterParticipantRefRecord[];
  creatures: CampaignLiveEncounterParticipantRefRecord[];
  initiativeOrder: CampaignLiveEncounterParticipantRefRecord[];
  initiativeRequests?: CampaignLiveEncounterInitiativeRequestRecord[];
  turnHistory?: CampaignLiveEncounterTurnHistoryEntryRecord[];
  revision: number;
  createdAt?: Date;
  updatedAt?: Date;
};

export type CampaignTablePictureLibraryEntryRecord = {
  _id?: Types.ObjectId;
  url: string;
  title: string;
};

export type CampaignTablePictureRecord = {
  pictureId: string;
  url: string;
  title: string;
};

export type CampaignRecord = {
  name: string;
  /** Optional https link to a picture the GM picked for the campaign. */
  imageUrl?: string;
  ownerId: Types.ObjectId;
  sessionNotes: CampaignSessionNoteRecord[];
  visibilitySettings: CampaignVisibilitySettingsRecord;
  selectedPartyId?: Types.ObjectId | null;
  preparedEncounters: CampaignPreparedEncounterRecord[];
  liveEncounterTracker?: CampaignLiveEncounterTrackerRecord | null;
  tablePicture?: CampaignTablePictureRecord | null;
  tablePictureLibrary?: CampaignTablePictureLibraryEntryRecord[];
  createdAt?: Date;
  updatedAt?: Date;
};

export type CampaignDocument = HydratedDocument<CampaignRecord>;

const campaignSessionNoteSchema = new Schema<CampaignSessionNoteRecord>(
  {
    id: {
      type: String,
      required: true,
      trim: true
    },
    name: {
      type: String,
      trim: true
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 10000
    }
  },
  {
    _id: false
  }
);

const defaultCampaignVisibilitySettings = {
  showVitalityStatus: true,
  showHpBar: false,
  showDeathSaves: false,
  showMonsterType: false,
  showBaseStatBlockDescription: false,
  showDmDescription: false,
  showArmorClass: false,
  showChallengeRating: false,
  showAbilityScoresAndSavingThrows: false,
  showResistancesAndImmunities: false,
  showSkills: false,
  showSenses: false,
  showLanguages: false,
  showActionsAndReactions: false
} satisfies PlayerVisibilitySettingsRecord;

const campaignVisibilitySettingsSchema = new Schema<CampaignVisibilitySettingsRecord>(
  {
    showHp: {
      type: Boolean
    },
    showVitalityStatus: {
      type: Boolean,
      default: true,
      required: true
    },
    showHpBar: {
      type: Boolean,
      default: false,
      required: true
    },
    showDeathSaves: {
      type: Boolean,
      default: false,
      required: true
    },
    showMonsterType: {
      type: Boolean,
      default: false,
      required: true
    },
    showBaseStatBlockDescription: {
      type: Boolean,
      default: false,
      required: true
    },
    showDmDescription: {
      type: Boolean,
      default: false,
      required: true
    },
    showArmorClass: {
      type: Boolean,
      default: false,
      required: true
    },
    showChallengeRating: {
      type: Boolean,
      default: false,
      required: true
    },
    showAbilityScoresAndSavingThrows: {
      type: Boolean,
      default: false,
      required: true
    },
    showResistancesAndImmunities: {
      type: Boolean,
      default: false,
      required: true
    },
    showSkills: {
      type: Boolean,
      default: false,
      required: true
    },
    showSenses: {
      type: Boolean,
      default: false,
      required: true
    },
    showLanguages: {
      type: Boolean,
      default: false,
      required: true
    },
    showActionsAndReactions: {
      type: Boolean,
      default: false,
      required: true
    },
    revealedDefenses: {
      type: [String],
      default: undefined
    }
  },
  {
    _id: false
  }
);

const campaignPreparedEncounterCreatureSchema =
  encounterTemplateCreatureSchema.clone() as Schema<CampaignPreparedEncounterCreatureRecord>;

campaignPreparedEncounterCreatureSchema.add({
  visibilitySettings: {
    type: campaignVisibilitySettingsSchema,
    default: null
  }
});

const campaignPreparedEncounterSchema = new Schema<CampaignPreparedEncounterRecord>(
  {
    id: {
      type: String,
      required: true,
      trim: true
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 128
    },
    visibilitySettings: {
      type: campaignVisibilitySettingsSchema,
      default: null
    },
    creatures: {
      type: [campaignPreparedEncounterCreatureSchema],
      default: []
    }
  },
  {
    _id: false,
    minimize: false
  }
);

const campaignLiveEncounterParticipantRefSchema =
  new Schema<CampaignLiveEncounterParticipantRefRecord>(
    {
      participantId: {
        type: String,
        required: true,
        trim: true,
        maxlength: 128
      },
      kind: {
        type: String,
        enum: ["party-member", "party-companion", "creature"],
        required: true
      },
      characterId: {
        type: String,
        trim: true,
        maxlength: 128
      },
      companionId: {
        type: String,
        trim: true,
        maxlength: 128
      },
      creatureId: {
        type: String,
        trim: true,
        maxlength: 128
      },
      initiative: {
        type: Number,
        min: -100,
        max: 100,
        default: null
      },
      pendingInitiative: {
        type: Number,
        min: -100,
        max: 100,
        default: null
      },
      groupId: {
        type: String,
        trim: true,
        maxlength: 64,
        default: null
      }
    },
    {
      _id: false
    }
  );

const campaignLiveEncounterInitiativeRequestSchema =
  new Schema<CampaignLiveEncounterInitiativeRequestRecord>(
    {
      characterId: { type: String, required: true, trim: true, maxlength: 128 },
      ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
      status: { type: String, enum: ["requested", "submitted", "approved"], required: true },
      total: { type: Number, default: null },
      updatedAt: { type: Date, default: Date.now }
    },
    { _id: false }
  );

const campaignLiveEncounterTurnHistorySchema =
  new Schema<CampaignLiveEncounterTurnHistoryEntryRecord>(
    {
      activeParticipantId: { type: String, default: null, maxlength: 128 },
      delayed: {
        type: new Schema(
          {
            groupId: { type: String, default: null },
            initiative: { type: Number, default: null },
            participantId: String
          },
          { _id: false }
        ),
        default: null
      },
      orderIds: { type: [String], default: undefined },
      resultRevision: { type: Number, required: true },
      roundNumber: { type: Number, required: true, min: 1 }
    },
    { _id: false }
  );

const campaignLiveEncounterTrackerSchema = new Schema<CampaignLiveEncounterTrackerRecord>(
  {
    preparedEncounterId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128
    },
    partyGroupId: {
      type: Schema.Types.ObjectId,
      ref: "PartyGroup",
      required: true
    },
    gameSessionId: {
      type: Schema.Types.ObjectId,
      ref: "GameSession",
      default: null
    },
    activeParticipantId: {
      type: String,
      trim: true,
      maxlength: 128,
      default: null
    },
    roundNumber: {
      type: Number,
      default: 1,
      min: 1
    },
    partyMembers: {
      type: [campaignLiveEncounterParticipantRefSchema],
      default: []
    },
    creatures: {
      type: [campaignLiveEncounterParticipantRefSchema],
      default: []
    },
    initiativeOrder: {
      type: [campaignLiveEncounterParticipantRefSchema],
      default: []
    },
    initiativeRequests: {
      type: [campaignLiveEncounterInitiativeRequestSchema],
      default: []
    },
    turnHistory: {
      type: [campaignLiveEncounterTurnHistorySchema],
      default: []
    },
    revision: {
      type: Number,
      default: 1,
      required: true,
      min: 1
    },
    createdAt: {
      type: Date,
      default: Date.now
    },
    updatedAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    _id: false,
    minimize: false
  }
);

const campaignTablePictureLibraryEntrySchema = new Schema<CampaignTablePictureLibraryEntryRecord>(
  {
    url: { type: String, required: true, trim: true, maxlength: 2048 },
    title: { type: String, default: "", trim: true, maxlength: 80 }
  },
  { minimize: false }
);

const campaignTablePictureSchema = new Schema<CampaignTablePictureRecord>(
  {
    pictureId: { type: String, required: true, maxlength: 64 },
    url: { type: String, required: true, trim: true, maxlength: 2048 },
    title: { type: String, default: "", trim: true, maxlength: 80 }
  },
  { _id: false }
);

const campaignSchema = new Schema<CampaignRecord>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 128
    },
    imageUrl: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500
    },
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true
    },
    sessionNotes: {
      type: [campaignSessionNoteSchema],
      default: []
    },
    visibilitySettings: {
      type: campaignVisibilitySettingsSchema,
      default: () => ({ ...defaultCampaignVisibilitySettings }),
      required: true
    },
    selectedPartyId: {
      type: Schema.Types.ObjectId,
      ref: "PartyGroup",
      default: null
    },
    preparedEncounters: {
      type: [campaignPreparedEncounterSchema],
      default: []
    },
    liveEncounterTracker: {
      type: campaignLiveEncounterTrackerSchema,
      default: null
    },
    tablePicture: {
      type: campaignTablePictureSchema,
      default: null
    },
    tablePictureLibrary: {
      type: [campaignTablePictureLibraryEntrySchema],
      default: []
    }
  },
  {
    collection: "campaigns",
    minimize: false,
    timestamps: true
  }
);

campaignSchema.index({ ownerId: 1, updatedAt: -1 });
campaignSchema.index({ selectedPartyId: 1 });

export const Campaign =
  (mongoose.models.Campaign as Model<CampaignRecord> | undefined) ??
  model<CampaignRecord>("Campaign", campaignSchema);
