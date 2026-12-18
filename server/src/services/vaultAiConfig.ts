import { AppError } from "../errors/AppError.js";
import { getAppConfig } from "../config/env.js";

export const VAULT_AI_PROVIDERS = ["anthropic", "openai-compatible"] as const;
export type VaultAiProvider = (typeof VAULT_AI_PROVIDERS)[number];

const CONTEXT_PAGES_MAX = 30;
const OUTPUT_TOKENS_MAX = 8000;
const OUTPUT_TOKENS_MIN = 200;

export type VaultAiConfig = {
  provider: VaultAiProvider;
  apiKey: string;
  model: string;
  baseUrl: string;
  maxContextPages: number;
  maxOutputTokens: number;
};

function isHttpUrl(value: string) {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

/**
 * Reads the AI settings from the environment; null means the feature is disabled. A provider
 * needs a model; Anthropic and the default OpenAI endpoint also need a key (a self-hosted
 * openai-compatible server named by VAULT_AI_BASE_URL may run without one).
 */
export function readVaultAiConfig(): VaultAiConfig | null {
  const config = getAppConfig();
  const provider = (VAULT_AI_PROVIDERS as readonly string[]).includes(config.vaultAiProvider)
    ? (config.vaultAiProvider as VaultAiProvider)
    : null;

  if (!provider || !config.vaultAiModel) {
    return null;
  }

  if (config.vaultAiBaseUrl && !isHttpUrl(config.vaultAiBaseUrl)) {
    return null;
  }

  if (!config.vaultAiApiKey && (provider === "anthropic" || !config.vaultAiBaseUrl)) {
    return null;
  }

  return {
    provider,
    apiKey: config.vaultAiApiKey,
    model: config.vaultAiModel,
    baseUrl: config.vaultAiBaseUrl.replace(/\/+$/, ""),
    maxContextPages: Math.min(Math.max(config.vaultAiMaxContextPages, 1), CONTEXT_PAGES_MAX),
    maxOutputTokens: Math.min(Math.max(config.vaultAiMaxOutputTokens, OUTPUT_TOKENS_MIN), OUTPUT_TOKENS_MAX)
  };
}

export function requireVaultAiConfig(): VaultAiConfig {
  const config = readVaultAiConfig();

  if (!config) {
    throw new AppError(
      "AI assistance is not configured on this server. Set the VAULT_AI_* environment variables to enable Quick Capture.",
      503,
      "AI_NOT_CONFIGURED"
    );
  }

  return config;
}
