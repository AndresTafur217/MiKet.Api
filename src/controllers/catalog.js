import { pool } from "../db/pool.js";
import { httpError } from "../lib/errors.js";
import { inTransaction } from "../lib/transaction.js";

const productSort = {
  name: "p.name ASC",
  price_asc: "p.price ASC",
  price_desc: "p.price DESC",
  newest: "p.created_at DESC",
};

export async function listCategories(_req, res) {
  const { rows } = await pool.query(
    "SELECT id, name AS nombre, description AS descripcion, icon FROM categories WHERE active = true ORDER BY name",
  );
  res.json({ data: rows });
}

export async function createCategory(req, res) {
  const { name, description } = req.validated;
  const { rows } = await pool.query(
    "INSERT INTO categories (name, description) VALUES ($1, $2) RETURNING id, name AS nombre, description AS descripcion",
    [name, description],
  );
  res.status(201).json({ data: rows[0] });
}

export async function updateCategory(req, res) {
  const { id, name, description } = req.validated;
  const { rows } = await pool.query(
    `UPDATE categories SET name = $1, description = $2, updated_at = now()
     WHERE id = $3 AND active = true
     RETURNING id, name AS nombre, description AS descripcion`,
    [name, description, id],
  );
  if (!rows[0]) throw httpError(404, "Categoría no encontrada.");
  res.json({ data: rows[0] });
}

export async function listProducts(req, res) {
  const { page, limit, search, categoryId, minPrice, maxPrice, available, sort } = req.validated;
  const values = [];
  const where = ["p.active = true"];
  const add = (value, column, operator = "=") => {
    values.push(value);
    where.push(`${column} ${operator} $${values.length}`);
  };
  if (search) {
    values.push(search);
    where.push(`(p.name ILIKE $${values.length} OR p.description ILIKE $${values.length})`);
  }
  if (categoryId !== null) add(categoryId, "p.category_id");
  if (minPrice !== null) add(minPrice, "p.price", ">=");
  if (maxPrice !== null) add(maxPrice, "p.price", "<=");
  if (available !== null) {
    where.push(`GREATEST(0, p.stock - COALESCE(expired.quantity, 0)) ${available ? ">" : "<="} 0`);
  }
  const filters = where.join(" AND ");
  const countResult = await pool.query(
    `SELECT count(*)::int AS total FROM products p
     LEFT JOIN (
       SELECT product_id, sum(quantity_remaining)::int AS quantity
       FROM inventory_lots WHERE expiry_date < CURRENT_DATE AND quantity_remaining > 0
       GROUP BY product_id
     ) expired ON expired.product_id = p.id
     WHERE ${filters}`,
    values,
  );
  const offset = (page - 1) * limit;
  const { rows } = await pool.query(
    `SELECT p.id, p.sku AS codigo_barras, p.name AS nombre, p.description AS descripcion,
            p.price::float8 AS precio, (-p.discount_percent)::float8 AS descuento,
            GREATEST(0, p.stock - COALESCE(expired.quantity, 0)) AS stock,
            p.image_url AS imagen,
            CASE
              WHEN jsonb_array_length(p.images) > 0 THEN p.images
              WHEN p.image_url IS NOT NULL THEN jsonb_build_array(jsonb_build_object('url', p.image_url, 'alt', p.name))
              ELSE '[]'::jsonb
            END AS imagenes,
            p.specifications AS especificaciones, p.average_rating::float8 AS "valoracionPromedio",
            p.total_reviews AS "totalValoraciones", p.seller_name AS vendedor,
            p.category_id AS categoria_id,
            c.name AS categoria
     FROM products p LEFT JOIN categories c ON c.id = p.category_id
     LEFT JOIN (
       SELECT product_id, sum(quantity_remaining)::int AS quantity
       FROM inventory_lots WHERE expiry_date < CURRENT_DATE AND quantity_remaining > 0
       GROUP BY product_id
     ) expired ON expired.product_id = p.id
     WHERE ${filters} ORDER BY ${productSort[sort]}
     LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    [...values, limit, offset],
  );
  res.json({ data: rows, pagination: { page, limit, total: countResult.rows[0].total } });
}

export async function getProduct(req, res) {
  const { id } = req.validated;
  const { rows } = await pool.query(
    `SELECT p.id, p.sku AS codigo_barras, p.name AS nombre, p.description AS descripcion,
            p.price::float8 AS precio, (-p.discount_percent)::float8 AS descuento,
            GREATEST(0, p.stock - COALESCE(expired.quantity, 0)) AS stock,
            p.image_url AS imagen,
            CASE
              WHEN jsonb_array_length(p.images) > 0 THEN p.images
              WHEN p.image_url IS NOT NULL THEN jsonb_build_array(jsonb_build_object('url', p.image_url, 'alt', p.name))
              ELSE '[]'::jsonb
            END AS imagenes,
            p.specifications AS especificaciones, p.average_rating::float8 AS "valoracionPromedio",
            p.total_reviews AS "totalValoraciones", p.seller_name AS vendedor,
            p.category_id AS categoria_id,
            c.name AS categoria
     FROM products p LEFT JOIN categories c ON c.id = p.category_id
     LEFT JOIN (
       SELECT product_id, sum(quantity_remaining)::int AS quantity
       FROM inventory_lots WHERE expiry_date < CURRENT_DATE AND quantity_remaining > 0
       GROUP BY product_id
     ) expired ON expired.product_id = p.id
     WHERE p.id = $1 AND p.active = true`,
    [id],
  );
  if (!rows[0]) throw httpError(404, "Producto no encontrado.");
  res.json({ data: rows[0] });
}

export async function createProduct(req, res) {
  const { name, description, price, stock, categoryId, supplierId, sku, imageUrl } = req.validated;
  const product = await inTransaction(async (client) => {
    if (supplierId) {
      const { rows } = await client.query("SELECT id FROM suppliers WHERE id = $1 AND status = 'active'", [supplierId]);
      if (!rows[0]) throw httpError(400, "El proveedor no existe o está inactivo.");
    }
    const { rows } = await client.query(
      `INSERT INTO products (sku, name, description, price, stock, category_id, supplier_id, image_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, sku AS codigo_barras, name AS nombre, description AS descripcion,
         price::float8 AS precio, stock, category_id AS categoria_id, supplier_id`,
      [sku, name, description, price, stock, categoryId, supplierId, imageUrl],
    );
    if (stock > 0) {
      await client.query(
        `INSERT INTO inventory_movements (product_id, user_id, movement_type, quantity, notes)
         VALUES ($1, $2, 'adjustment_in', $3, 'Existencia inicial al crear producto')`,
        [rows[0].id, req.user.id, stock],
      );
    }
    return rows[0];
  });
  res.status(201).json({ data: product });
}

export async function updateProduct(req, res) {
  const { id, name, description, price, categoryId, supplierId, sku, imageUrl } = req.validated;
  if (supplierId) {
    const { rows: suppliers } = await pool.query(
      "SELECT id FROM suppliers WHERE id = $1 AND status = 'active'",
      [supplierId],
    );
    if (!suppliers[0]) throw httpError(400, "El proveedor no existe o está inactivo.");
  }
  const { rows } = await pool.query(
    `UPDATE products SET sku = $1, name = $2, description = $3, price = $4, category_id = $5,
       supplier_id = $6, image_url = $7, updated_at = now()
     WHERE id = $8 AND active = true
     RETURNING id, sku AS codigo_barras, name AS nombre, description AS descripcion,
       price::float8 AS precio, stock, category_id AS categoria_id, supplier_id`,
    [sku, name, description, price, categoryId, supplierId, imageUrl, id],
  );
  if (!rows[0]) throw httpError(404, "Producto no encontrado.");
  res.json({ data: rows[0] });
}

export async function deactivateProduct(req, res) {
  const { id } = req.validated;
  const { rowCount } = await pool.query(
    "UPDATE products SET active = false, updated_at = now() WHERE id = $1 AND active = true",
    [id],
  );
  if (!rowCount) throw httpError(404, "Producto no encontrado.");
  res.status(204).end();
}

export async function listFavorites(req, res) {
  const { rows } = await pool.query(
    `SELECT p.id, p.name AS nombre, p.price::float8 AS precio,
            GREATEST(0, p.stock - COALESCE(expired.quantity, 0)) AS stock,
            p.image_url AS imagen, p.images AS imagenes, p.specifications AS especificaciones,
            f.created_at AS guardado_en
     FROM favorites f JOIN products p ON p.id = f.product_id
     LEFT JOIN (
       SELECT product_id, sum(quantity_remaining)::int AS quantity
       FROM inventory_lots WHERE expiry_date < CURRENT_DATE AND quantity_remaining > 0
       GROUP BY product_id
     ) expired ON expired.product_id = p.id
     WHERE f.user_id = $1 AND p.active = true ORDER BY f.created_at DESC`,
    [req.user.id],
  );
  res.json({ data: rows });
}

export async function addFavorite(req, res) {
  const { id: productId } = req.validated;
  const { rowCount } = await pool.query(
    `INSERT INTO favorites (user_id, product_id)
     SELECT $1, id FROM products WHERE id = $2 AND active = true
     ON CONFLICT DO NOTHING`,
    [req.user.id, productId],
  );
  const { rows } = await pool.query(
    "SELECT id FROM products WHERE id = $1 AND active = true",
    [productId],
  );
  if (!rows[0]) throw httpError(404, "Producto no encontrado.");
  res.status(rowCount ? 201 : 200).json({ saved: true, productId });
}

export async function removeFavorite(req, res) {
  const { id: productId } = req.validated;
  await pool.query("DELETE FROM favorites WHERE user_id = $1 AND product_id = $2", [req.user.id, productId]);
  res.status(204).end();
}
