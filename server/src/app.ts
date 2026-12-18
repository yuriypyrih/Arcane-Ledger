import cors from "cors";
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import { createCorsOptions } from "./config/cors.js";
import { getAppConfig } from "./config/env.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { notFoundHandler } from "./middleware/notFoundHandler.js";
import { requestLogger } from "./middleware/requestLogger.js";
import { apiRouter } from "./routes/index.js";
import { setupSentryExpressErrorHandler } from "./sentry.js";

const VAULT_IMPORT_BODY_LIMIT = "12mb";

export function createApp() {
  const app = express();
  const config = getAppConfig();

  app.set("trust proxy", config.trustProxyHops > 0 ? config.trustProxyHops : false);
  app.use(requestLogger);
  app.use(helmet());
  app.use(cors(createCorsOptions(config.corsAllowedOrigins, config.nodeEnv)));
  app.use(cookieParser());
  // Vault import carries whole markdown files, so those two routes accept a larger body. This parser
  // runs first and marks the body as read, which makes the global 5 MB parser below skip it.
  app.use("/api/v1/campaigns/:campaignId/vault/import", express.json({ limit: VAULT_IMPORT_BODY_LIMIT }));
  app.use(express.json({ limit: "5mb" }));
  app.use("/api/v1", apiRouter);
  setupSentryExpressErrorHandler(app);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
