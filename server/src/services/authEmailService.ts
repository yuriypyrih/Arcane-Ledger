import { Resend } from "resend";
import { promises as fs } from "fs";
import { dirname, resolve } from "path";
import { getAppConfig } from "../config/env.js";
import { AppError } from "../errors/AppError.js";
import { recordEmailSentMetric, type AnalyticsEmailKind } from "./analyticsService.js";

export type AuthEmailOptions = {
  kind?: AnalyticsEmailKind;
  to: string;
  subject: string;
  text: string;
};

function parseSender(value: string) {
  // Docker Compose can pass the value with literal outer quotes, so strip them first.
  const unquoted = value.trim().replace(/^(["'])(.*)\1$/, "$2").trim();
  const match = /^(?:"?([^"<]*?)"?\s*)?<([^>]+)>$/.exec(unquoted);
  const email = (match?.[2] ?? unquoted).trim();

  if (!/^[^\s@<>]+@[^\s@<>]+$/.test(email)) {
    return { email: "no-reply@arcane-ledger.test" };
  }

  return { email, name: match?.[1]?.trim() || undefined };
}

// Development only: a local mail catcher (Mailpit) keeps the message in a test inbox with a web
// UI. It never delivers to real addresses, so it is safe with synthetic accounts.
async function sendToLocalMailCatcher(
  config: ReturnType<typeof getAppConfig>,
  { to, subject, text }: Pick<AuthEmailOptions, "to" | "subject" | "text">
) {
  const sender = parseSender(config.resendFromEmail);
  let response: Response;

  try {
    response = await fetch(`${config.mailCatcherUrl.replace(/\/+$/, "")}/api/v1/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        From: { Email: sender.email, Name: sender.name },
        To: [{ Email: to }],
        Subject: subject,
        Text: text,
        HTML: createHtmlEmail(text)
      })
    });
  } catch {
    console.error("Local mail catcher is not reachable. Check MAIL_CATCHER_URL.");
    throw new AppError("Email could not be sent to the local mail catcher.", 502, "MAIL_CATCHER_SEND_FAILED");
  }

  if (!response.ok) {
    console.error(`Local mail catcher rejected the email (HTTP ${response.status}).`);
    throw new AppError("Email could not be sent to the local mail catcher.", 502, "MAIL_CATCHER_SEND_FAILED");
  }
}

function hasRequiredResendConfig(config: ReturnType<typeof getAppConfig>) {
  return Boolean(config.resendApiKey && config.resendFromEmail);
}

function createHtmlEmail(text: string): string {
  const escapedText = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  return `<p>${escapedText.replace(/\n/g, "<br />")}</p>`;
}

export async function sendAuthEmail({ kind = "transactional", to, subject, text }: AuthEmailOptions) {
  const config = getAppConfig();

  if (config.mailCatcherUrl && config.nodeEnv !== "production") {
    await sendToLocalMailCatcher(config, { to, subject, text });
    return;
  }

  if (config.localEmailFilePath && config.nodeEnv !== "production") {
    const timestamp = new Date().toISOString();
    const entry = [
      `\n--- ${timestamp} ---`,
      `Kind: ${kind}`,
      `To: ${to}`,
      `Subject: ${subject}`,
      text
    ].join("\n");

    const filePath = resolve(config.localEmailFilePath);
    const fileDir = dirname(filePath);

    try {
      await fs.mkdir(fileDir, { recursive: true });
      await fs.appendFile(filePath, entry);
      return;
    } catch (error) {
      console.error("Failed to write local email file:", error);
      throw new AppError("Failed to write email to local file.", 500, "LOCAL_EMAIL_WRITE_FAILED", error);
    }
  }

  if (!hasRequiredResendConfig(config)) {
    if (config.nodeEnv === "production") {
      throw new AppError("Resend email service is not configured.", 500, "RESEND_NOT_CONFIGURED");
    }

    console.info(
      [
        "Auth email skipped because Resend is not configured.",
        `To: ${to}`,
        `Subject: ${subject}`,
        text
      ].join("\n")
    );
    return;
  }

  const resend = new Resend(config.resendApiKey);
  const { error } = await resend.emails.send({
    from: config.resendFromEmail,
    to,
    subject,
    text,
    html: createHtmlEmail(text),
    replyTo: config.resendReplyTo || undefined
  });

  if (error) {
    throw new AppError("Email could not be sent.", 502, "EMAIL_SEND_FAILED", error);
  }

  await recordEmailSentMetric(kind);
}
