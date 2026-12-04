import express from "express";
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

//Middlewares
app.use(cors());
app.use(clerkMiddleware());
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
  const text = await figlet.text("Server is running at : " + PORT);
  console.log(text);
});
