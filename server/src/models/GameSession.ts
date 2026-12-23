import mongoose, { Schema, model, type HydratedDocument, type Model, type Types } from "mongoose";

export const GAME_SESSION_STATUSES = ["planned", "live", "ended", "cancelled"] as const;
export const GAME_SESSION_ANSWERS = ["yes", "maybe", "no"] as const;

export type GameSessionStatus = (typeof GAME_SESSION_STATUSES)[number];
export type GameSessionAnswer = (typeof GAME_SESSION_ANSWERS)[number];

export type GameSessionAvailabilityRecord = {
  userId: Types.ObjectId;
  answer: GameSessionAnswer;
};

export type GameSessionRecord = {
  campaignId: Types.ObjectId;
  title: string;
  scheduledAt: Date;
  durationMinutes: number;
  status: GameSessionStatus;
  recap: string;
  linkedEncounterIds: string[];
  availability: GameSessionAvailabilityRecord[];
  attendedUserIds: Types.ObjectId[];
  hiddenByUserIds: Types.ObjectId[];
  invitedScheduledAt?: Date | null;
  lastRescheduleEmailAt?: Date | null;
  recapReminderDismissedAt?: Date | null;
  revision: number;
  createdAt?: Date;
  updatedAt?: Date;
};

export type GameSessionDocument = HydratedDocument<GameSessionRecord>;

const gameSessionAvailabilitySchema = new Schema<GameSessionAvailabilityRecord>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true
    },
    answer: {
      type: String,
      enum: GAME_SESSION_ANSWERS,
      required: true
    }
  },
  {
    _id: false
  }
);

const gameSessionSchema = new Schema<GameSessionRecord>(
  {
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: "Campaign",
      required: true
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 120
    },
    scheduledAt: {
      type: Date,
      required: true
    },
    durationMinutes: {
      type: Number,
      required: true,
      min: 15,
      max: 720
    },
    status: {
      type: String,
      enum: GAME_SESSION_STATUSES,
      default: "planned",
      required: true
    },
    recap: {
      type: String,
      default: "",
      maxlength: 20000
    },
    linkedEncounterIds: {
      type: [String],
      default: []
    },
    availability: {
      type: [gameSessionAvailabilitySchema],
      default: []
    },
    attendedUserIds: {
      type: [Schema.Types.ObjectId],
      default: []
    },
    hiddenByUserIds: {
      type: [Schema.Types.ObjectId],
      default: []
    },
    invitedScheduledAt: {
      type: Date,
      default: null
    },
    lastRescheduleEmailAt: {
      type: Date,
      default: null
    },
    recapReminderDismissedAt: {
      type: Date,
      default: null
    },
    revision: {
      type: Number,
      default: 1,
      required: true,
      min: 1
    }
  },
  {
    collection: "gamesessions",
    minimize: false,
    timestamps: true,
    versionKey: false
  }
);

gameSessionSchema.index({ campaignId: 1, scheduledAt: -1 });
gameSessionSchema.index(
  { campaignId: 1 },
  {
    name: "one_live_session_per_campaign",
    unique: true,
    partialFilterExpression: { status: "live" }
  }
);

export const GameSession =
  (mongoose.models.GameSession as Model<GameSessionRecord> | undefined) ??
  model<GameSessionRecord>("GameSession", gameSessionSchema);
