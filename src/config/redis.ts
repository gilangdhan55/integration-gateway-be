import {Redis} from "ioredis";

const redis = new Redis({
    host: "127.0.0.1",
    port: 6379,
    retryStrategy: (times: number) => Math.min(times * 50, 2000) // biar nggak spam error 
});

export default redis;