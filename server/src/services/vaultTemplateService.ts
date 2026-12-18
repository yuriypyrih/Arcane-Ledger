import { VaultPage, type VaultPageLean } from "../models/VaultPage.js";
import { normalizeTitleKey } from "../utils/vaultMarkdown.js";
import { createPage, isDuplicateKeyError } from "./vaultPageService.js";
import { toPageView } from "./vaultSerializers.js";
import { VAULT_TEMPLATES } from "./vaultTemplates.js";
import {
  invalidInput,
  parseOptionalObjectId,
  readBodyObject,
  type VaultContext
} from "./vaultValidation.js";

export function listTemplates() {
  return { items: Object.values(VAULT_TEMPLATES) };
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function readDate(value: unknown) {
  if (value === undefined) {
    return new Date().toISOString().slice(0, 10);
  }

  const date = typeof value === "string" ? value : "";
  const parsed = new Date(`${date}T00:00:00.000Z`);

  if (!DATE_PATTERN.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw invalidInput("date must be a real calendar date as YYYY-MM-DD.", "date");
  }

  return date;
}

/** Returns the daily note for a date, creating it from the daily template on first request. */
export async function getOrCreateDailyNote(ctx: VaultContext, body: unknown) {
  const input = readBodyObject(body ?? {});
  const date = readDate(input.date);
  const find = () =>
    VaultPage.findOne({
      campaignId: ctx.campaignId,
      titleKey: normalizeTitleKey(date),
      archivedAt: null,
      entityType: "daily"
    })
      .lean<VaultPageLean>()
      .exec();
  const existing = await find();

  if (existing) {
    return { page: toPageView(existing), created: false };
  }

  try {
    const page = await createPage(ctx, {
      title: date,
      entityType: "daily",
      folderId: parseOptionalObjectId(input.folderId, "folderId"),
      useTemplate: true,
      properties: { date }
    });

    return { page, created: true };
  } catch (error) {
    // A concurrent request created it first; both callers get the same page.
    const winner = isDuplicateKeyErrorLike(error) ? await find() : null;

    if (winner) {
      return { page: toPageView(winner), created: false };
    }

    throw error;
  }
}

function isDuplicateKeyErrorLike(error: unknown) {
  return (
    isDuplicateKeyError(error) ||
    (typeof error === "object" && error !== null && "code" in error && error.code === "VAULT_TITLE_CONFLICT")
  );
}
