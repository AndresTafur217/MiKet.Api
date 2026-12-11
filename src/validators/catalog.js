import { httpError } from "../lib/errors.js";
import {
  imageUrl,
  nonNegativeMoney,
  optionalText,
  positiveId,
  positiveInteger,
  requiredText,
  uuid,
} from "./common.js";

const categoryId = (value) => value == null || value === "" ? null : positiveId(value, "La categoría");

export const listProducts = ({ query }) => {
  const page = positiveInteger(query.page ?? 1, "La página");
  const limit = Math.min(positiveInteger(query.limit ?? 24, "El límite"), 100);
  const minPrice = query.minPrice === undefined ? null : nonNegativeMoney(query.minPrice, "El precio mínimo");
  const maxPrice = query.maxPrice === undefined ? null : nonNegativeMoney(query.maxPrice, "El precio máximo");
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    throw httpError(400, "El precio mínimo no puede superar el precio máximo.");
  }
  if (query.available !== undefined && !["true", "false"].includes(query.available)) {
    throw httpError(400, "available debe ser true o false.");
  }
  const sort = query.sort ?? "name";
  if (!["name", "price_asc", "price_desc", "newest"].includes(sort)) {
    throw httpError(400, "El orden solicitado no es válido.");
  }
  return {
    page,
    limit,
    search: query.q == null ? null : `%${requiredText(query.q, "La búsqueda", 120)}%`,
    categoryId: categoryId(query.category),
    minPrice,
    maxPrice,
    available: query.available === undefined ? null : query.available === "true",
    sort,
  };
};

export const productId = ({ params }) => ({ id: positiveId(params.id, "El producto") });
export const favoriteProductId = ({ params }) => ({ id: positiveId(params.productId, "El producto") });
export const categoryPathId = ({ params }) => ({ id: positiveId(params.id, "La categoría") });

export const categoryBody = ({ body }) => ({
  name: requiredText(body.name, "El nombre", 100),
  description: optionalText(body.description, "La descripción", 500),
});

export const productBody = ({ body }) => ({
  name: requiredText(body.name, "El nombre", 160),
  description: optionalText(body.description, "La descripción", 2000),
  price: nonNegativeMoney(body.price, "El precio"),
  stock: body.stock === undefined ? 0 : positiveInteger(body.stock, "El stock", { allowZero: true }),
  categoryId: categoryId(body.categoryId),
  supplierId: body.supplierId == null || body.supplierId === "" ? null : uuid(String(body.supplierId), "El proveedor"),
  sku: optionalText(body.sku, "El código", 50),
  imageUrl: imageUrl(body.imageUrl),
});

export const updateProduct = ({ body, params }) => ({
  id: positiveId(params.id, "El producto"),
  ...productBody({ body }),
});
