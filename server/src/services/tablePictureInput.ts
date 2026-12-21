import { isIP } from "node:net";
import { AppError } from "../errors/AppError.js";

const MAX_URL_LENGTH = 2048;
const MAX_TITLE_LENGTH = 80;
// Hosts that only make sense on a private network. A GM must not be able to make a
// player's browser request an address inside that player's own network.
const BLOCKED_HOST_SUFFIXES = [".local", ".localhost", ".internal", ".lan", ".home", ".corp", ".intranet"];

function invalid(message: string): never {
  throw new AppError(message, 400, "INVALID_PICTURE_URL");
}

/**
 * Checks a picture link. The server never fetches it: the browsers of the people at the table
 * load it. So the rules protect those viewers: https only, no credentials in the link, and no
 * addresses that point inside a private network.
 */
export function normalizePictureUrl(value: unknown): { url: string; host: string } {
  if (typeof value !== "string") {
    invalid("Picture link is required.");
  }

  const text = value.trim();

  if (text.length === 0 || text.length > MAX_URL_LENGTH || /\s/.test(text)) {
    invalid(`Picture link must be 1 to ${MAX_URL_LENGTH} characters with no spaces.`);
  }

  let parsed: URL;

  try {
    parsed = new URL(text);
  } catch {
    invalid("Picture link is not a valid link.");
  }

  if (parsed.protocol !== "https:") {
    invalid("Only https links are allowed.");
  }

  if (parsed.username || parsed.password) {
    invalid("Picture links cannot contain a user name or password.");
  }

  const host = parsed.hostname.toLowerCase();

  if (
    host.startsWith("[") ||
    isIP(host) !== 0 ||
    !host.includes(".") ||
    host === "localhost" ||
    BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    invalid("Picture links must use a public website name, not an address or a local host.");
  }

  return { url: parsed.toString(), host };
}

export function normalizePictureTitle(value: unknown): string {
  if (value === undefined || value === null) {
    return "";
  }

  if (typeof value !== "string") {
    invalid("Picture title must be text.");
  }

  const title = value.trim();

  if (title.length > MAX_TITLE_LENGTH) {
    throw new AppError(`Picture title must be at most ${MAX_TITLE_LENGTH} characters.`, 400, "INVALID_PICTURE_TITLE");
  }

  return title;
}

export function getPictureHost(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}
