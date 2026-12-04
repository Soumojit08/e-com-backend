import { getTopProducts } from "../../order/topProducts.js";
import prisma from "../../../lib/prisma.js";

export async function getTopPurchasedProduct(_req, res, next) {
  try {
    const ranking = await getTopProducts(prisma);
    const products = ranking.filter(product => !product.archived && Number(product.price) > 0);
    res.json({ data: products.map(({ id, name, category, price, image_url }) => ({
      id, name, category, price, image_url,
    })) });
  } catch (error) {
    next(error);
  }
}

const getProductData = async (req, res) => {
  try {
    const products = await prisma.products.findMany({
      take: 20,
      where: {
        archived: false,
        price: {
          not: null,
        },
      },
    });


    res.status(200).json({
      success: true,
      data: products,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch data",
    });
    console.log(err);
  }
};

export default getProductData;
