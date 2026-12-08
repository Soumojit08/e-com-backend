import express from "express";
import { cancelOrder } from "../controllers/order/cancelOrder.controller.js";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import prisma from "../lib/prisma.js";
import { invalidateCatalogCache } from "../lib/catalogCache.js";
import { adminOrders, receiveCodPayment, updateOrderStatus } from "../controllers/order/adminOrders.controller.js";
import controllers from "../controllers/index.controller.js";
import requireAuth from "../middlewares/requireAuth.js";
import requireAdmin from "../middlewares/requireAdmin.js";
import { getProductSuggestions, getTopPurchasedProduct } from "../controllers/data/get/getProductData.controller.js";
import { adminAnalytics } from "../controllers/order/adminAnalytics.controller.js";

const router = express.Router();
const uploadDirectory = path.resolve(process.cwd(), "public", "uploads");

fs.mkdirSync(uploadDirectory, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) =>
      callback(null, uploadDirectory),
    filename: (_req, file, callback) => {
      const extension = path.extname(file.originalname).toLowerCase();
      callback(null, `${randomUUID()}${extension}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    if (!file.mimetype.startsWith("image/")) {
      callback(new Error("Only image files are allowed"));
      return;
    }
    callback(null, true);
  },
});

router.get("/data-health", (req, res) => {
  res.send("data route is healthy");
});

// Get products from db
router.get("/get-product", controllers.GetProductData);
router.get("/get-product/top-purchased", getTopPurchasedProduct);
router.get("/get-product/suggestions", getProductSuggestions);
//get products with id
router.get("/get-product/:id", controllers.GetProductById);

//post product
router.post(
  "/add-product",
  requireAuth,
  requireAdmin,
  upload.single("image"),
  controllers.AddProduct,
);

router.get("/admin/orders", requireAuth, requireAdmin, adminOrders);
router.get("/admin/analytics", requireAuth, requireAdmin, adminAnalytics);
router.patch("/admin/orders/:orderId/status", requireAuth, requireAdmin, updateOrderStatus);
router.patch("/admin/orders/:orderId/payment-received", requireAuth, requireAdmin, receiveCodPayment);

const adminProducts = express.Router();
router.use("/admin/products", requireAuth, requireAdmin, adminProducts);

const sortableFields = new Set(["id", "name", "category", "price", "rating_count"]);

adminProducts.get("/categories", async (_req, res, next) => {
  try {
    const categories = await prisma.products.groupBy({
      by: ["category"],
      where: { archived: false, category: { not: null } },
      orderBy: { category: "asc" },
    });
    res.json(categories.map(({ category }) => category).filter((category) => category.trim()));
  } catch (error) {
    next(error);
  }
});

adminProducts.get("/", async (req, res, next) => {
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 1000000) {
    return res.status(400).json({ msg: "Invalid page" });
  }
  const { sort = "id", direction = "desc", search = "", category = "" } = req.query;
  if (typeof search !== "string" || typeof category !== "string") {
    return res.status(400).json({ msg: "Invalid product filters" });
  }
  if (!sortableFields.has(sort) || !["asc", "desc"].includes(direction)) {
    return res.status(400).json({ msg: "Invalid product sort" });
  }
  const orderBy = sort === "id"
    ? [{ id: direction }]
    : [{ [sort]: { sort: direction, nulls: "last" } }, { id: "desc" }];
  try {
    const where = { archived: false };
    if (category) where.category = category;
    if (search.trim()) {
      const contains = search.trim().replace(/[\\%_]/g, "\\$&");
      where.OR = ["name", "brand"].map((field) => ({ [field]: { contains, mode: "insensitive" } }));
    }
    const [products, total] = await prisma.$transaction([
      prisma.products.findMany({ where, orderBy, skip: (page - 1) * 20, take: 20 }),
      prisma.products.count({ where }),
    ]);
    res.json({ products, total });
  } catch (error) {
    next(error);
  }
});

adminProducts.param("id", (req, res, next, id) => {
  if (!/^\d+$/.test(id) || Number(id) < 1 || Number(id) > 2147483647) {
    return res.status(400).json({ msg: "Invalid product ID" });
  }
  next();
});
adminProducts.put("/:id", upload.single("image"), controllers.AddProduct);
adminProducts.delete("/:id", async (req, res, next) => {
  const productId = Number(req.params.id);
  try {
    await prisma.$transaction([
      prisma.products.update({ where: { id: productId }, data: { archived: true } }),
      prisma.cartItem.deleteMany({ where: { productId } }),
      prisma.wishListItem.deleteMany({ where: { productId } }),
    ]);
    await invalidateCatalogCache();
    res.sendStatus(204);
  } catch (error) {
    if (error.code === "P2025") return res.status(404).json({ msg: "Product not found" });
    next(error);
  }
});

// cart routes
router.get("/cart", requireAuth, controllers.GetCartData);
router.post("/cart/items", requireAuth, controllers.AddToCart);
router.patch("/cart/items/:productId", requireAuth, controllers.UpdateCartItem);
router.delete("/cart/items/:productId", requireAuth, controllers.RemoveCartItem);

// address routes
router.get("/addresses", requireAuth, controllers.GetUserAddresses);
router.post("/addresses", requireAuth, controllers.SaveUserAddress);

// payment routes
router.post("/create-order", requireAuth, controllers.CreateRazorpayOrder);
router.post("/verify-payment", requireAuth, controllers.VerifyRazorpayPayment);
router.post("/orders", requireAuth, controllers.PlaceOrder);
router.get("/orders", requireAuth, controllers.GetOrders);
router.patch("/orders/:orderId/cancel", requireAuth, cancelOrder);

//wishlist routes

//Get
router.get("/wishlist", requireAuth, controllers.GetWishlistData);

//Post (add item)
router.post("/wishlist/items", requireAuth, controllers.AddToWishlist);

//Delete (remove item)
router.delete(
  "/wishlist/items/:productId",
  requireAuth,
  controllers.RemoveWishlistItem,
);

export default router;
