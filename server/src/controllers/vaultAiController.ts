import type { Request, Response } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import type { VaultLocals } from "../middleware/requireVaultOwner.js";
import { undoAiOperation } from "../services/vaultAiUndo.js";
import { getVaultAiStatus, listAiOperations, runQuickCapture } from "../services/vaultAiService.js";

type Locals = Response<unknown, VaultLocals>;

export const getVaultAiStatusHandler = asyncHandler(async (_request: Request, response: Locals) => {
  response.json(getVaultAiStatus());
});

export const quickCaptureVault = asyncHandler(async (request: Request, response: Locals) => {
  response.status(201).json(await runQuickCapture(response.locals.vault, request.body));
});

export const listVaultAiOperations = asyncHandler(async (request: Request, response: Locals) => {
  response.json(await listAiOperations(response.locals.vault, request.query as Record<string, unknown>));
});

export const undoVaultAiOperation = asyncHandler(async (request: Request, response: Locals) => {
  response.json(await undoAiOperation(response.locals.vault, request.params.operationId ?? ""));
});
