import type { Request, Response } from "express";
import { AppError } from "../errors/AppError.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { User } from "../models/User.js";
import {
  UNSUBSCRIBE_PREFERENCE_BY_KIND,
  verifyUnsubscribeToken,
  type UnsubscribeKind
} from "../services/emailUnsubscribeTokenService.js";

const KIND_LABELS: Record<UnsubscribeKind, string> = {
  newSession: "new session",
  reschedule: "rescheduled session"
};

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderPage(title: string, body: string) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 30rem; margin: 15vh auto; padding: 0 1rem; color: #1d1d1f; }
  button { font: inherit; padding: .6rem 1.2rem; cursor: pointer; }
</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
${body}
</body>
</html>`;
}

function sendPage(response: Response, status: number, html: string) {
  response
    .status(status)
    .set({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" })
    .send(html);
}

function readToken(source: unknown) {
  return typeof source === "object" && source !== null
    ? (source as Record<string, unknown>).token
    : undefined;
}

function sendInvalidLinkPage(response: Response) {
  sendPage(
    response,
    400,
    renderPage(
      "This link is not valid",
      "<p>The unsubscribe link is invalid or damaged. You can change your email settings from your account page in the app.</p>"
    )
  );
}

/**
 * GET only shows a confirm button. Mail scanners often open links automatically, so the
 * preference changes on POST, never on GET.
 */
export const showUnsubscribePage = asyncHandler(async (request: Request, response: Response) => {
  try {
    const { kind } = verifyUnsubscribeToken(readToken(request.query));
    const token = String(readToken(request.query));

    sendPage(
      response,
      200,
      renderPage(
        "Unsubscribe from session emails",
        `<p>Stop emails about ${KIND_LABELS[kind]}s?</p>
<form method="post" action="/api/v1/email-preferences/unsubscribe">
<input type="hidden" name="token" value="${escapeHtml(token)}">
<button type="submit">Unsubscribe</button>
</form>`
      )
    );
  } catch (error) {
    if (error instanceof AppError && error.code === "INVALID_UNSUBSCRIBE_TOKEN") {
      sendInvalidLinkPage(response);
      return;
    }

    throw error;
  }
});

export const confirmUnsubscribe = asyncHandler(async (request: Request, response: Response) => {
  try {
    const { userId, kind } = verifyUnsubscribeToken(readToken(request.body));
    const preference = UNSUBSCRIBE_PREFERENCE_BY_KIND[kind];

    await User.updateOne({ _id: userId }, { $set: { [`preferences.${preference}`]: false } }).exec();

    sendPage(
      response,
      200,
      renderPage(
        "You are unsubscribed",
        `<p>You will no longer get emails about ${KIND_LABELS[kind]}s. You can turn them back on from your account page in the app.</p>`
      )
    );
  } catch (error) {
    if (error instanceof AppError && error.code === "INVALID_UNSUBSCRIBE_TOKEN") {
      sendInvalidLinkPage(response);
      return;
    }

    throw error;
  }
});
