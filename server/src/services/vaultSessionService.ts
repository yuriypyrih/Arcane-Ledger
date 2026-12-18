import { Types } from "mongoose";
import { AppError } from "../errors/AppError.js";
import { VaultLink } from "../models/VaultLink.js";
import { VaultPage, type VaultPageLean } from "../models/VaultPage.js";
import { normalizeTitleKey } from "../utils/vaultMarkdown.js";
import { createPage, getPage, isDuplicateKeyError } from "./vaultPageService.js";
import { toPageSummary, toPageView } from "./vaultSerializers.js";
import type { SessionProfile } from "./vaultSessionProfile.js";
import {
  invalidInput,
  parseOptionalObjectId,
  readBodyObject,
  readInteger,
  readString,
  type VaultContext
} from "./vaultValidation.js";

const AUTO_NUMBER_ATTEMPTS = 5;
const QUESTS_MAX = 50;
const HOOK_PAGES_MAX = 50;
const NPCS_MAX = 50;
const RESOLVED_STATUSES = new Set(["resolved", "completed", "complete", "done", "closed", "failed", "abandoned"]);

const sessionOf = (page: VaultPageLean) => (page.profile ?? {}) as SessionProfile;

const sessionTitle = (sessionNumber: number) => `Session ${sessionNumber}`;

async function findSessionByNumber(ctx: VaultContext, sessionNumber: number) {
  return VaultPage.findOne({
    campaignId: ctx.campaignId,
    entityType: "session",
    archivedAt: null,
    $or: [{ "profile.sessionNumber": sessionNumber }, { titleKey: normalizeTitleKey(sessionTitle(sessionNumber)) }]
  })
    .lean<VaultPageLean>()
    .exec();
}

async function highestSessionNumber(ctx: VaultContext) {
  const latest = await VaultPage.findOne({
    campaignId: ctx.campaignId,
    entityType: "session",
    archivedAt: null,
    "profile.sessionNumber": { $type: "number" }
  })
    .sort({ "profile.sessionNumber": -1 })
    .select({ profile: 1 })
    .lean<Pick<VaultPageLean, "profile">>()
    .exec();

  return Number((latest?.profile as SessionProfile | undefined)?.sessionNumber ?? 0);
}

/**
 * Creates "Session N" from the session template with a planned profile. An explicit number is
 * idempotent (the existing page is returned); without one the next free number is used.
 */
export async function createSessionNote(ctx: VaultContext, body: unknown) {
  const input = readBodyObject(body ?? {});
  const explicit =
    input.sessionNumber === undefined ? null : readInteger(input.sessionNumber, "sessionNumber", { min: 1, max: 9999 });
  const subtitle = input.title === undefined ? "" : readString(input.title, "title", { max: 200 });
  const folderId = parseOptionalObjectId(input.folderId, "folderId");

  for (let attempt = 0; attempt < AUTO_NUMBER_ATTEMPTS; attempt += 1) {
    const sessionNumber = explicit ?? (await highestSessionNumber(ctx)) + 1 + attempt;
    const existing = await findSessionByNumber(ctx, sessionNumber);

    if (existing) {
      if (explicit === null) {
        continue;
      }

      return { page: toPageView(existing), created: false };
    }

    try {
      const page = await createPage(ctx, {
        title: sessionTitle(sessionNumber),
        entityType: "session",
        folderId: folderId?.toString() ?? null,
        useTemplate: true,
        profile: { sessionNumber, status: "planned", ...(subtitle ? { title: subtitle } : {}) }
      });

      return { page, created: true };
    } catch (error) {
      const taken =
        isDuplicateKeyError(error) || (error instanceof AppError && error.code === "VAULT_TITLE_CONFLICT");

      // A concurrent request took the number first.
      if (taken && explicit === null) {
        continue;
      }

      const winner = taken ? await findSessionByNumber(ctx, sessionNumber) : null;

      if (winner) {
        return { page: toPageView(winner), created: false };
      }

      throw error;
    }
  }

  throw new AppError("Could not allocate a session number. Try again.", 409, "VAULT_TITLE_CONFLICT");
}

function isResolved(page: VaultPageLean) {
  const status = (page.properties as Record<string, unknown>)?.status;
  const profileStatus = (page.profile as Record<string, unknown>)?.status;

  return (
    (page.properties as Record<string, unknown>)?.resolved === true ||
    [status, profileStatus].some((value) => typeof value === "string" && RESOLVED_STATUSES.has(value.trim().toLowerCase()))
  );
}

const snippet = (content: string) => content.replace(/\s+/g, " ").trim().slice(0, 240);

export type SessionPrepContext = Awaited<ReturnType<typeof getSessionPrepContext>>;

/** Read-only aggregation for preparing a session; nothing is written and no AI is involved. */
export async function getSessionPrepContext(ctx: VaultContext, pageId: Types.ObjectId) {
  const page = await getPage(ctx, pageId);

  if (page.entityType !== "session") {
    throw invalidInput("The page is not a session page.", "pageId", "VAULT_NOT_A_SESSION");
  }

  const { content: _content, properties: _properties, profile: storedProfile, ...sessionSummary } = page;
  const profile = storedProfile as SessionProfile;
  const live = { campaignId: ctx.campaignId, archivedAt: null };

  const previous = profile.sessionNumber
    ? await VaultPage.findOne({ ...live, entityType: "session", "profile.sessionNumber": { $lt: profile.sessionNumber } })
        .sort({ "profile.sessionNumber": -1 })
        .lean<VaultPageLean>()
        .exec()
    : null;
  const previousProfile = previous ? sessionOf(previous) : null;

  const quests = (
    await VaultPage.find({ ...live, entityType: "quest" })
      .sort({ updatedAt: -1 })
      .limit(QUESTS_MAX * 2)
      .lean<VaultPageLean[]>()
      .exec()
  )
    .filter((quest) => !isResolved(quest))
    .slice(0, QUESTS_MAX)
    .map((quest) => ({ ...toPageSummary(quest), snippet: snippet(quest.content) }));

  const hookPages = (
    await VaultPage.find({ ...live, tags: "hook" })
      .sort({ updatedAt: -1 })
      .limit(HOOK_PAGES_MAX * 2)
      .lean<VaultPageLean[]>()
      .exec()
  )
    .filter((hook) => !isResolved(hook))
    .slice(0, HOOK_PAGES_MAX);
  const unresolvedHooks = [
    ...(previous
      ? (previousProfile?.debrief?.hookUpdates ?? []).map((text) => ({
          source: "debrief" as const,
          text,
          pageId: previous._id.toString(),
          title: previous.title
        }))
      : []),
    ...hookPages.map((hook) => ({
      source: "page" as const,
      text: snippet(hook.content) || hook.title,
      pageId: hook._id.toString(),
      title: hook.title
    }))
  ];

  const linked = await VaultLink.find({
    campaignId: ctx.campaignId,
    sourcePageId: pageId,
    targetPageId: { $ne: null }
  })
    .select({ targetPageId: 1 })
    .lean<Array<{ targetPageId: Types.ObjectId }>>()
    .exec();
  const linkedIds = new Set(linked.map((link) => link.targetPageId.toString()));
  const plannedIds = new Set(profile.npcsLikelyToAppear ?? []);
  const npcPages = await VaultPage.find({
    ...live,
    entityType: "npc",
    _id: { $in: [...new Set([...linkedIds, ...plannedIds])].map((id) => new Types.ObjectId(id)) }
  })
    .limit(NPCS_MAX)
    .lean<VaultPageLean[]>()
    .exec();

  return {
    session: { ...sessionSummary, profile },
    previousSession: previous
      ? {
          pageId: previous._id.toString(),
          title: previous.title,
          sessionNumber: previousProfile?.sessionNumber ?? null,
          status: previousProfile?.status ?? null,
          recap: previousProfile?.recap ?? "",
          debrief: previousProfile?.debrief ?? null
        }
      : null,
    activeQuests: quests,
    unresolvedHooks,
    npcs: npcPages.map((npc) => {
      const npcProfile = npc.profile as Record<string, unknown>;

      return {
        ...toPageSummary(npc),
        via: linkedIds.has(npc._id.toString()) ? (plannedIds.has(npc._id.toString()) ? "both" : "link") : "profile",
        status: typeof npcProfile.status === "string" ? npcProfile.status : "",
        occupation: typeof npcProfile.occupation === "string" ? npcProfile.occupation : "",
        currentLocation: typeof npcProfile.currentLocation === "string" ? npcProfile.currentLocation : "",
        motivations: typeof npcProfile.motivations === "string" ? npcProfile.motivations.slice(0, 300) : ""
      };
    })
  };
}
