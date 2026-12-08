import { unlink } from "node:fs/promises";
import prisma from "../../../lib/prisma.js";
import { invalidateCatalogCache } from "../../../lib/catalogCache.js";
import { StatusCodes } from "http-status-codes";

const addProduct = async (req, res) => {
  const updating = req.params.id !== undefined;
  let saved = false;
  try {
    const { brand, category, name, price, rating_count } =
      req.body ?? {};

    const parsedPrice = Number(price);
    const parsedRating =
      rating_count === undefined || rating_count === ""
        ? null
        : Number(rating_count);

    let metadata_specs = null;
    if (req.body?.metadata_specs) {
      try {
        metadata_specs = JSON.parse(req.body.metadata_specs);
      } catch {
        return res.status(StatusCodes.BAD_REQUEST).send({
          success: false,
          msg: "metadata_specs must be valid JSON",
        });
      }
    }

    if (
      !name ||
      !category ||
      price === undefined ||
      price === null ||
      price === "" ||
      !Number.isFinite(parsedPrice) ||
      parsedPrice <= 0
    ) {
      return res.status(StatusCodes.BAD_REQUEST).json({
        success: false,
        msg: "name, category, and a valid price are required",
      });
    }

    if (
      parsedRating !== null &&
      (!Number.isInteger(parsedRating) || parsedRating < 0)
    ) {
      return res.status(StatusCodes.BAD_REQUEST).json({
        success: false,
        msg: "rating_count must be a positive integer",
      });
    }

    if (!updating && !req.file) {
      return res.status(StatusCodes.BAD_REQUEST).json({
        success: false,
        msg: "A product image is required",
      });
    }

    const data = { name, brand, category, price: parsedPrice, rating_count: parsedRating, metadata_specs };
    if (req.file) {
      data.image_url = `${req.protocol}://${req.get("host")}/uploads/${req.file.filename}`;
    }
    const product = updating
      ? await prisma.products.update({ where: { id: Number(req.params.id), archived: false }, data })
      : await prisma.products.create({ data });
    saved = true;
    await invalidateCatalogCache();
    return res.status(updating ? 200 : 201).json({
      msg: updating ? "Product updated" : "Product added to database",
      product,
    });
  } catch (error) {
    if (error.code === "P2025") return res.status(404).json({ msg: "Product no longer available" });
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).send({
      msg: "Error in creating product",
    });
    console.log(error);
  } finally {
    if (req.file && !saved) await unlink(req.file.path).catch(console.error);
  }
};

export default addProduct;
