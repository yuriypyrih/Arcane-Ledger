import { MemoryStore, type Options, type Store } from "express-rate-limit";
import { getRedisClient, type RedisClient } from "../config/redis.js";

const INCREMENT_SCRIPT = `
local hits = redis.call("INCR", KEYS[1])
if hits == 1 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
end
local ttl = redis.call("PTTL", KEYS[1])
return { hits, ttl }
`;

const DECREMENT_SCRIPT = `
local hits = tonumber(redis.call("GET", KEYS[1]) or "0")
if hits <= 0 then
  return hits
end
return redis.call("DECR", KEYS[1])
`;

export function createRedisRateLimitStore(name: string): Store {
  const prefix = `arcane-ledger:rate-limit:${name}`;
  const memoryStore = new MemoryStore();
  let windowMs = 60_000;

  function buildKey(key: string): string {
    return `${prefix}:${key}`;
  }

  async function withFallback<T>(
    redisOperation: (client: RedisClient) => Promise<T>,
    fallbackOperation: () => Promise<T> | T
  ): Promise<T> {
    const client = getRedisClient();

    if (!client || !client.isReady) {
      return fallbackOperation();
    }

    try {
      return await redisOperation(client);
    } catch (error) {
      console.warn("Redis rate limit operation failed. Using the in-memory store.", error);
      return fallbackOperation();
    }
  }

  return {
    localKeys: false,
    prefix,
    init(options: Options) {
      windowMs = options.windowMs;
      memoryStore.init(options);
    },
    get(key: string) {
      return withFallback(
        async (client) => {
          const redisKey = buildKey(key);
          const [value, ttlMs] = await Promise.all([client.get(redisKey), client.pTTL(redisKey)]);

          if (value === null) {
            return undefined;
          }

          return {
            totalHits: Number(value),
            resetTime: ttlMs > 0 ? new Date(Date.now() + ttlMs) : undefined
          };
        },
        () => memoryStore.get(key)
      );
    },
    increment(key: string) {
      return withFallback(
        async (client) => {
          const result = await client.eval(INCREMENT_SCRIPT, {
            keys: [buildKey(key)],
            arguments: [String(windowMs)]
          });

          if (!Array.isArray(result) || result.length < 2) {
            throw new Error("Unexpected Redis rate limit script response.");
          }

          const totalHits = Number(result[0]);
          const ttlMs = Number(result[1]);

          return {
            totalHits,
            resetTime: ttlMs > 0 ? new Date(Date.now() + ttlMs) : undefined
          };
        },
        () => memoryStore.increment(key)
      );
    },
    decrement(key: string) {
      return withFallback(
        async (client) => {
          await client.eval(DECREMENT_SCRIPT, { keys: [buildKey(key)] });
        },
        () => memoryStore.decrement(key)
      );
    },
    resetKey(key: string) {
      return withFallback(
        async (client) => {
          await client.del(buildKey(key));
          await memoryStore.resetKey(key);
        },
        () => memoryStore.resetKey(key)
      );
    },
    resetAll() {
      return withFallback(
        async (client) => {
          let cursor = "0";

          do {
            const reply = await client.scan(cursor, { MATCH: `${prefix}:*`, COUNT: 100 });
            cursor = String(reply.cursor);

            if (reply.keys.length > 0) {
              await client.del(reply.keys);
            }
          } while (cursor !== "0");

          await memoryStore.resetAll();
        },
        () => memoryStore.resetAll()
      );
    },
    shutdown() {
      memoryStore.shutdown();
    }
  };
}
