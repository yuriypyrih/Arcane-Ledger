import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { createClient } from "redis";
import { getAppConfig } from "../config/env.js";
import { getRedisClient } from "../config/redis.js";

export type RealtimeEvent = {
  id: string;
  type: string;
  topics: string[];
  occurredAt: string;
};

type RealtimeWireMessage = {
  origin: string;
  event: RealtimeEvent;
};

type RealtimeListener = (event: RealtimeEvent) => void;

const REDIS_CHANNEL = "arcane-ledger:realtime-events";
const LOCAL_EVENT_NAME = "event";
const instanceId = randomUUID();

const localEmitter = new EventEmitter();
localEmitter.setMaxListeners(0);

let subscriber: ReturnType<typeof createClient> | null = null;
let subscriberConnection: Promise<void> | null = null;

export function campaignTopic(campaignId: string) {
  return `campaign:${campaignId}`;
}

export function partyTopic(partyGroupId: string) {
  return `party:${partyGroupId}`;
}

function deliverLocalEvent(event: RealtimeEvent) {
  localEmitter.emit(LOCAL_EVENT_NAME, event);
}

function readWireMessage(message: string): RealtimeWireMessage | null {
  try {
    const parsed = JSON.parse(message) as Partial<RealtimeWireMessage>;

    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof parsed.origin !== "string" ||
      typeof parsed.event !== "object" ||
      parsed.event === null ||
      typeof parsed.event.type !== "string" ||
      !Array.isArray(parsed.event.topics)
    ) {
      return null;
    }

    return {
      origin: parsed.origin,
      event: {
        id: typeof parsed.event.id === "string" ? parsed.event.id : randomUUID(),
        type: parsed.event.type,
        topics: parsed.event.topics.filter(
          (topic): topic is string => typeof topic === "string"
        ),
        occurredAt:
          typeof parsed.event.occurredAt === "string"
            ? parsed.event.occurredAt
            : new Date().toISOString()
      }
    };
  } catch {
    return null;
  }
}

function handleIncomingMessage(message: string) {
  const wireMessage = readWireMessage(message);

  if (!wireMessage || wireMessage.origin === instanceId) {
    return;
  }

  deliverLocalEvent(wireMessage.event);
}

async function ensureSubscriber(): Promise<void> {
  if (subscriber || subscriberConnection) {
    return subscriberConnection ?? Promise.resolve();
  }

  const { redisUrl } = getAppConfig();

  if (!redisUrl) {
    return;
  }

  const client = createClient({ url: redisUrl });
  client.on("error", (error: unknown) => {
    console.warn("Realtime event subscriber error.", error);
  });

  subscriberConnection = (async () => {
    try {
      await client.connect();
      await client.subscribe(REDIS_CHANNEL, handleIncomingMessage);
      subscriber = client;
      console.log("Realtime event bus is using Redis pub/sub.");
    } catch (error) {
      console.warn(
        "Could not subscribe to Redis for realtime events. Events stay in this process.",
        error
      );
      try {
        await client.close();
      } catch {
        // Ignore cleanup errors on a failed connection.
      }
    } finally {
      subscriberConnection = null;
    }
  })();

  return subscriberConnection;
}

export async function publishRealtimeEvent(options: {
  type: string;
  topics: string[];
  id?: string;
}): Promise<RealtimeEvent> {
  const event: RealtimeEvent = {
    id: options.id ?? randomUUID(),
    type: options.type,
    topics: [...new Set(options.topics)],
    occurredAt: new Date().toISOString()
  };

  deliverLocalEvent(event);

  const redisClient = getRedisClient();

  if (redisClient?.isReady) {
    try {
      const wireMessage: RealtimeWireMessage = { origin: instanceId, event };
      await redisClient.publish(REDIS_CHANNEL, JSON.stringify(wireMessage));
    } catch (error) {
      console.warn("Could not publish a realtime event to Redis.", error);
    }
  }

  return event;
}

export function subscribeToRealtimeEvents(
  topics: string[],
  listener: RealtimeListener
): () => void {
  const topicSet = new Set(topics);

  const onEvent = (event: RealtimeEvent) => {
    if (event.topics.some((topic) => topicSet.has(topic))) {
      listener(event);
    }
  };

  localEmitter.on(LOCAL_EVENT_NAME, onEvent);
  void ensureSubscriber();

  return () => {
    localEmitter.off(LOCAL_EVENT_NAME, onEvent);
  };
}

export async function closeRealtimeEventBus(): Promise<void> {
  const activeSubscriber = subscriber;
  subscriber = null;

  if (!activeSubscriber) {
    return;
  }

  try {
    await activeSubscriber.close();
  } catch {
    // Ignore cleanup errors while shutting down.
  }
}
