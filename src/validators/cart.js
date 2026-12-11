import { positiveId, positiveInteger } from "../lib/validation.js";

export const cartProductPath = ({ params }) => ({
  productId: positiveId(params.productId, "El producto"),
});

export const setCartQuantity = ({ params, body }) => ({
  productId: positiveId(params.productId, "El producto"),
  quantity: positiveInteger(body.quantity, "La cantidad"),
});
