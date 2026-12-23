import {Redis} from "ioredis";

const redis = new Redis({
    host: "127.0.0.1",
    port: 6379,
    enableOfflineQueue: false,
    commandTimeout: 1000,
    retryStrategy: (times: number) => Math.min(times * 50, 2000) // biar nggak spam error 
});

redis.on("error", error => console.warn("Redis:", error.message));

export default redis;
