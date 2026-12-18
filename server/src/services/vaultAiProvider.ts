import { AppError } from "../errors/AppError.js";
import type { VaultAiConfig } from "./vaultAiConfig.js";

const REQUEST_TIMEOUT_MS = 60_000;
const RESPONSE_MAX_CHARS = 200_000;
const ANTHROPIC_DEFAULT_BASE_URL = "https://api.anthropic.com";
const OPENAI_DEFAULT_BASE_URL = "https://api.openai.com/v1";
const ANTHROPIC_VERSION = "2023-06-01";

function providerError(code: string, message: string, status = 502) {
  return new AppError(message, status, code);
}

function describeRequest(
  config: VaultAiConfig,
  system: string,
  user: string
): { url: string; headers: Record<string, string>; body: unknown } {
  if (config.provider === "anthropic") {
    return {
      url: `${config.baseUrl || ANTHROPIC_DEFAULT_BASE_URL}/v1/messages`,
      headers: { "x-api-key": config.apiKey, "anthropic-version": ANTHROPIC_VERSION },
      body: {
        model: config.model,
        max_tokens: config.maxOutputTokens,
        system,
        messages: [{ role: "user", content: user }]
      }
    };
  }

  return {
    url: `${config.baseUrl || OPENAI_DEFAULT_BASE_URL}/chat/completions`,
    headers: config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {},
    body: {
      model: config.model,
      max_tokens: config.maxOutputTokens,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user }
      ]
    }
  };
}

/** Pulls the text out of either provider's response shape; undefined when it has none. */
function extractText(config: VaultAiConfig, payload: unknown): string | undefined {
  const record = (payload ?? {}) as Record<string, unknown>;

  if (config.provider === "anthropic") {
    const blocks = Array.isArray(record.content) ? record.content : [];
    const text = blocks
      .map((block) => (block as { type?: unknown; text?: unknown }))
      .filter((block) => block.type === "text" && typeof block.text === "string")
      .map((block) => block.text as string)
      .join("");

    return text || undefined;
  }

  const choices = Array.isArray(record.choices) ? record.choices : [];
  const content = (choices[0] as { message?: { content?: unknown } } | undefined)?.message?.content;

  return typeof content === "string" && content ? content : undefined;
}

/**
 * One plain-fetch completion call. The key is only ever placed in the request header; errors carry
 * a fixed message and never the provider's response body, request, or key.
 */
export async function requestModelText(config: VaultAiConfig, system: string, user: string) {
  const request = describeRequest(config, system, user);
  let response: Response;

  try {
    response = await fetch(request.url, {
      method: "POST",
      headers: { "content-type": "application/json", ...request.headers },
      body: JSON.stringify(request.body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      redirect: "error"
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw providerError("AI_PROVIDER_TIMEOUT", "The AI provider did not answer in time.", 504);
    }

    throw providerError("AI_PROVIDER_ERROR", "The AI provider could not be reached.");
  }

  if (!response.ok) {
    throw providerError("AI_PROVIDER_ERROR", `The AI provider rejected the request (HTTP ${response.status}).`);
  }

  let payload: unknown;

  try {
    const raw = await response.text();

    if (raw.length > RESPONSE_MAX_CHARS) {
      throw new Error("too large");
    }

    payload = JSON.parse(raw);
  } catch {
    throw providerError("AI_PROVIDER_ERROR", "The AI provider returned an unreadable response.");
  }

  const text = extractText(config, payload);

  if (!text) {
    throw providerError("AI_PROVIDER_ERROR", "The AI provider returned no text.");
  }

  return text;
}
