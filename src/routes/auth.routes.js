import express from "express";
import { getAuth } from "@clerk/express";
import requireAuth from "../middlewares/requireAuth.js";
import requireAdmin from "../middlewares/requireAdmin.js";

const router = express.Router();

router.get("/admin-access", requireAuth, requireAdmin, (_req, res) => {
  res.set("Cache-Control", "no-store").status(204).end();
});

// to test auth returns userId
router.get("/test", (req, res) => {
  const { userId, isAuthenticated } = getAuth(req);

  if (!isAuthenticated) {
    return res.status(401).json({
      success: false,
      msg: "User is not authorized",
    });
  }

  return res.status(200).json({
    success: true,
    msg: "User Authorized",
    userId,
  });
});
export default router;
