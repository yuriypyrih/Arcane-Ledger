import { Router } from "express";
import {
  archiveVaultPage,
  createVaultDailyNote,
  createVaultFolder,
  createVaultPage,
  createVaultPageFromBrokenLink,
  createVaultRelationship,
  deleteVaultFolder,
  deleteVaultRelationship,
  getVaultBacklinks,
  getVaultGraphData,
  getVaultOutgoingLinks,
  getVaultPage,
  getVaultRelationship,
  getVaultRevision,
  listVaultBrokenLinks,
  listVaultFolders,
  listVaultPages,
  listVaultRelationships,
  listVaultRevisions,
  listVaultTemplates,
  moveVaultPage,
  quickSwitchVaultPages,
  renameVaultPage,
  resolveVaultLink,
  restoreVaultPage,
  restoreVaultRevision,
  searchVaultPages,
  updateVaultFolder,
  updateVaultPage,
  updateVaultRelationship
} from "../controllers/vaultController.js";
import {
  commitVaultImport,
  createVaultSessionNote,
  exportVaultFiles,
  getVaultSessionPrepContext,
  previewVaultImport
} from "../controllers/vaultTransferController.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { requireVaultOwner } from "../middleware/requireVaultOwner.js";
import { vaultAiRoutes } from "./vaultAiRoutes.js";

/** Mounted at /campaigns/:campaignId/vault. Only the campaign owner (GM) may use it. */
const vaultRoutes = Router({ mergeParams: true });

vaultRoutes.use(requireAuth, requireVaultOwner);

vaultRoutes.get("/folders", listVaultFolders);
vaultRoutes.post("/folders", createVaultFolder);
vaultRoutes.patch("/folders/:folderId", updateVaultFolder);
vaultRoutes.delete("/folders/:folderId", deleteVaultFolder);

vaultRoutes.get("/pages", listVaultPages);
vaultRoutes.post("/pages", createVaultPage);
vaultRoutes.get("/pages/:pageId", getVaultPage);
vaultRoutes.patch("/pages/:pageId", updateVaultPage);
vaultRoutes.delete("/pages/:pageId", archiveVaultPage);
vaultRoutes.post("/pages/:pageId/restore", restoreVaultPage);
vaultRoutes.post("/pages/:pageId/move", moveVaultPage);
vaultRoutes.post("/pages/:pageId/rename", renameVaultPage);
vaultRoutes.get("/pages/:pageId/backlinks", getVaultBacklinks);
vaultRoutes.get("/pages/:pageId/links", getVaultOutgoingLinks);
vaultRoutes.get("/pages/:pageId/revisions", listVaultRevisions);
vaultRoutes.get("/pages/:pageId/revisions/:revision", getVaultRevision);
vaultRoutes.post("/pages/:pageId/revisions/:revision/restore", restoreVaultRevision);

vaultRoutes.get("/broken-links", listVaultBrokenLinks);
vaultRoutes.post("/broken-links/create-page", createVaultPageFromBrokenLink);
vaultRoutes.get("/resolve-link", resolveVaultLink);
vaultRoutes.get("/search", searchVaultPages);
vaultRoutes.get("/quick-switch", quickSwitchVaultPages);
vaultRoutes.get("/graph", getVaultGraphData);
vaultRoutes.get("/templates", listVaultTemplates);
vaultRoutes.post("/daily-note", createVaultDailyNote);

vaultRoutes.get("/relationships", listVaultRelationships);
vaultRoutes.post("/relationships", createVaultRelationship);
vaultRoutes.get("/relationships/:relationshipId", getVaultRelationship);
vaultRoutes.patch("/relationships/:relationshipId", updateVaultRelationship);
vaultRoutes.delete("/relationships/:relationshipId", deleteVaultRelationship);

vaultRoutes.post("/session-note", createVaultSessionNote);
vaultRoutes.get("/sessions/:pageId/prep-context", getVaultSessionPrepContext);

vaultRoutes.post("/import/preview", previewVaultImport);
vaultRoutes.post("/import/commit", commitVaultImport);
vaultRoutes.get("/export", exportVaultFiles);

vaultRoutes.use("/ai", vaultAiRoutes);

export { vaultRoutes };
