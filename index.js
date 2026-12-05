import express from "express";
import cron from "node-cron";
import prisma from "./src/lib/prisma.js";
import { advanceOrders } from "./src/controllers/order/fulfillment.js";
import dotenv from "dotenv";
import figlet from "figlet";
import { clerkMiddleware } from "@clerk/express";
import cors from "cors";
import path from "node:path";

dotenv.config();

import dataRoutes from "./src/routes/data.route.js";
import adminUsers from "./src/routes/adminUsers.routes.js";
import authRoutes from "./src/routes/auth.routes.js";
import webHookRoutes from "./src/routes/webhooks.routes.js";

const app = express();
const frontendOrigin = new URL(process.env.FRONTEND_URL || "https://snoplex.vercel.app").origin;
const browserOrigins = [frontendOrigin];
if (process.env.NODE_ENV === "development" || process.env.npm_lifecycle_event === "dev") {
  browserOrigins.push("http://localhost:5173", "http://127.0.0.1:5173");
}

//Middlewares
app.use(cors({ origin: browserOrigins }));
app.use(clerkMiddleware({ authorizedParties: browserOrigins }));
app.use("/api/webhooks", webHookRoutes);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use("/uploads", express.static(path.resolve(process.cwd(), "public", "uploads")));

//Routes
app.use("/api", dataRoutes);
app.use("/api/admin/users", adminUsers);
app.use("/api/auth", authRoutes);

const PORT = process.env.PORT || 4000;

//Running the server
app.listen(PORT, async () => {
  const deliveryJob = cron.schedule("* * * * *", async () => {
    try {
      await advanceOrders(prisma);
    } catch (error) {
      console.error("Could not update delivery statuses", error);
    }
  }, { noOverlap: true });
  void deliveryJob.execute();
  const text = await figlet.text("Server is running at : " + PORT);
  console.log(text);
});
