import { Role } from "@prisma/client";
import prisma from "../lib/prisma.js";

// Run after requireAuth, which sets req.userId from the Clerk session.
const requireAdmin = async (req, res, next) => {
  if (!req.userId) {
    return res.status(401).json({
      success: false,
      msg: "User Unauthorized",
    });
  }

  let user;
  try {
    user = await prisma.user.findUnique({
      where: { clerkId: req.userId },
      select: { role: true },
    });
  } catch (error) {
    console.error("Admin role lookup failed:", error);
    return res.status(500).json({
      success: false,
      msg: "Could not verify admin access",
    });
  }

  if (user?.role !== Role.ADMIN) {
    return res.status(403).json({
      success: false,
      msg: "Admin access required",
    });
  }

  return next();
};

export default requireAdmin;
