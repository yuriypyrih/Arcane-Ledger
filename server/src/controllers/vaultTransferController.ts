import type { Request, Response } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import type { VaultLocals } from "../middleware/requireVaultOwner.js";
import { exportVault } from "../services/vaultExportService.js";
import { commitImport, previewImport } from "../services/vaultImportService.js";
import { createSessionNote, getSessionPrepContext } from "../services/vaultSessionService.js";
import { parseVaultObjectId } from "../services/vaultValidation.js";

type Locals = Response<unknown, VaultLocals>;

export const createVaultSessionNote = asyncHandler(async (request: Request, response: Locals) => {
  const result = await createSessionNote(response.locals.vault, request.body);

  response.status(result.created ? 201 : 200).json(result);
});

export const getVaultSessionPrepContext = asyncHandler(async (request: Request, response: Locals) => {
  response.json(
    await getSessionPrepContext(response.locals.vault, parseVaultObjectId(request.params.pageId, "pageId"))
  );
});

export const previewVaultImport = asyncHandler(async (request: Request, response: Locals) => {
  response.json(await previewImport(response.locals.vault, request.body));
});

export const commitVaultImport = asyncHandler(async (request: Request, response: Locals) => {
  response.json(await commitImport(response.locals.vault, request.body));
});

export const exportVaultFiles = asyncHandler(async (request: Request, response: Locals) => {
  response.json(await exportVault(response.locals.vault, request.query as Record<string, unknown>));
});
