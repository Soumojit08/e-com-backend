import prisma from "../../../lib/prisma.js";
import { StatusCodes } from "http-status-codes";

const addProduct = async (req, res) => {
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

    if (!req.file) {
      return res.status(StatusCodes.BAD_REQUEST).json({
        success: false,
        msg: "A product image is required",
      });
    }

    const imageUrl = `${req.protocol}://${req.get("host")}/uploads/${req.file.filename}`;

    const productItem = await prisma.products.create({
      data: {
        brand,
        category,
        name,
        price: parsedPrice,
        rating_count: parsedRating,
        image_url: imageUrl,
        metadata_specs,
      },
    });

    res.status(StatusCodes.CREATED).send({
      msg: "Product added to database",
      product: productItem,
    });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).send({
      msg: "Error in creating product",
      error: error,
    });
    console.log(error);
  }
};

export default addProduct;
