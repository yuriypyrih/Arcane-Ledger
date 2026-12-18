import { randomBytes } from "node:crypto";
import { AppError } from "../errors/AppError.js";
import {
  VaultAiOperation,
  type VaultAiChange,
  type VaultAiOperationLean,
  type VaultAiOperationStatus
} from "../models/VaultAiOperation.js";
import { applyAiPlan, emptyOutcome, type ApplyOutcome } from "./vaultAiApply.js";
import { buildContextBlock } from "./vaultAiContext.js";
import { readVaultAiConfig, requireVaultAiConfig } from "./vaultAiConfig.js";
import { AiPlanError, parseAiPlan } from "./vaultAiPlan.js";
import { buildSystemPrompt, buildUserPrompt } from "./vaultAiPrompt.js";
import { requestModelText } from "./vaultAiProvider.js";
import { retrieveContextPages } from "./vaultAiRetrieval.js";
import {
  readBodyObject,
  readPagination,
  readString,
  type VaultContext
} from "./vaultValidation.js";

export const QUICK_CAPTURE_TEXT_MAX = 4000;
const PROMPT_PREVIEW_CHARS = 300;

export function getVaultAiStatus() {
  const config = readVaultAiConfig();

  return config
    ? {
        configured: true as const,
        provider: config.provider,
        model: config.model,
        maxContextPages: config.maxContextPages,
        maxOutputTokens: config.maxOutputTokens
      }
    : { configured: false as const };
}

function describe(outcome: ApplyOutcome) {
  const parts = [
    [outcome.createdPages.length, "page(s) created"],
    [outcome.updatedPages.length, "page(s) extended"],
    [outcome.relationships.length, "relationship(s) added"],
    [outcome.createdFolders.length, "folder(s) created"],
    [outcome.proposedChanges.length, "proposed change(s) not applied"]
  ]
    .filter(([count]) => (count as number) > 0)
    .map(([count, label]) => `${count} ${label}`);

  return parts.length > 0 ? parts.join(", ") : "No changes were needed.";
}

async function recordOperation(
  ctx: VaultContext,
  data: {
    prompt: string;
    status: VaultAiOperationStatus;
    summary: string;
    changes: VaultAiChange[];
    citations: Map<string, string>;
    error?: { code: string; message: string };
  }
) {
  return VaultAiOperation.create({
    campaignId: ctx.campaignId,
    ownerId: ctx.ownerId,
    prompt: data.prompt,
    status: data.status,
    summary: data.summary,
    changes: data.changes,
    citations: [...data.citations].map(([pageId, title]) => ({ pageId, title })),
    ...(data.error ? { error: data.error } : {})
  });
}

/**
 * Quick Capture: retrieve relevant pages, ask the model for a JSON plan, validate it strictly, apply
 * it through the vault services, and record an operation that can be undone. A failed provider call or
 * an invalid plan changes nothing and is recorded as a failed operation.
 */
export async function runQuickCapture(ctx: VaultContext, body: unknown) {
  const config = requireVaultAiConfig();
  const input = readBodyObject(body);
  const text = readString(input.text, "text", { max: QUICK_CAPTURE_TEXT_MAX, min: 3 });
  const nonce = randomBytes(8).toString("hex");
  const pages = await retrieveContextPages(ctx, text, config.maxContextPages);
  const context = buildContextBlock(pages, nonce);
  const outcome = emptyOutcome();
  const fail = async (error: AppError) => {
    const operation = await recordOperation(ctx, {
      prompt: text,
      status: "failed",
      summary: error.message,
      changes: outcome.changes,
      citations: outcome.citations,
      error: { code: error.code, message: error.message }
    });

    throw new AppError(error.message, error.statusCode, error.code, {
      ...(typeof error.details === "object" && error.details !== null ? error.details : {}),
      operationId: operation._id.toString()
    });
  };

  let reply: string;

  try {
    reply = await requestModelText(config, buildSystemPrompt(nonce), buildUserPrompt(text, context.text, nonce));
  } catch (error) {
    return fail(error instanceof AppError ? error : new AppError("The AI request failed.", 502, "AI_PROVIDER_ERROR"));
  }

  let plan;

  try {
    plan = parseAiPlan(reply);
  } catch (error) {
    return fail(
      new AppError(
        `The AI reply was not a valid plan, so nothing was changed. ${error instanceof AiPlanError ? error.message : ""}`.trim(),
        502,
        "AI_INVALID_PLAN"
      )
    );
  }

  try {
    await applyAiPlan(ctx, plan, text, new Set(context.included.map((page) => page.id)), outcome);
  } catch (error) {
    return fail(
      new AppError(
        "Applying the plan stopped part-way. Changes already written are recorded and can be undone.",
        500,
        "AI_APPLY_FAILED",
        { cause: error instanceof AppError ? error.code : undefined }
      )
    );
  }

  const summary = describe(outcome);
  const operation = await recordOperation(ctx, {
    prompt: text,
    status: "applied",
    summary,
    changes: outcome.changes,
    citations: outcome.citations
  });

  return {
    operationId: operation._id.toString(),
    summary,
    createdPages: outcome.createdPages,
    updatedPages: outcome.updatedPages,
    relationships: outcome.relationships,
    createdFolders: outcome.createdFolders,
    proposedChanges: outcome.proposedChanges,
    skipped: outcome.skipped,
    citations: [...outcome.citations].map(([pageId, title]) => ({ pageId, title }))
  };
}

export async function listAiOperations(ctx: VaultContext, query: Record<string, unknown>) {
  const { limit, offset } = readPagination(query, { defaultLimit: 20, maxLimit: 50 });
  const filter = { campaignId: ctx.campaignId, ownerId: ctx.ownerId };
  const [operations, total] = await Promise.all([
    VaultAiOperation.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(offset)
      .limit(limit)
      .lean<VaultAiOperationLean[]>()
      .exec(),
    VaultAiOperation.countDocuments(filter).exec()
  ]);

  return {
    items: operations.map((operation) => ({
      id: operation._id.toString(),
      status: operation.status,
      summary: operation.summary,
      prompt: operation.prompt.slice(0, PROMPT_PREVIEW_CHARS),
      changes: operation.changes.map((change) => ({
        action: change.action,
        pageId: change.pageId?.toString() ?? null,
        relationshipId: change.relationshipId?.toString() ?? null,
        folderId: change.folderId?.toString() ?? null,
        undone: change.undone
      })),
      citations: operation.citations.map((citation) => ({
        pageId: citation.pageId.toString(),
        title: citation.title
      })),
      error: operation.error ?? null,
      createdAt: operation.createdAt.toISOString()
    })),
    total,
    limit,
    offset
  };
}
