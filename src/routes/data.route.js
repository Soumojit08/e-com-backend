import express from "express";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import controllers from "../controllers/index.controller.js";
import requireAuth from "../middlewares/requireAuth.js";
import requireAdmin from "../middlewares/requireAdmin.js";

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
