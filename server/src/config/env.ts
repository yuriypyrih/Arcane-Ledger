import dotenv from "dotenv";
import { AppError } from "../errors/AppError.js";

let envLoaded = false;

const DATABASE_NAME = "arcane_ledger";
const DEFAULT_FRONTEND_URL = "http://localhost:5174";
const DEFAULT_PORT = 3001;
const DEFAULT_TRUST_PROXY_HOPS = 0;
const AUTH_TOKEN_MAX_AGE_SECONDS = 90 * 24 * 60 * 60;
const EMAIL_VERIFICATION_EXPIRES_MINUTES = 24 * 60;
const PASSWORD_RESET_EXPIRES_MINUTES = 10;
const AVATAR_OBJECT_KEY_PREFIX = "avatars";
const CHARACTER_IMAGE_UPLOAD_MAX_BYTES = 1024 * 1024;
const BACKGROUND_TEXTURE_OBJECT_KEY_PREFIX = "background-textures";

function loadEnv() {
  if (envLoaded) {
    return;
  }

  if (process.env.NODE_ENV !== "test") {
    dotenv.config();
  }
  envLoaded = true;
}

function parseInteger(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }

  const parsedValue = Number(value);

  if (!Number.isInteger(parsedValue) || parsedValue < 0) {
    return fallback;
  }

  return parsedValue;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (!value) {
    return fallback;
  }

  const normalizedValue = value.trim().toLowerCase();

  if (["1", "true", "yes", "on"].includes(normalizedValue)) {
    return true;
  }

  if (["0", "false", "no", "off"].includes(normalizedValue)) {
    return false;
  }

  return fallback;
}

function parseCommaSeparatedList(value: string | undefined): string[] {
  if (!value) {
    return [];
  }

  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export type AppConfig = {
  nodeEnv: string;
  port: number;
  trustProxyHops: number;
  mongodbUri: string;
  mongoUsername: string;
  mongoPassword: string;
  dbName: string;
  corsAllowedOrigins: string[];
  frontendUrl: string;
  jwtSecret: string;
  jwtExpiresInSeconds: number;
  authCookieName: string;
  authCookieSecure: boolean;
  emailVerificationTokenExpiresMinutes: number;
  passwordResetTokenExpiresMinutes: number;
  resendApiKey: string;
  resendFromEmail: string;
  resendReplyTo: string;
  localEmailFilePath: string;
  googleClientId: string;
  googleClientSecret: string;
  googleRedirectUri: string;
  characterAvatarS3Bucket: string;
  characterAvatarS3Region: string;
  characterAvatarS3PublicBaseUrl: string;
  characterAvatarS3KeyPrefix: string;
  characterAvatarUploadMaxBytes: number;
  characterBackgroundTextureS3KeyPrefix: string;
  characterBackgroundTextureUploadMaxBytes: number;
  sentryDsn: string;
  sentryEnvironment: string;
  sentryRelease: string;
  vaultAiProvider: string;
  vaultAiApiKey: string;
  vaultAiModel: string;
  vaultAiBaseUrl: string;
  vaultAiMaxContextPages: number;
  vaultAiMaxOutputTokens: number;
};

export function getAppConfig(): AppConfig {
  loadEnv();

  const nodeEnv = process.env.NODE_ENV ?? "development";
  const port = parseInteger(process.env.PORT, DEFAULT_PORT);
  const authCookieSecure = parseBoolean(process.env.AUTH_COOKIE_SECURE, nodeEnv === "production");
  const configuredAuthCookieName = process.env.AUTH_COOKIE_NAME?.trim();
  const authCookieName =
    configuredAuthCookieName ||
    (authCookieSecure ? "__Host-arcane_ledger_session" : "arcane_ledger_session");

  return {
    nodeEnv,
    port,
    trustProxyHops: parseInteger(process.env.TRUST_PROXY_HOPS, DEFAULT_TRUST_PROXY_HOPS),
    mongodbUri: process.env.MONGODB_URI ?? "",
    mongoUsername: process.env.MONGO_INITDB_ROOT_USERNAME ?? "",
    mongoPassword: process.env.MONGO_INITDB_ROOT_PASSWORD ?? "",
    dbName: DATABASE_NAME,
    corsAllowedOrigins: parseCommaSeparatedList(process.env.CORS_ALLOWED_ORIGINS),
    frontendUrl: process.env.FRONTEND_URL ?? DEFAULT_FRONTEND_URL,
    jwtSecret: process.env.JWT_SECRET ?? "",
    jwtExpiresInSeconds: AUTH_TOKEN_MAX_AGE_SECONDS,
    authCookieName,
    authCookieSecure,
    emailVerificationTokenExpiresMinutes: EMAIL_VERIFICATION_EXPIRES_MINUTES,
    passwordResetTokenExpiresMinutes: PASSWORD_RESET_EXPIRES_MINUTES,
    resendApiKey: process.env.RESEND_API_KEY ?? "",
    resendFromEmail: process.env.RESEND_FROM_EMAIL ?? "",
    resendReplyTo: process.env.RESEND_REPLY_TO ?? "",
    localEmailFilePath: process.env.LOCAL_EMAIL_FILE_PATH ?? "",
    googleClientId: process.env.GOOGLE_CLIENT_ID?.trim() ?? "",
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "",
    googleRedirectUri: process.env.GOOGLE_REDIRECT_URI?.trim() ?? "",
    characterAvatarS3Bucket: process.env.CHARACTER_AVATAR_S3_BUCKET ?? "",
    characterAvatarS3Region: process.env.CHARACTER_AVATAR_S3_REGION ?? "",
    characterAvatarS3PublicBaseUrl: process.env.CHARACTER_AVATAR_S3_PUBLIC_BASE_URL ?? "",
    characterAvatarS3KeyPrefix: AVATAR_OBJECT_KEY_PREFIX,
    characterAvatarUploadMaxBytes: CHARACTER_IMAGE_UPLOAD_MAX_BYTES,
    characterBackgroundTextureS3KeyPrefix: BACKGROUND_TEXTURE_OBJECT_KEY_PREFIX,
    characterBackgroundTextureUploadMaxBytes: CHARACTER_IMAGE_UPLOAD_MAX_BYTES,
    sentryDsn: process.env.SENTRY_DSN ?? "",
    sentryEnvironment: process.env.SENTRY_ENVIRONMENT ?? nodeEnv,
    sentryRelease: process.env.SENTRY_RELEASE ?? "",
    vaultAiProvider: process.env.VAULT_AI_PROVIDER?.trim().toLowerCase() ?? "",
    vaultAiApiKey: process.env.VAULT_AI_API_KEY?.trim() ?? "",
    vaultAiModel: process.env.VAULT_AI_MODEL?.trim() ?? "",
    vaultAiBaseUrl: process.env.VAULT_AI_BASE_URL?.trim() ?? "",
    vaultAiMaxContextPages: parseInteger(process.env.VAULT_AI_MAX_CONTEXT_PAGES, 12),
    vaultAiMaxOutputTokens: parseInteger(process.env.VAULT_AI_MAX_OUTPUT_TOKENS, 2000)
  };
}

export function requireMongoConfig() {
  const config = getAppConfig();

  if (!config.mongodbUri) {
    throw new AppError("Missing MONGODB_URI environment variable.", 500, "MISSING_MONGODB_URI");
  }

  return {
    mongodbUri: config.mongodbUri,
    mongoUsername: config.mongoUsername,
    mongoPassword: config.mongoPassword,
    dbName: config.dbName
  };
}
