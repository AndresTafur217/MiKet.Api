import { pool } from "../db/pool.js";
import { httpError } from "../lib/errors.js";
import { inTransaction } from "../lib/transaction.js";

export async function getCart(req, res) {
  const { rows } = await pool.query(
    `SELECT ci.product_id AS "productId", ci.quantity, p.name AS nombre,
            p.price::float8 AS precio,
            CASE WHEN p.active THEN GREATEST(0, p.stock - COALESCE(e.quantity, 0)) ELSE 0 END AS stock,
            p.image_url AS imagen, ci.updated_at AS actualizado,
            (p.active AND ci.quantity <= GREATEST(0, p.stock - COALESCE(e.quantity, 0))) AS disponible
     FROM shopping_cart_items ci
     LEFT JOIN products p ON p.id = ci.product_id
     LEFT JOIN (
       SELECT product_id, sum(quantity_remaining)::int AS quantity
       FROM inventory_lots WHERE expiry_date < CURRENT_DATE AND quantity_remaining > 0
       GROUP BY product_id
     ) e ON e.product_id = ci.product_id
     WHERE ci.user_id = $1 ORDER BY ci.updated_at DESC`,
    [req.user.id],
  );
  const total = rows.reduce((sum, item) => sum + (item.disponible ? item.precio * item.quantity : 0), 0);
  res.json({ data: rows, total: Math.round(total * 100) / 100 });
}

export async function setCartItem(req, res) {
  const { productId, quantity } = req.validated;
  const item = await inTransaction(async (client) => {
    const { rows: products } = await client.query(
      `SELECT id, name, stock, price FROM products
       WHERE id = $1 AND active = true FOR UPDATE`,
      [productId],
    );
    const product = products[0];
    if (!product) throw httpError(404, "Producto no encontrado o inactivo.");
    const { rows: expired } = await client.query(
      `SELECT COALESCE(sum(quantity_remaining), 0)::int AS quantity
       FROM inventory_lots
       WHERE product_id = $1 AND expiry_date < CURRENT_DATE AND quantity_remaining > 0`,
      [productId],
    );
    const stock = Math.max(0, product.stock - expired[0].quantity);
    if (quantity > stock) throw httpError(409, `Cantidad superior al stock disponible de ${product.name}.`);
    const { rows } = await client.query(
      `INSERT INTO shopping_cart_items (user_id, product_id, quantity)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, product_id)
       DO UPDATE SET quantity = EXCLUDED.quantity, updated_at = now()
       RETURNING user_id, product_id AS "productId", quantity, updated_at AS actualizado`,
      [req.user.id, productId, quantity],
    );
    return rows[0];
  });
  res.json({ data: item });
}

export async function removeCartItem(req, res) {
  const { productId } = req.validated;
  await pool.query(
    "DELETE FROM shopping_cart_items WHERE user_id = $1 AND product_id = $2",
    [req.user.id, productId],
  );
  res.status(204).end();
}

export async function clearCart(req, res) {
  await pool.query("DELETE FROM shopping_cart_items WHERE user_id = $1", [req.user.id]);
  res.status(204).end();
}
