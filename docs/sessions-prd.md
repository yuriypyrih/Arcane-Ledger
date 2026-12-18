# Sessions, Live Combat and Table View: Product Requirements (production build)

Status: **draft for review**. Source: the proof-of-concept on branch `feat/introduce-sessions`.
Out of scope: the GM Vault (Obsidian-style demo), which moves to its own branch, and gamification (`docs/gamification-v1-plan.md`).

How to read this document:

- **Built (PoC)**: behavior that exists on the branch today. Verified by reading the code; not exercised in a browser with two accounts (see section 11).
- **Production requirement**: what the production build must do. Items marked **[Decision]** need a product answer before build.
- **Established vs proposed**: section 3 to 8 describe established PoC behavior. Section 9 to 12 are proposals.

The older engineering handoff is `docs/game-sessions-and-live-tracker.md`. This PRD supersedes it as the product source and adds work done after it (session list, reschedule, attendance, tabs, table pictures, grouping toolbar, table layouts).

---

## 1. Summary

Arcane Ledger gains a **session layer** on top of campaigns:

1. A GM schedules **game sessions** for a campaign; players answer availability, get emailed, and join when the session goes live.
2. During a live session the GM runs a **live combat tracker**; players see a filtered live view and roll initiative from their character sheet.
3. A read-only **table view** (`/table/:partyGroupId`) shows the fight, or a GM-chosen picture, on a projector or second screen.
4. Supporting surfaces: a **Sessions page**, a notification **bell**, **attendance** tracking, **session logs**, and account/campaign notification settings.

Goal: replace the "group chat plus paper tracker" at the table with one shared, real-time source of truth for scheduling, attendance, and combat.

## 2. Users and roles

| Role | Definition (as built) | Can do |
|---|---|---|
| GM | Owner of the campaign | Create, edit, cancel, start, end sessions; propose reschedules; mark attendance; run tracker; control table view and pictures; write logs |
| Player | Any user who owns a non-deleted character in the campaign's selected party | Vote availability while a session is planned; hide sessions from own list; join live sessions; roll initiative; see player-visible tracker data |
| Outsider | Anyone else | Nothing. Receives the same 404 as a missing campaign (no existence leak) |

Group email recipients are verified-email players only; the GM is never emailed about their own sessions.

## 3. Game sessions (Built)

### 3.1 Lifecycle

`planned` → `live` → `ended`; `planned` → `cancelled`. Fields: title (2-128 chars), optional `scheduledAt`, optional duration (15-1440 min), recap/log (max 20,000 chars), linked prepared encounters, availability, attended users, hidden-by users, reschedule proposal, revision.

Rules:

- Only the GM mutates sessions. Start and end are idempotent (retry returns the unchanged session).
- One live session per campaign (database partial unique index). A second start returns 409 `GAME_SESSION_ALREADY_LIVE`.
- Cancel only from `planned`. Reschedule only from `planned`.
- Limit of 200 sessions per campaign (409 `GAME_SESSION_LIMIT_REACHED`).
- Ending a session clears the live encounter that was started during it, and broadcasts the change.

### 3.2 Availability

Players answer `yes | maybe | no` while the session is `planned` (409 afterwards). Answers update in place. The GM sees each player's answer per session on the Players tab.

### 3.3 Email

- **New session email**: sent once per scheduled time to verified players who have not opted out. The send is claimed atomically (`invitedScheduledAt`) so retries and concurrent saves cannot duplicate. A failure never fails the session write; it is captured to error monitoring.
- **Reschedule proposal email**: same recipients, respects a separate opt-out.
- Emails link to `/sessions?session=<id>`; the Sessions page scrolls to and highlights that session, even if the player had hidden it.
- Dev mode without Resend: emails are logged or written to `LOCAL_EMAIL_FILE_PATH`.

### 3.4 Reschedule proposals

GM proposes a future time with an optional note (max 500 chars). Rate limit: one proposal per session per 60 s (429 `GAME_SESSION_PROPOSAL_TOO_SOON`); withdrawing does not reset the cooldown. Changing the session time clears the proposal. Players are emailed unless opted out.

### 3.5 Attendance

- A player pressing **Join session** on a live session is recorded as attending (`$addToSet`, safe to repeat).
- The GM can correct attendance per player on a live or ended session. Only the campaign's players can be marked.
- The Players tab shows held-session count, per-player attended counts, and the last 8 sessions.

### 3.6 Session logs (recap)

- GM writes a log for an ended session. A session with no log shows a **Needs a log** tag and opens its editor by default.
- **Bell reminder**: ended sessions in the last 30 days without a log (max 10) appear for the GM, who can write the log or dismiss the reminder permanently for that session.
- Players can read "the last session's log" (most recent earlier ended session of the same campaign with a log) from the Sessions page.

## 4. Sessions page and notifications (Built)

**Sessions page** (`/sessions`): one list for the signed-in user, whether they play or run the campaign.

- Groups: **Today** (live, or planned for today), **Upcoming** (later or untimed), **Past** (ended, cancelled, or a day passed unheld). Today and upcoming sort soonest first; past most recent first.
- Row: campaign picture, title, date with relative day ("tomorrow", "in 3 days"), pills (attended, hidden), availability buttons, **Join session** when live, last-log button, hide/unhide.
- Per-player **hide** with a **Show hidden (n)** switch, remembered on the device.
- Deep link by session id.

**Notification bell** (app header/sidebar): upcoming and live sessions needing attention, plus the GM's pending logs. Offers **Dismiss all** and a per-user setting to hide the red count badge.

**Account > Campaign settings** (per user): toggles for new-session emails, reschedule-proposal emails, bell badge. Missing preference counts as on.

**Account profile**: optional avatar link (https only) and bio, shown to the GM and party.

## 5. Campaign page (Built)

Tabs, addressable by URL (`?tab=` and `&session=`): **Play, Sessions, Prep, Players, Settings**. Keyboard navigable tablist.

- **Play**: open the live encounter tracker, table view link, table picture control.
- **Sessions**: month calendar, create/edit session, linked prepared encounters, **Start**, **Start combat: <encounter>**, **End session**, log editor.
- **Prep**: prepared encounters and creature builder.
- **Players**: party selection, avatars, bios, availability per session, attendance grid, propose/withdraw reschedule.
- **Settings**: campaign name and picture link; player visibility defaults for creature data.

Campaign picture is an https link shown on the campaign page, list, and Sessions page.

## 6. Live combat tracker (Built)

### 6.1 GM tracker

- Initiative values with auto-sort; roll for creatures.
- **Packs**: adjacent creatures with the same `groupId` share one initiative and one turn slot. Group mode toolbar: tick creatures, **Group selected**, **Ungroup**, **Group same type** (packs every set of identical creatures). Leaving initiative leaves the pack; a pack reduced to one dissolves.
- Server-decided turn controls: next, previous, skip, delay, undo (undo valid only while the revision still matches the last turn action). Turns are slot-aware.
- Quick damage buttons; creature pictures by https link; editing resistances, immunities, vulnerabilities and condition immunities from predefined lists.
- Encounter **Reset** and **Hard reset**.
- Saves are compare-and-set on `revision` (409 `LIVE_ENCOUNTER_REVISION_CONFLICT`); client drops the stale edit and reloads; debounced 500 ms.

### 6.2 Player participation

- Roll-for-initiative popup on the character sheet. The first value applies immediately. Any later value becomes `pendingInitiative` and needs **GM approval** (approve/deny on the GM card).
- Live party panel; characters in a party sync within about 1.5 s.
- Players see only player-visible data: GM-set creature pictures always; resistances/immunities only when the GM enables them (per entry or by default).

### 6.3 Creature types

Creatures that share `typeGroupId` follow one definition (stat block, max HP, picture, description, visibility, type, duration); per-creature fields stay individual (id, name, current/temp HP, death saves). Duplicating creates a numbered linked copy ("Goblin 1, 2, 3"). Editing one member copies only changed fields to siblings. **Make independent** detaches; **Link same monsters** links older copies. Clients cannot set `typeGroupId`. Scope is per encounter by decision.

## 7. Table view (Built)

Route `/table/:partyGroupId`, read-only, live via SSE, for a projector or a player's second screen.

- **Layouts** (picked in a switcher, stored per device, overridable with `?view=`):

| Mode | Name | Idea |
|---|---|---|
| classic | Classic | Card grid |
| 1 | Spotlight | Who acts now, and who is next |
| 2 | Two sides | Party against foes |
| 3 | Arcane circle | The turn wheel |
| 4 | Battle line | Classic cards, foes against the party |

- Shows current round, turn order badges, HP bar and tone, AC, passive perception, temp HP, conditions/immunities/resistances/vulnerabilities (only if player-visible), packs drawn as one box, GM pictures with no-referrer image loading and a fallback icon.
- Full-screen toggle; app header hidden in full screen; "Leave table view".
- Screen-reader live region announces the round and active turn.
- Fit-to-screen scaling for layouts 1 to 4.

### 7.1 Table pictures (GM-controlled)

- The GM shows a picture (NPC portrait or handout, optional caption up to 120 chars) over the table view; it stays until hidden. It works with or without a running fight.
- Source: one of 5 built-in SVG portraits (innkeeper, wizard, knight, rogue, dragon) at fixed `/pictures/*` paths, or an https link.
- Library of up to 30 saved link pictures per campaign (title 1-80 chars), re-showable and removable.
- Changes broadcast as `table-picture.updated`.
- Owner-only mutations.

## 8. Platform behavior (Built)

- **Realtime**: Server-Sent Events, one `EventSource` per browser tab shared by all hooks. Event types: `game-session.updated|started|ended`, `live-encounter.updated`, `party-member.updated`, `encounter-creature.updated`, `table-picture.updated`. Events are hints only; clients refetch on any event and on reconnect. The stream tolerates inaccessible entries and fails only if none are accessible.
- **Event bus**: in-process, single server instance by decision.
- **Image links**: https only, validated server-side (`externalImageUrl`); loaded by the viewer's browser with `referrerPolicy="no-referrer"`.
- **Preferences added**: `emailNewSession`, `emailReschedule`, `notificationBadge` (user); `avatarUrl`, `bio` (user); `imageUrl` (campaign).

### 8.1 HTTP surface

`/api/v1/game-sessions`:

| Method and path | Who | Purpose |
|---|---|---|
| `GET /?campaignId=` | member | List sessions of a campaign |
| `POST /` | GM | Create |
| `GET /mine` | player | Own sessions (upcoming or all) |
| `GET /events` | member | SSE stream (repeatable `campaignId`, `partyGroupId`) |
| `GET /campaign-status` | GM | Player roster, answers, attendance |
| `GET /pending-logs` | GM | Ended sessions missing a log |
| `GET\|PATCH /:id` | member / GM | Read / edit |
| `POST /:id/cancel\|start\|end` | GM | Lifecycle |
| `PUT /:id/availability` | player | Vote |
| `PUT /:id/hidden` | player | Hide or unhide |
| `POST /:id/attend` | player | Join (records attendance) |
| `PUT /:id/attendance` | GM | Correct attendance |
| `POST /:id/dismiss-log-reminder` | GM | Dismiss reminder |
| `GET /:id/previous-log` | member | Last session's log |
| `POST\|DELETE /:id/propose-reschedule` | GM | Propose / withdraw |

Campaign: `PUT|DELETE /campaigns/:id/table-picture`, `POST /campaigns/:id/table-pictures`, `DELETE /campaigns/:id/table-pictures/:pictureId`, `POST /campaigns/:id/live-encounter/turn`. Party: `PATCH /party-groups/:id/live-encounter/initiative`, plus `link-creature-types` endpoints.

---

## 9. Production requirements (proposed)

### 9.1 Must-fix before production

| # | Requirement | Why |
|---|---|---|
| P1 | **Decide and enforce recap/availability privacy** **[Decision]**. Today the API returns the recap and every player's availability to all party members; only the UI hides recaps. Either strip `recap` for players or make logs player-readable by design. | Data exposure in the API, not only the UI |
| P2 | **Shared realtime transport** if more than one server instance is planned (Mongo change streams or Redis pub/sub). | In-process bus drops events across instances |
| P3 | **Browser and two-account verification** of every journey in section 10 as automated e2e. | PoC was never run end to end |
| P4 | **Server-side rate limits** for session mutations, SSE connections per user, and table-picture writes (only reschedule has a cooldown today). | Abuse and cost control |
| P5 | **Remote image policy** **[Decision]**: keep arbitrary https links (viewer IP is exposed to the host) or proxy/upload images. | Privacy of viewers |
| P6 | **Email deliverability**: configure the sending provider, handle bounces, and add an unsubscribe path that maps to the existing opt-outs. | Only a mocked sender was exercised |
| P7 | **Session times in the user's time zone**. Emails currently render UTC; day grouping uses the device clock. | Wrong "today" and unclear invites |

### 9.2 Product gaps to decide

- **[Decision]** Who may see attendance: GM only (current API for the roster) or party-visible?
- **[Decision]** Should a player see the GM's picture library, or only the picture currently shown?
- **[Decision]** Should a "your turn" cue be shown on the player's own device (not only the table view)?
- **[Decision]** Should players get a roll prompt when they are not on their character sheet (today they only see it there)?
- **[Decision]** Recurring sessions (weekly games), or one-off only?
- **[Decision]** Should the player-side initiative roll honor class-feature advantage (today: d20 plus sheet bonus)?

### 9.3 Candidate follow-ups (not started)

Conditions and a defeated state on tracker cards; aria-live turn announcements; a GM show/hide control per table-view card; Discord notifications (availability is keyed by user id so a notifier can be added); picture upload with moderation; validation of resistance text against real damage types.

## 10. Acceptance criteria (for the production build)

1. GM creates a session with a time; a verified player receives one email with a working link; a retry or edit to the same time sends no second email.
2. Player opens the link, sees the session highlighted, votes; the GM sees the vote on the Players tab within 2 s without refresh.
3. GM starts the session; a second account sees **Join session**; pressing it records attendance; the GM can untick it.
4. A second live session in the same campaign is rejected with 409; double-clicking Start does not error.
5. GM starts combat from a linked encounter; a player rolls initiative from the sheet and appears in order. A second roll produces an approval request, and the value changes only after approval.
6. Changing HP or AC on the sheet updates the GM tracker and `/table/:id` within about 2 s.
7. A creature's resistances are hidden from players until the GM reveals them, in the tracker payload and on the table view.
8. GM packs three goblins; one turn slot is used; next/previous/undo behave per slot; the table view draws one box.
9. Two GM tabs editing the tracker: the stale edit is dropped and the tab reloads without silent overwrite.
10. GM shows a built-in portrait and then a link picture on the table view; hiding it restores the fight; an `http:` link is rejected.
11. Ending the session clears its encounter for all viewers and adds a **Needs a log** reminder to the GM bell; writing or dismissing clears it.
12. An outsider and a non-GM player cannot call GM-only endpoints (403/404) and cannot read another campaign's stream.
13. Opt-outs (`emailNewSession`, `emailReschedule`) suppress the matching email.

## 11. Verification status

| Area | Status |
|---|---|
| Server unit/HTTP tests | `game-sessions-http`, `live-encounter-turn`, `creature-types-http` exist |
| App rule tests | `live-encounter-initiative`, `encounter-creature-copies` exist |
| Newer work (attendance, reschedule, campaign-status, pending logs, table pictures, grouping toolbar, table layouts) | **No dedicated tests found.** Test additions need explicit approval per `AGENTS.md`. |
| Browser / two-account run | **Not done** |
| Email with a real provider, Google sign-in | **Not done** |
| Full lint, type, build run for the current uncommitted state | **Not re-run for this document** |

## 12. Approvals and risks

Analysis is complete for this draft; **approval is not complete**.

| Item | Required approver |
|---|---|
| New endpoints, SSE channel, rate limits, third-party image links, Google sign-in | Security |
| Emailing users, storing availability and attendance, avatar/bio, player-visible creature data, any cross-border email provider | Privacy / Legal |
| Whether data-protection regulation applies to attendance and profile data | Verification required (Legal); this document makes no compliance conclusion |
| Product decisions marked **[Decision]** | Product owner |

Open risks carried from the PoC: stale tab can overwrite a sibling creature field it changed; GM-supplied image hosts see viewer IPs; availability is visible to other players in the session list; the single-instance event bus.

## 13. Out of scope

GM Vault and its AI features; gamification (XP, marketplace); Discord integration; recurring sessions; mobile native apps.

## 14. Code map

Server: `models/GameSession.ts`, `services/gameSessionService.ts`, `gameSessionInviteService.ts`, `campaignEventBus.ts`, `campaignTablePictureService.ts`, `campaignMembershipService.ts`, `liveEncounter*`, `creatureTypeGroups.ts`; controllers and routes of the same names.

App: `pages/SessionsPage/`, `components/SessionNotificationsBell/`, `components/PlayerSessionsPanel/`, `pages/DmToolsPage/` (`CampaignDetailPage`, `CampaignSessionsSection`, `CampaignPlayersTab`, `CampaignSettingsTab`, `CampaignLiveEncounterTracker*`, `LiveEncounterGroupToolbar`, `TablePicturePicker`), `pages/TableDisplayPage/` (+ `views/`), `lib/campaignEventStream.ts`, `pages/AuthPages/AccountCampaignSettings.tsx`, `AccountProfileSection.tsx`.
