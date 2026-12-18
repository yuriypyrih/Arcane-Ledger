import type { Request, Response } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import type { VaultLocals } from "../middleware/requireVaultOwner.js";
import { createFolder, deleteFolder, listFolders, updateFolder } from "../services/vaultFolderService.js";
import { getVaultGraph } from "../services/vaultGraphService.js";
import {
  getBacklinks,
  listBrokenLinks,
  listOutgoingLinks,
  resolveLinkText
} from "../services/vaultLinkService.js";
import {
  archivePage,
  createPage,
  createPageFromBrokenLink,
  getPage,
  listPages,
  movePage,
  renamePage,
  restorePage,
  restorePageRevision,
  updatePage
} from "../services/vaultPageService.js";
import {
  createRelationship,
  deleteRelationship,
  getRelationship,
  listPageRelationships,
  updateRelationship
} from "../services/vaultRelationshipService.js";
import { getPageRevision, listPageRevisions } from "../services/vaultRevisionService.js";
import { quickSwitch, searchVault } from "../services/vaultSearchService.js";
import { toRevisionSummary } from "../services/vaultSerializers.js";
import { getOrCreateDailyNote, listTemplates } from "../services/vaultTemplateService.js";
import {
  invalidInput,
  parseVaultObjectId,
  readInteger,
  readQueryString
} from "../services/vaultValidation.js";

type Locals = Response<unknown, VaultLocals>;

const query = (request: Request) => request.query as Record<string, unknown>;
const pageId = (request: Request) => parseVaultObjectId(request.params.pageId, "pageId");

function revisionParam(request: Request) {
  const raw = request.params.revision ?? "";

  return readInteger(/^\d{1,9}$/.test(raw) ? Number(raw) : Number.NaN, "revision", {
    min: 1,
    max: 1_000_000_000
  });
}

export const listVaultFolders = asyncHandler(async (_request: Request, response: Locals) => {
  response.json(await listFolders(response.locals.vault));
});

export const createVaultFolder = asyncHandler(async (request: Request, response: Locals) => {
  response.status(201).json(await createFolder(response.locals.vault, request.body));
});

export const updateVaultFolder = asyncHandler(async (request: Request, response: Locals) => {
  response.json(
    await updateFolder(response.locals.vault, parseVaultObjectId(request.params.folderId, "folderId"), request.body)
  );
});

export const deleteVaultFolder = asyncHandler(async (request: Request, response: Locals) => {
  response.json(
    await deleteFolder(response.locals.vault, parseVaultObjectId(request.params.folderId, "folderId"), query(request))
  );
});

export const listVaultPages = asyncHandler(async (request: Request, response: Locals) => {
  response.json(await listPages(response.locals.vault, query(request)));
});

export const createVaultPage = asyncHandler(async (request: Request, response: Locals) => {
  response.status(201).json(await createPage(response.locals.vault, request.body));
});

export const getVaultPage = asyncHandler(async (request: Request, response: Locals) => {
  response.json(await getPage(response.locals.vault, pageId(request)));
});

export const updateVaultPage = asyncHandler(async (request: Request, response: Locals) => {
  response.json(await updatePage(response.locals.vault, pageId(request), request.body));
});

export const archiveVaultPage = asyncHandler(async (request: Request, response: Locals) => {
  response.json(await archivePage(response.locals.vault, pageId(request)));
});

export const restoreVaultPage = asyncHandler(async (request: Request, response: Locals) => {
  response.json(await restorePage(response.locals.vault, pageId(request)));
});

export const moveVaultPage = asyncHandler(async (request: Request, response: Locals) => {
  response.json(await movePage(response.locals.vault, pageId(request), request.body));
});

export const renameVaultPage = asyncHandler(async (request: Request, response: Locals) => {
  response.json(await renamePage(response.locals.vault, pageId(request), request.body));
});

export const getVaultBacklinks = asyncHandler(async (request: Request, response: Locals) => {
  const id = pageId(request);

  await getPage(response.locals.vault, id);
  response.json(await getBacklinks(response.locals.vault, id));
});

export const getVaultOutgoingLinks = asyncHandler(async (request: Request, response: Locals) => {
  const id = pageId(request);

  await getPage(response.locals.vault, id);
  response.json({ pageId: id.toString(), items: await listOutgoingLinks(response.locals.vault, id) });
});

export const listVaultRevisions = asyncHandler(async (request: Request, response: Locals) => {
  const id = pageId(request);

  await getPage(response.locals.vault, id);
  response.json(await listPageRevisions(response.locals.vault, id, query(request)));
});

export const getVaultRevision = asyncHandler(async (request: Request, response: Locals) => {
  const revision = await getPageRevision(response.locals.vault, pageId(request), revisionParam(request));

  response.json({ ...toRevisionSummary(revision), content: revision.content });
});

export const restoreVaultRevision = asyncHandler(async (request: Request, response: Locals) => {
  response.json(
    await restorePageRevision(response.locals.vault, pageId(request), revisionParam(request), request.body)
  );
});

export const listVaultBrokenLinks = asyncHandler(async (request: Request, response: Locals) => {
  response.json(await listBrokenLinks(response.locals.vault, query(request)));
});

export const createVaultPageFromBrokenLink = asyncHandler(async (request: Request, response: Locals) => {
  response.status(201).json(await createPageFromBrokenLink(response.locals.vault, request.body));
});

export const resolveVaultLink = asyncHandler(async (request: Request, response: Locals) => {
  const target = readQueryString(request.query.target, "target", 400);

  if (!target) {
    throw invalidInput("target is required.", "target");
  }

  response.json(await resolveLinkText(response.locals.vault, target));
});

export const searchVaultPages = asyncHandler(async (request: Request, response: Locals) => {
  response.json(await searchVault(response.locals.vault, query(request)));
});

export const quickSwitchVaultPages = asyncHandler(async (request: Request, response: Locals) => {
  response.json(await quickSwitch(response.locals.vault, query(request)));
});

export const getVaultGraphData = asyncHandler(async (request: Request, response: Locals) => {
  response.json(await getVaultGraph(response.locals.vault, query(request)));
});

export const listVaultTemplates = asyncHandler(async (_request: Request, response: Locals) => {
  response.json(listTemplates());
});

export const createVaultDailyNote = asyncHandler(async (request: Request, response: Locals) => {
  const result = await getOrCreateDailyNote(response.locals.vault, request.body);

  response.status(result.created ? 201 : 200).json(result);
});

export const listVaultRelationships = asyncHandler(async (request: Request, response: Locals) => {
  response.json(await listPageRelationships(response.locals.vault, query(request)));
});

export const createVaultRelationship = asyncHandler(async (request: Request, response: Locals) => {
  response.status(201).json(await createRelationship(response.locals.vault, request.body));
});

export const getVaultRelationship = asyncHandler(async (request: Request, response: Locals) => {
  response.json(
    await getRelationship(
      response.locals.vault,
      parseVaultObjectId(request.params.relationshipId, "relationshipId"),
      query(request)
    )
  );
});

export const updateVaultRelationship = asyncHandler(async (request: Request, response: Locals) => {
  response.json(
    await updateRelationship(
      response.locals.vault,
      parseVaultObjectId(request.params.relationshipId, "relationshipId"),
      request.body
    )
  );
});

export const deleteVaultRelationship = asyncHandler(async (request: Request, response: Locals) => {
  response.json(
    await deleteRelationship(
      response.locals.vault,
      parseVaultObjectId(request.params.relationshipId, "relationshipId")
    )
  );
});
