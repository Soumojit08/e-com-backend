import express from "express";
import { clerkClient } from "@clerk/express";
import prisma from "../lib/prisma.js";
import requireAuth from "../middlewares/requireAuth.js";
import requireAdmin from "../middlewares/requireAdmin.js";

const router = express.Router();
router.use(requireAuth, requireAdmin, (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});

router.get("/", async (req, res, next) => {
  const page = Number(req.query.page ?? 1);
  if (!Number.isInteger(page) || page < 1 || page > 1000000) return res.sendStatus(400);
  try {
    const { data, totalCount } = await clerkClient.users.getUserList({
      limit: 20, offset: (page - 1) * 20, orderBy: "-created_at",
    });
    const profiles = await prisma.user.findMany({
      where: { clerkId: { in: data.map(user => user.id) } },
      select: { clerkId: true, role: true },
    });
    const roles = new Map(profiles.map(profile => [profile.clerkId, profile.role]));
    res.json({ total: totalCount, users: data.map(user => ({
      id: user.id, name: [user.firstName, user.lastName].filter(Boolean).join(" "),
      email: user.emailAddresses.find(email => email.id === user.primaryEmailAddressId)?.emailAddress,
      joined: user.createdAt, suspended: user.banned, role: roles.get(user.id) ?? null,
      manageable: roles.get(user.id) === "USER" && req.userId !== user.id,
    })) });
  } catch (error) { next(error); }
});

async function changeUser(req, res, next) {
  const id = req.params.id;
  try {
    const profile = await prisma.user.findUnique({ where: { clerkId: id }, select: { role: true } });
    if (!profile) return res.sendStatus(404);
    if (id === req.userId || profile.role !== "USER") return res.sendStatus(403);
    if (req.method === "DELETE") await clerkClient.users.deleteUser(id);
    else if (req.body?.suspended === true) await clerkClient.users.banUser(id);
    else if (req.body?.suspended === false) await clerkClient.users.unbanUser(id);
    else return res.sendStatus(400);
    res.sendStatus(204);
  } catch (error) { next(error); }
}
router.patch("/:id", changeUser);
router.delete("/:id", changeUser);
router.use((error, _req, res, _next) => {
  const status = [404, 429].includes(error.status) ? error.status : 503;
  res.status(status).json({ msg: "Account service unavailable or account changed. Refresh and try again." });
});
export default router;
