import "dotenv/config";
import { createClient } from "redis";

const redisClient = createClient({
  disableOfflineQueue: true,
  username: process.env.REDIS_USERNAME,
  password: process.env.REDIS_PASSWORD,
  socket: {
    host: process.env.REDIS_HOST,
    port: Number(process.env.REDIS_PORT || 6379),
  },
});

redisClient.on("ready", () => console.info("Redis client ready"));
redisClient.on("error", (error) => console.error("Redis client error", error.code || error.message));

export default redisClient;
