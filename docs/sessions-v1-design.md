# Sessions, Live Combat and Table View: v1 design

Status: **agreed for build**. Branch: `feat/sessions-v1`, created from `main`.
This document replaces the PoC PRD (`session.md`, from `feat/introduce-sessions`) as the source for the v1 build.
The v1 build is new code on `main`. No PoC code is copied.

## 1. Scope

In scope:

- Game sessions on a campaign: create, edit, cancel, start, end, reschedule.
- Availability answers with a privacy split.
- Attendance.
- Session recaps (logs).
- Email for new sessions and reschedule proposals, with opt-outs.
- Sessions page, notification bell, account settings.
- Live combat tie-in: start and end the existing live encounter tracker from a session, initiative request and GM approval, player "your turn" cue, global initiative roll prompt.
- Read-only table view and the GM picture control.

Out of scope: GM Vault, gamification, Discord notifications, recurring session rules, native apps.

## 2. Users and roles

- **GM**: the campaign owner (`Campaign.ownerId`). Full control.
- **Player**: a user who owns a non-deleted character in the campaign's selected party (`Campaign.selectedPartyId`).
  Membership is derived on each request, never cached and never stored on the campaign.
- **Outsider**: everyone else. Receives `404 CAMPAIGN_NOT_FOUND`, the same as a missing campaign.
- A player who calls a GM-only endpoint receives `403 CAMPAIGN_OWNER_REQUIRED`.

If the GM changes the selected party, membership changes at once.

## 3. Privacy rules (server enforced)

| Data | GM | Player |
|---|---|---|
| Session list, title, time, status | All | All sessions of the campaign |
| `recap` | All sessions | Ended sessions only |
| Availability, names | All players | Own answer only |
| Availability, totals | Yes | Yes (`yes`, `maybe`, `no` counts) |
| Attendance, roster | Yes, with correction | No |
| Own attendance | Yes | Yes (own count only) |
| Picture library | Yes | No |
| Shown table picture | Yes | Yes (current picture only) |

The API strips fields by role. The UI never receives hidden data.

## 4. Time

- Session times are stored as UTC instants (`scheduledAt: Date`).
- Each user has `timeZone` (IANA name) in `User.preferences`. Default `UTC`. The app fills it from the browser and lets the user edit it.
- Emails show the time in the reader's time zone with a zone label.
- The Sessions page groups days in the user's time zone.

## 5. Email

- Reuse the Resend sender (`sendAuthEmail`). In non-production, mail is written to the local email log, or sent to a local Mailpit inbox when `MAIL_CATCHER_URL` is set (the Docker dev stack sets it).
- Two user opt-outs, both default on: `emailNewSession`, `emailReschedule`.
- Recipients: campaign players with a verified email who did not opt out. The GM is never emailed about their own sessions.
- One invite per session per scheduled time, claimed atomically before send (`invitedScheduledAt`). A failure is captured to Sentry and never fails the session write.
- Each mail has a signed unsubscribe link for its type and a link to Account settings (`/account`).
  - The link opens a confirm page (`GET /api/v1/email-preferences/unsubscribe?token=`). The preference changes on `POST` only, because mail scanners often open links automatically.
  - The token uses a key derived from `JWT_SECRET` for this purpose, so it can never work as a login token, and a login token cannot unsubscribe anyone.
  - Links use `PUBLIC_API_URL`. It is required in production: without it session emails are not sent, so no email carries a localhost link.
- Emails are sent in the background after the session write returns, one recipient at a time. A failed recipient is captured to Sentry (no address) and does not block the others. Failed sends are not retried in v1.
- A reschedule emails players at most once per session per 60 seconds (`lastRescheduleEmailAt`). The reschedule itself always applies, so a second change inside the window sends no email and the earlier email may show a stale time. Players see the current time in the app.
- The emails link to `/campaigns/<id>/sessions`. The app (milestone 4) redirects it to `/sessions?campaign=<id>`.
- Resend handles bounces and complaints. No custom bounce store in v1.

## 6. Realtime

- Redis pub/sub, one channel (`arcane-ledger:realtime-events`) with topic tags (`campaign:<id>`, `party:<id>`).
- In-process fallback when Redis is not configured (development and tests).
- Server-Sent Events to the app: one stream per browser tab, shared by all hooks.
- Events are hints only. Clients refetch on any event and on reconnect.

## 7. Rate limits (Redis-backed)

| Action | Limit |
|---|---|
| Session create/edit/cancel/reschedule | 60 per 15 min per user |
| Availability vote, hide/unhide | 60 per 5 min per user |
| Table picture writes | 30 per min per campaign |
| Event stream connects | 30 per min per user |
| Open event streams | 5 per user |

Limits fall back to an in-memory store when Redis is absent (development only).

## 8. Pictures

- https links only. The server checks the URL format: https, length, no credentials. The server never fetches the link.
- The UI shows the host name to the GM and states that the host sees viewer IP addresses.
- Images load with `referrerPolicy="no-referrer"`.
- A saved library of up to 30 links per campaign, GM-only.
- The table view receives only the picture that is shown now.

## 9. Behavior decisions

- One-off sessions only. Optional "add one week" shortcut on create.
- Player initiative roll reuses the character sheet roll pipeline, so class-feature advantage matches the sheet.
- A player with no rolled initiative gets a global prompt on any page of the app.
- A player sees a "your turn" cue on their own device when their turn starts.
- Ending a session clears the live encounter that was started during it and broadcasts the change.
- Start and end are idempotent. One live session per campaign (database partial unique index).
- A GM reschedule applies at once (planned sessions only). It clears all availability answers and bumps `revision`. There is no pending proposal.
- GM edits (title, duration, time, recap) send the session `revision`; a stale one gets `409 SESSION_REVISION_CONFLICT`. Status changes also bump `revision`. Availability, hide and attendance writes do not.
- Status rules: `planned` can be edited, started or cancelled. `live` can only be ended (never cancelled). `ended` is final except for recap edits. `cancelled` accepts no edits.
- Initiative requests live on the live encounter tracker (`initiativeRequests`: requested, submitted, approved). A player submits the total from the sheet's own initiative roll (or types a physical-dice total), and the GM approves it. Players only ever see their own entry.
- Approved totals are recorded and listed, but they do not reorder the tracker: the tracker page owns the order and would overwrite a server-side change.
- An encounter can only be started from a live session. Ending the session clears the encounter whose prepared encounter is linked to it.
- "Your turn" is derived from the tracker's active participant, which can be in the party list or the initiative order. The tracker publishes `session.changed` on every change.
- The table view (`/table/:campaignId`) is for logged-in members only. A share link is deferred to v2 because the secret URL would become the access control.
- Picture links must be https, at most 2048 characters, with no spaces or credentials, and must use a public website name: IP addresses, `localhost`, single-label hosts and local suffixes (`.local`, `.internal`, `.lan` and similar) are rejected. The server never fetches the link, so these rules protect the people viewing it.
- Saving a link adds it to the campaign's library (30 at most, GM only). Showing a picture copies that one entry to `tablePicture`, so players only ever receive the current picture. Deleting the shown picture takes it off the table.
- The table view lists the initiative order with names, the active turn and creature health as a status label only, following the campaign's visibility settings. It never sends hit point numbers.
- Ported from `origin/feat/introduce-sessions` (milestone 6b): GM turn controls with server-side turn rules, packs that share one turn, quick damage, creature pictures, resistance/immunity editing with per-entry reveal, creature types with numbered linked copies, encounter reset, the character-sheet initiative prompt and live party panel, and a player re-roll that waits for GM approval. Not ported: GM Vault, the tabbed campaign page, the extra table layouts, the origin's own table picture feature (ours replaces it), and its sessions UI.
- That branch's event bus is an adapter onto `publishSessionChanged`, and its client hooks (`useCampaignEvents`, `usePartyEvents`) ride on the sessions event stream. Every event is a hint to refetch, so the hooks report all changes as "connected".
- A player's first initiative roll goes straight into the tracker order and closes the GM's roll request. A later roll is stored as `pendingInitiative` and the GM approves or denies it on the tracker card. This replaces milestone 5's "GM approves every roll" rule.
- The character sheet shows its own roll prompt, so the global roll prompt hides on character sheet pages.
- `/table/:id` accepts a campaign id or a party id, because the character sheet only knows its party.
- Not verified in a browser: the sheet's initiative prompt and party panel, re-roll approval on a tracker card, creature type linking in the encounter builder, and the resistance editor.
- Open review item: third-party images expose viewers' IP addresses to the image host. Privacy and Security should review this before release.
- Ending a session pre-fills attendance from the players who answered "yes" and are still in the party. The GM corrects it afterwards.

## 10. Data model (planned)

- `GameSession` collection: `campaignId`, `title`, `scheduledAt`, `durationMinutes`, `status` (`planned|live|ended|cancelled`), `recap`, `linkedEncounterIds`, `availability` (`[{userId, answer}]`), `attendedUserIds`, `hiddenByUserIds`, `invitedScheduledAt`, `recapReminderDismissedAt`, `revision`, timestamps.
- `Campaign` additions: `tablePicture` (current), `tablePictureLibrary` (max 30).
- `User.preferences` additions: `timeZone`, `emailNewSession`, `emailReschedule`.

## 11. Build milestones

1. **Server base**: Redis config and event bus, Redis-backed rate limit store and policies, campaign membership service, time zone preference. (This milestone.)
2. **Sessions**: model, service, controller, routes, lifecycle, availability, attendance, recaps. (Built: `GameSession` model, `gameSessionService`, routes under `/api/v1/campaigns/:campaignId/sessions`, server test `game-sessions-http.test.ts`. Realtime event type is a single `session.changed` hint on the campaign topic.)
3. **Email**: invite, reschedule, opt-outs, signed unsubscribe. (Built: `gameSessionEmailService`, `emailUnsubscribeTokenService`, `/api/v1/email-preferences/unsubscribe`, the `emailNewSession` and `emailReschedule` preferences, server test `game-session-emails.test.ts`.)
4. **App**: Sessions page, bell, account settings, campaign tabs.
5. **Live combat tie-in**: session start/end and tracker linkage, initiative request and approval, global roll prompt, your-turn cue.
6. **Table view and pictures**: read-only view, layouts, picture control and library.
7. **Verification**: focused server/app tests and two-account browser journeys.

Tests for the new flows are approved as part of this work (section 7 of the plan).
