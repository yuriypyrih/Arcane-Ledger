import { afterAll, beforeAll, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { GameSession } from "../src/models/GameSession";
import { createPartyCampaign } from "./support/campaigns";
import { startTestDatabase } from "./support/database";
import { createTestUser, testPassword } from "./support/users";

vi.mock("../src/services/authEmailService", () => ({
  sendAuthEmail: vi.fn(async () => undefined)
}));

const app = createApp();
const gm = request.agent(app);
const playerOne = request.agent(app);
const playerTwo = request.agent(app);
const outsider = request.agent(app);
const userIds: Record<string, string> = {};
let stop: (() => Promise<void>) | undefined;
let campaignId = "";

async function createSession(title = "Session one", scheduledAt = "2030-01-10T18:00:00.000Z") {
  const response = await gm
    .post(`/api/v1/campaigns/${campaignId}/sessions`)
    .send({ title, scheduledAt })
    .expect(201);

  return response.body.session as { id: string; revision: number };
}

const sessionsPath = () => `/api/v1/campaigns/${campaignId}/sessions`;

beforeAll(async () => {
  stop = await startTestDatabase();
  await GameSession.init();

  const agents = { gm, playerOne, playerTwo, outsider };

  for (const [name, agent] of Object.entries(agents)) {
    const email = `sessions-${name}@example.test`;
    const user = await createTestUser(email);
    userIds[name] = user.id;
    await agent.post("/api/v1/auth/login").send({ email, password: testPassword }).expect(200);
  }

  campaignId = await createPartyCampaign(gm, [playerOne, playerTwo]);
});

afterAll(async () => {
  await stop?.();
});

it("hides sessions from outsiders and GM routes from players", async () => {
  await outsider.get(sessionsPath()).expect(404);
  await outsider
    .post(sessionsPath())
    .send({ title: "Nope", scheduledAt: "2030-01-10T18:00:00.000Z" })
    .expect(404);

  const rejected = await playerOne
    .post(sessionsPath())
    .send({ title: "Nope", scheduledAt: "2030-01-10T18:00:00.000Z" })
    .expect(403);
  expect(rejected.body.error.code).toBe("CAMPAIGN_OWNER_REQUIRED");

  await playerOne.get(sessionsPath()).expect(200);
});

it("sends players only their own answer, totals, and a recap after the session ends", async () => {
  const session = await createSession("Privacy session");
  const path = `${sessionsPath()}/${session.id}`;

  await playerOne.put(`${path}/availability`).send({ answer: "yes" }).expect(200);
  const second = await playerTwo.put(`${path}/availability`).send({ answer: "no" }).expect(200);

  expect(second.body.session.availability).toEqual({
    totals: { yes: 1, maybe: 0, no: 1 },
    own: "no"
  });
  expect(JSON.stringify(second.body)).not.toContain(userIds.playerOne);
  expect(second.body.session.attendance).toBeUndefined();

  const gmView = await gm.get(path).expect(200);
  expect(gmView.body.session.availability.answers).toHaveLength(2);
  expect(gmView.body.session.availability.answers.map((entry: { answer: string }) => entry.answer).sort())
    .toEqual(["no", "yes"]);

  await gm.post(`${path}/start`).expect(200);
  await gm.patch(path).send({ revision: 2, recap: "The party met the dragon." }).expect(200);

  const liveView = await playerOne.get(path).expect(200);
  expect(liveView.body.session.recap).toBeNull();

  await gm.post(`${path}/end`).expect(200);
  const endedView = await playerOne.get(path).expect(200);
  expect(endedView.body.session.recap).toBe("The party met the dragon.");
  expect(endedView.body.session.attended).toBe(true);
  expect((await playerTwo.get(path).expect(200)).body.session.attended).toBe(false);
});

it("applies a reschedule at once, clears availability, and rejects a stale revision", async () => {
  const session = await createSession("Reschedule session", "2030-02-01T18:00:00.000Z");
  const path = `${sessionsPath()}/${session.id}`;

  await playerOne.put(`${path}/availability`).send({ answer: "yes" }).expect(200);

  const rescheduled = await gm
    .patch(path)
    .send({ revision: session.revision, scheduledAt: "2030-02-08T18:00:00.000Z" })
    .expect(200);
  expect(rescheduled.body.session.scheduledAt).toBe("2030-02-08T18:00:00.000Z");
  expect(rescheduled.body.session.availability.totals).toEqual({ yes: 0, maybe: 0, no: 0 });

  const stale = await gm.patch(path).send({ revision: session.revision, title: "Late edit" }).expect(409);
  expect(stale.body.error.code).toBe("SESSION_REVISION_CONFLICT");
});

it("enforces one live session, blocks cancelling a live one, and freezes ended sessions", async () => {
  const first = await createSession("Live one", "2030-03-01T18:00:00.000Z");
  const second = await createSession("Live two", "2030-03-08T18:00:00.000Z");

  await gm.post(`${sessionsPath()}/${first.id}/start`).expect(200);
  await gm.post(`${sessionsPath()}/${first.id}/start`).expect(200);

  const blocked = await gm.post(`${sessionsPath()}/${second.id}/start`).expect(409);
  expect(blocked.body.error.code).toBe("SESSION_ALREADY_LIVE");

  await gm.post(`${sessionsPath()}/${first.id}/cancel`).expect(409);

  const ended = await gm.post(`${sessionsPath()}/${first.id}/end`).expect(200);
  await gm
    .patch(`${sessionsPath()}/${first.id}`)
    .send({ revision: ended.body.session.revision, title: "Renamed" })
    .expect(409);

  await gm.post(`${sessionsPath()}/${second.id}/cancel`).expect(200);
});

it("builds the bell from current data and keeps it private to each role", async () => {
  const session = await createSession("Bell session", "2030-03-01T18:00:00.000Z");
  const itemFor = (body: { items: Array<{ sessionId: string; kind: string }> }, kind: string) =>
    body.items.find((item) => item.sessionId === session.id && item.kind === kind);

  const before = await playerOne.get("/api/v1/sessions/bell").expect(200);
  expect(itemFor(before.body, "answer")).toBeTruthy();

  await playerOne
    .put(`${sessionsPath()}/${session.id}/availability`)
    .send({ answer: "yes" })
    .expect(200);
  const after = await playerOne.get("/api/v1/sessions/bell").expect(200);
  expect(itemFor(after.body, "answer")).toBeUndefined();

  // The GM never gets answer prompts, and outsiders see nothing at all.
  const gmBell = await gm.get("/api/v1/sessions/bell").expect(200);
  expect(itemFor(gmBell.body, "answer")).toBeUndefined();
  const outsiderBell = await outsider.get("/api/v1/sessions/bell").expect(200);
  expect(outsiderBell.body).toEqual({ count: 0, items: [] });

  await gm.post(`${sessionsPath()}/${session.id}/start`).expect(200);
  expect(itemFor((await playerOne.get("/api/v1/sessions/bell")).body, "live")).toBeTruthy();

  await gm.post(`${sessionsPath()}/${session.id}/end`).expect(200);
  expect(itemFor((await gm.get("/api/v1/sessions/bell")).body, "recap")).toBeTruthy();
  expect(itemFor((await playerOne.get("/api/v1/sessions/bell")).body, "recap")).toBeUndefined();

  // Only the GM may dismiss the recap reminder.
  await playerOne.post(`${sessionsPath()}/${session.id}/recap-reminder/dismiss`).expect(403);
  await gm.post(`${sessionsPath()}/${session.id}/recap-reminder/dismiss`).expect(200);
  expect(itemFor((await gm.get("/api/v1/sessions/bell")).body, "recap")).toBeUndefined();
});

it("lists each user's own campaigns with their role and requires sign-in for the event stream", async () => {
  const asPlayer = await playerOne.get("/api/v1/sessions/campaigns").expect(200);
  expect(asPlayer.body.campaigns).toEqual([
    expect.objectContaining({ id: campaignId, role: "player" })
  ]);

  const asGm = await gm.get("/api/v1/sessions/campaigns").expect(200);
  expect(asGm.body.campaigns[0]).toEqual(expect.objectContaining({ id: campaignId, role: "owner" }));

  expect((await outsider.get("/api/v1/sessions/campaigns").expect(200)).body.campaigns).toEqual([]);
  await request(app).get("/api/v1/sessions/events").expect(401);
});
