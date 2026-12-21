import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { GameSession } from "../src/models/GameSession";
import { User } from "../src/models/User";
import { sendAuthEmail } from "../src/services/authEmailService";
import {
  signUnsubscribeToken,
  verifyUnsubscribeToken
} from "../src/services/emailUnsubscribeTokenService";
import { signAuthToken } from "../src/services/authTokenService";
import { createPartyCampaign } from "./support/campaigns";
import { startTestDatabase } from "./support/database";
import { createTestUser, testPassword } from "./support/users";

vi.mock("../src/services/authEmailService", () => ({
  sendAuthEmail: vi.fn(async () => undefined)
}));

const sendMock = vi.mocked(sendAuthEmail);
const app = createApp();
const gm = request.agent(app);
const playerOne = request.agent(app);
const playerTwo = request.agent(app);
const emails = {
  gm: "emails-gm@example.test",
  playerOne: "emails-one@example.test",
  playerTwo: "emails-two@example.test"
};
const userIds: Record<string, string> = {};
let stop: (() => Promise<void>) | undefined;
let campaignId = "";

const sessionsPath = () => `/api/v1/campaigns/${campaignId}/sessions`;
const settle = () => new Promise((resolve) => setTimeout(resolve, 250));
const sentCalls = () => sendMock.mock.calls.map(([options]) => options);

async function setPreferences(email: string, preferences: Record<string, unknown>) {
  await User.updateOne(
    { email },
    { $set: Object.fromEntries(Object.entries(preferences).map(([key, value]) => [`preferences.${key}`, value])) }
  );
}

beforeAll(async () => {
  stop = await startTestDatabase();
  await GameSession.init();

  for (const [name, agent] of [
    ["gm", gm],
    ["playerOne", playerOne],
    ["playerTwo", playerTwo]
  ] as const) {
    const user = await createTestUser(emails[name]);
    userIds[name] = user.id;
    await agent
      .post("/api/v1/auth/login")
      .send({ email: emails[name], password: testPassword })
      .expect(200);
  }

  campaignId = await createPartyCampaign(gm, [playerOne, playerTwo]);
});

beforeEach(async () => {
  sendMock.mockClear();
  await User.updateMany(
    { email: { $in: Object.values(emails) } },
    { $set: { emailVerifiedAt: new Date() } }
  );
  await setPreferences(emails.playerOne, {
    emailNewSession: true,
    emailReschedule: true,
    timeZone: "Europe/Athens"
  });
  await setPreferences(emails.playerTwo, { emailNewSession: true, emailReschedule: true });
});

afterAll(async () => {
  await stop?.();
});

it("emails only verified, opted-in players, never the GM, in the reader's time zone", async () => {
  await setPreferences(emails.playerTwo, { emailNewSession: false });

  const created = await gm
    .post(sessionsPath())
    .send({ title: "Email session", scheduledAt: "2030-01-10T18:00:00.000Z" })
    .expect(201);

  await vi.waitFor(() => expect(sendMock).toHaveBeenCalledTimes(1));
  await settle();

  const [email] = sentCalls();
  expect(sentCalls()).toHaveLength(1);
  expect(email?.to).toBe(emails.playerOne);
  expect(email?.kind).toBe("session_invite");
  expect(email?.subject).toContain("Email session");
  expect(email?.text).toContain("20:00");
  expect(email?.text).toContain("Europe/Athens");
  expect(email?.text).toContain(`/campaigns/${campaignId}/sessions`);

  const link = /email-preferences\/unsubscribe\?token=([^\s]+)/.exec(email?.text ?? "");
  expect(verifyUnsubscribeToken(link?.[1])).toEqual({
    userId: userIds.playerOne,
    kind: "newSession"
  });

  // An unverified address is skipped even when the player did not opt out.
  sendMock.mockClear();
  await setPreferences(emails.playerTwo, { emailNewSession: true });
  await User.updateOne({ email: emails.playerTwo }, { $set: { emailVerifiedAt: null } });
  await User.updateOne({ email: emails.playerOne }, { $set: { "preferences.emailNewSession": false } });
  await gm
    .post(sessionsPath())
    .send({ title: "Second session", scheduledAt: "2030-01-11T18:00:00.000Z" })
    .expect(201);
  await settle();

  expect(sendMock).not.toHaveBeenCalled();
  expect(created.body.session.id).toBeTruthy();
});

it("emails a reschedule once per cooldown and respects its own opt-out", async () => {
  const created = await gm
    .post(sessionsPath())
    .send({ title: "Moving session", scheduledAt: "2030-02-01T18:00:00.000Z" })
    .expect(201);
  const path = `${sessionsPath()}/${created.body.session.id}`;

  await vi.waitFor(() => expect(sendMock).toHaveBeenCalled());
  await settle();
  sendMock.mockClear();

  const first = await gm
    .patch(path)
    .send({ revision: created.body.session.revision, scheduledAt: "2030-02-08T18:00:00.000Z" })
    .expect(200);

  await vi.waitFor(() => expect(sendMock).toHaveBeenCalled());
  await settle();

  const rescheduleEmails = sentCalls().filter((options) => options.kind === "session_reschedule");
  expect(rescheduleEmails.map((options) => options.to).sort()).toEqual(
    [emails.playerOne, emails.playerTwo].sort()
  );
  expect(rescheduleEmails[0]?.text).toContain("cleared");
  expect(rescheduleEmails.find((options) => options.to === emails.playerOne)?.text).toContain(
    "8 February 2030"
  );

  // A second change right away still applies but sends no new email.
  sendMock.mockClear();
  await gm
    .patch(path)
    .send({ revision: first.body.session.revision, scheduledAt: "2030-02-15T18:00:00.000Z" })
    .expect(200);
  await settle();
  expect(sendMock).not.toHaveBeenCalled();

  // After the cooldown, a player who opted out of reschedule emails gets none.
  await GameSession.updateOne({ _id: created.body.session.id }, { $set: { lastRescheduleEmailAt: null } });
  await setPreferences(emails.playerOne, { emailReschedule: false });
  const current = await gm.get(path).expect(200);
  await gm
    .patch(path)
    .send({ revision: current.body.session.revision, scheduledAt: "2030-02-22T18:00:00.000Z" })
    .expect(200);
  await vi.waitFor(() => expect(sendMock).toHaveBeenCalled());
  await settle();

  expect(sentCalls().map((options) => options.to)).toEqual([emails.playerTwo]);
});

it("unsubscribes only on POST, and unsubscribe and login tokens are not interchangeable", async () => {
  const token = signUnsubscribeToken(userIds.playerOne!, "newSession");
  const page = await request(app)
    .get("/api/v1/email-preferences/unsubscribe")
    .query({ token })
    .expect(200);

  expect(page.text).toContain("<form");
  expect((await User.findOne({ email: emails.playerOne }))?.preferences?.emailNewSession).toBe(true);

  await request(app)
    .post("/api/v1/email-preferences/unsubscribe")
    .type("form")
    .send({ token: `${token}x` })
    .expect(400);
  await request(app)
    .post("/api/v1/email-preferences/unsubscribe")
    .type("form")
    .send({ token: signAuthToken(userIds.playerOne!) })
    .expect(400);
  expect((await User.findOne({ email: emails.playerOne }))?.preferences?.emailNewSession).toBe(true);

  await request(app)
    .post("/api/v1/email-preferences/unsubscribe")
    .type("form")
    .send({ token })
    .expect(200);

  const after = await User.findOne({ email: emails.playerOne });
  expect(after?.preferences?.emailNewSession).toBe(false);
  expect(after?.preferences?.emailReschedule).toBe(true);

  await request(app)
    .get("/api/v1/auth/me")
    .set("Cookie", `arcane_ledger_session=${token}`)
    .expect(401);
});
