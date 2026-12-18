import { Router } from "express";
import { administrationRoutes } from "./administrationRoutes.js";
import { analyticsRoutes } from "./analyticsRoutes.js";
import { authRoutes } from "./authRoutes.js";
import { campaignRoutes } from "./campaignRoutes.js";
import { characterRoutes } from "./characterRoutes.js";
import { customBestiaryRoutes } from "./customBestiaryRoutes.js";
import { customItemRoutes } from "./customItemRoutes.js";
import { customSpellRoutes } from "./customSpellRoutes.js";
import { encounterTemplateRoutes } from "./encounterTemplateRoutes.js";
import { gameSessionRoutes } from "./gameSessionRoutes.js";
import { healthRoutes } from "./healthRoutes.js";
import { itemRoutes } from "./itemRoutes.js";
import { monsterRoutes } from "./monsterRoutes.js";
import { partyGroupRoutes } from "./partyGroupRoutes.js";
import { supportRoutes } from "./supportRoutes.js";
import { vaultRoutes } from "./vaultRoutes.js";

const apiRouter = Router();

apiRouter.use("/administration", administrationRoutes);
apiRouter.use("/analytics", analyticsRoutes);
apiRouter.use("/auth", authRoutes);
apiRouter.use("/campaigns/:campaignId/vault", vaultRoutes);
apiRouter.use("/campaigns", campaignRoutes);
apiRouter.use("/characters", characterRoutes);
apiRouter.use("/custom-bestiary", customBestiaryRoutes);
apiRouter.use("/custom-items", customItemRoutes);
apiRouter.use("/custom-spells", customSpellRoutes);
apiRouter.use("/encounter-templates", encounterTemplateRoutes);
apiRouter.use("/game-sessions", gameSessionRoutes);
apiRouter.use("/health", healthRoutes);
apiRouter.use("/items", itemRoutes);
apiRouter.use("/monsters", monsterRoutes);
apiRouter.use("/party-groups", partyGroupRoutes);
apiRouter.use("/support", supportRoutes);

export { apiRouter };
