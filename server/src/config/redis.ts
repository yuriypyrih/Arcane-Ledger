import { createClient } from "redis";
import { getAppConfig } from "./env.js";

export type RedisClient = ReturnType<typeof createClient>;

let redisClient: RedisClient | null = null;

export function getRedisClient(): RedisClient | null {
  return redisClient;
}

export async function connectToRedis(): Promise<RedisClient | null> {
  if (redisClient) {
    return redisClient;
  }

  const { redisUrl } = getAppConfig();

  if (!redisUrl) {
    console.warn(
      "REDIS_URL is not set. Rate limits and realtime events will stay in this process."
    );
    return null;
  }

  const client = createClient({ url: redisUrl });
  client.on("error", (error: unknown) => {
    console.error("Redis client error.", error);
  });

  try {
    await client.connect();
    redisClient = client;
    console.log("Connected successfully to Redis.");
    return client;
  } catch (error) {
    console.warn(
      "Could not connect to Redis. Shared rate limits and realtime events will stay in this process.",
      error
    );
    try {
      await client.close();
    } catch {
      // Ignore cleanup errors on a failed connection.
    }
    return null;
  }
}

export async function disconnectFromRedis(): Promise<void> {
  if (!redisClient) {
    return;
  }

  const client = redisClient;
  redisClient = null;

  try {
    await client.close();
  } catch {
    // Ignore cleanup errors while shutting down.
  }
}
