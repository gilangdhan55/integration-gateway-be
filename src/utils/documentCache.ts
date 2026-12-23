import redis from "../config/redis.js";

const TTL_SECONDS = 10 * 60;

export async function cachedDocuments<T>(key: string, load: () => Promise<T>): Promise<T> {
  console.log(redis.status)
  if (redis.status !== "ready") return load();

  const cacheKey = `integration-gateway:documents:${key}`;
  try {
    const cached = await redis.get(cacheKey);
    if (cached !== null) return JSON.parse(cached);
  } catch (error) {
    console.warn("Failed to read document cache", error);
  }

  const result = await load();
  if (result !== undefined) {
    try {
      await redis.set(cacheKey, JSON.stringify(result), "EX", TTL_SECONDS);
    } catch (error) {
      console.warn("Failed to write document cache", error);
    }
  }
  return result;
}
