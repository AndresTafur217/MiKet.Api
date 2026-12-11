import { randomUUID } from "node:crypto";
import { pool } from "../db/pool.js";
import { inTransaction } from "../lib/transaction.js";
import { httpError } from "../lib/errors.js";

async function reconcileLotQuantities(client, productId, physicalStock) {
  const { rows: lots } = await client.query(
    `SELECT id, quantity_remaining FROM inventory_lots
     WHERE product_id = $1 AND quantity_remaining > 0
     ORDER BY COALESCE(expiry_date < CURRENT_DATE, false) DESC, expiry_date ASC NULLS LAST, entered_at
     FOR UPDATE`,
    [productId],
  );
  let excess = Math.max(0, lots.reduce((total, lot) => total + lot.quantity_remaining, 0) - physicalStock);
  for (const lot of lots) {
    if (excess === 0) break;
    const reduction = Math.min(excess, lot.quantity_remaining);
    await client.query(
      "UPDATE inventory_lots SET quantity_remaining = quantity_remaining - $1 WHERE id = $2",
      [reduction, lot.id],
    );
    excess -= reduction;
  }
}

export async function listInventory(_req, res) {
  const { rows } = await pool.query(
    `SELECT p.id, p.sku AS codigo_barras, p.name AS nombre, p.stock,
            GREATEST(0, p.stock - COALESCE(l.expired_stock, 0)) AS stock_vendible,
            COALESCE(l.expired_stock, 0) AS stock_vencido,
            p.min_stock AS stock_minimo,
            (p.stock - COALESCE(l.expired_stock, 0) <= p.min_stock) AS bajo_stock
     FROM products p
     LEFT JOIN (
       SELECT product_id, sum(quantity_remaining)::int AS expired_stock
       FROM inventory_lots WHERE expiry_date < CURRENT_DATE AND quantity_remaining > 0
       GROUP BY product_id
     ) l ON l.product_id = p.id
     WHERE p.active = true ORDER BY p.name`,
  );
  res.json({ data: rows });
}

export async function listMovements(_req, res) {
  const { rows } = await pool.query(
    `SELECT m.id, m.product_id AS producto_id, p.name AS producto, m.movement_type AS tipo,
            m.quantity AS cantidad, m.reference_id AS referencia, m.notes AS motivo, m.created_at AS fecha
     FROM inventory_movements m JOIN products p ON p.id = m.product_id
     ORDER BY m.created_at DESC LIMIT 200`,
  );
  res.json({ data: rows });
}

export async function adjustStock(req, res) {
  const { productId, quantity, reason } = req.validated;
  const data = await inTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE products SET stock = stock + $1, updated_at = now()
       WHERE id = $2 AND active = true
         AND (($1 > 0 AND stock <= 2147483647 - $1) OR ($1 < 0 AND stock >= -$1))
       RETURNING id, name, stock`,
      [quantity, productId],
    );
    if (!rows[0]) throw httpError(409, "Producto no encontrado o el ajuste excede el rango de existencias permitido.");
    await reconcileLotQuantities(client, productId, rows[0].stock);
    await client.query(
      `INSERT INTO inventory_movements (product_id, user_id, movement_type, quantity, notes)
       VALUES ($1, $2, $3, $4, $5)`,
      [productId, req.user.id, quantity > 0 ? "adjustment_in" : "adjustment_out", Math.abs(quantity), reason],
    );
    return rows[0];
  });
  res.status(201).json({ data });
}

export async function updateStockMinimum(req, res) {
  const { id, minimum } = req.validated;
  const { rows } = await pool.query(
    `UPDATE products SET min_stock = $1, updated_at = now()
     WHERE id = $2 AND active = true RETURNING id, name, stock, min_stock`,
    [minimum, id],
  );
  if (!rows[0]) throw httpError(404, "Producto no encontrado.");
  res.json({ data: rows[0] });
}

export async function listSuppliers(_req, res) {
  const { rows } = await pool.query(
    `SELECT s.id, s.tax_id AS nit, s.name AS nombre,
            s.first_name AS "firstName", s.last_name AS "lastName",
            s.email AS correo, s.phone AS telefono, s.status AS estado,
            s.created_at AS fecha_ingreso,
            COALESCE(json_agg(json_build_object('id', c.id, 'nombre', c.name))
              FILTER (WHERE c.id IS NOT NULL), '[]'::json) AS categories
     FROM suppliers s
     LEFT JOIN supplier_categories sc ON sc.supplier_id = s.id
     LEFT JOIN categories c ON c.id = sc.category_id
     GROUP BY s.id ORDER BY s.name`,
  );
  res.json({ data: rows });
}

async function replaceSupplierCategories(client, supplierId, categoryIds) {
  const { rows } = await client.query(
    "SELECT id FROM categories WHERE id = ANY($1::int[]) AND active = true",
    [categoryIds],
  );
  if (rows.length !== categoryIds.length) throw httpError(400, "Una o más categorías no existen o están inactivas.");
  await client.query("DELETE FROM supplier_categories WHERE supplier_id = $1", [supplierId]);
  for (const categoryId of categoryIds) {
    await client.query(
      "INSERT INTO supplier_categories (supplier_id, category_id) VALUES ($1, $2)",
      [supplierId, categoryId],
    );
  }
}

async function loadSupplierCategories(client, supplierId) {
  const { rows } = await client.query(
    `SELECT c.id, c.name AS nombre
     FROM supplier_categories sc JOIN categories c ON c.id = sc.category_id
     WHERE sc.supplier_id = $1 ORDER BY c.name`,
    [supplierId],
  );
  return rows;
}

export async function createSupplier(req, res) {
  const { name, firstName, lastName, taxId, email, phone, categoryIds } = req.validated;
  const supplier = await inTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO suppliers (tax_id, name, first_name, last_name, email, phone)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, tax_id AS nit, name AS nombre, first_name AS "firstName",
         last_name AS "lastName", email AS correo, phone AS telefono, status AS estado`,
      [taxId, name, firstName, lastName, email, phone],
    );
    await replaceSupplierCategories(client, rows[0].id, categoryIds);
    return { ...rows[0], categories: await loadSupplierCategories(client, rows[0].id) };
  });
  res.status(201).json({ data: supplier });
}

export async function updateSupplier(req, res) {
  const { id, name, firstName, lastName, taxId, email, phone, status, categoryIds } = req.validated;
  const supplier = await inTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE suppliers SET tax_id = $1, name = $2, first_name = $3, last_name = $4,
         email = $5, phone = $6, status = $7
       WHERE id = $8
       RETURNING id, tax_id AS nit, name AS nombre, first_name AS "firstName",
         last_name AS "lastName", email AS correo, phone AS telefono, status AS estado`,
      [taxId, name, firstName, lastName, email, phone, status, id],
    );
    if (!rows[0]) throw httpError(404, "Proveedor no encontrado.");
    await replaceSupplierCategories(client, id, categoryIds);
    return { ...rows[0], categories: await loadSupplierCategories(client, id) };
  });
  res.json({ data: supplier });
}

export async function listLots(req, res) {
  const { days, includeExpired } = req.validated;
  const { rows } = await pool.query(
    `SELECT l.id, l.lot_number AS numero_de_lote, l.expiry_date AS fecha_de_vencimiento,
            l.entered_at AS fecha_de_ingreso, l.quantity_received AS cantidad_recibida,
            l.quantity_remaining AS cantidad_disponible, p.id AS producto_id, p.name AS producto
     FROM inventory_lots l JOIN products p ON p.id = l.product_id
     WHERE l.quantity_remaining > 0
       AND ($1::boolean OR l.expiry_date IS NULL OR l.expiry_date >= CURRENT_DATE)
       AND (l.expiry_date IS NULL OR l.expiry_date <= CURRENT_DATE + $2::integer)
     ORDER BY l.expiry_date ASC NULLS LAST, p.name`,
    [includeExpired, days],
  );
  res.json({ data: rows });
}

export async function listPurchaseOrders(_req, res) {
  const { rows } = await pool.query(
    `SELECT po.id, po.status AS estado, po.total::float8 AS total, po.created_at AS fecha,
            string_agg(DISTINCT s.name, ', ' ORDER BY s.name) AS proveedores,
            count(DISTINCT poi.id)::int AS lineas,
            pp.method AS metodo_pago, pp.status AS estado_pago
     FROM purchase_orders po
     LEFT JOIN purchase_order_items poi ON poi.purchase_order_id = po.id
     LEFT JOIN suppliers s ON s.id = poi.supplier_id
     LEFT JOIN purchase_order_payments pp ON pp.purchase_order_id = po.id
     GROUP BY po.id, pp.id ORDER BY po.created_at DESC LIMIT 200`,
  );
  res.json({ data: rows });
}

export async function getPurchaseOrder(req, res) {
  const { orderId } = req.validated;
  const { rows: orders } = await pool.query(
    `SELECT po.id, po.status AS estado, po.total::float8 AS total, po.created_at AS fecha,
            pp.method AS metodo_pago, pp.status AS estado_pago,
            pp.amount::float8 AS monto_pagado
     FROM purchase_orders po
     LEFT JOIN purchase_order_payments pp ON pp.purchase_order_id = po.id
     WHERE po.id = $1`,
    [orderId],
  );
  if (!orders[0]) throw httpError(404, "Pedido de compra no encontrado.");
  const { rows: items } = await pool.query(
    `SELECT poi.id AS "purchaseOrderItemId", poi.product_id AS producto_id, p.name AS producto,
            poi.supplier_id AS proveedor_id, s.name AS proveedor,
            poi.quantity AS cantidad, poi.unit_cost::float8 AS costo_unitario,
            poi.received_quantity AS cantidad_recibida
     FROM purchase_order_items poi
     JOIN products p ON p.id = poi.product_id
     JOIN suppliers s ON s.id = poi.supplier_id
     WHERE poi.purchase_order_id = $1 ORDER BY p.name`,
    [orderId],
  );
  res.json({ data: { ...orders[0], items } });
}

export async function createPurchaseOrder(req, res) {
  const { items, paymentMethod, paymentStatus } = req.validated;
  const totalCents = items.reduce((sum, item) => sum + Math.round(item.unitCost * 100) * item.quantity, 0);
  const total = totalCents / 100;
  const order = await inTransaction(async (client) => {
    const supplierIds = [...new Set(items.map((item) => item.supplierId))].sort();
    const { rows: suppliers } = await client.query(
      "SELECT id FROM suppliers WHERE id = ANY($1::uuid[]) AND status = 'active' ORDER BY id FOR UPDATE",
      [supplierIds],
    );
    if (suppliers.length !== supplierIds.length) throw httpError(400, "Uno o más proveedores no existen o están inactivos.");
    const productIds = [...new Set(items.map((item) => item.productId))].sort((a, b) => a - b);
    const { rows: products } = await client.query(
      "SELECT id FROM products WHERE id = ANY($1::int[]) AND active = true ORDER BY id FOR UPDATE",
      [productIds],
    );
    if (products.length !== productIds.length) throw httpError(400, "Uno o más productos no están disponibles.");
    const { rows } = await client.query(
      `INSERT INTO purchase_orders (supplier_id, user_id, total)
       VALUES (NULL, $1, $2) RETURNING id, status, total::float8 AS total, created_at`,
      [req.user.id, total],
    );
    await client.query(
      `INSERT INTO purchase_order_payments (purchase_order_id, method, amount, status)
       VALUES ($1, $2, $3, $4)`,
      [rows[0].id, paymentMethod, total, paymentStatus],
    );
    for (const item of items) {
      await client.query(
        `INSERT INTO purchase_order_items (purchase_order_id, supplier_id, product_id, quantity, unit_cost)
         VALUES ($1, $2, $3, $4, $5)`,
        [rows[0].id, item.supplierId, item.productId, item.quantity, item.unitCost],
      );
    }
    return rows[0];
  });
  res.status(201).json({
    data: {
      ...order,
      items,
      payment: { method: paymentMethod, amount: total, status: paymentStatus },
    },
  });
}

export async function markPurchasePaymentPaid(req, res) {
  const { orderId } = req.validated;
  const result = await inTransaction(async (client) => {
    const { rows: orders } = await client.query(
      "SELECT id, status FROM purchase_orders WHERE id = $1 FOR UPDATE",
      [orderId],
    );
    if (!orders[0]) throw httpError(404, "Pedido de compra no encontrado.");
    if (orders[0].status === "cancelled") throw httpError(409, "No se puede pagar un pedido cancelado.");
    const { rows } = await client.query(
      `UPDATE purchase_order_payments SET status = 'paid'
       WHERE purchase_order_id = $1
       RETURNING id, purchase_order_id, method, amount::float8 AS amount, status`,
      [orderId],
    );
    if (!rows[0]) throw httpError(404, "El pedido no tiene un pago registrado.");
    return rows[0];
  });
  res.json({ data: result });
}

export async function receivePurchaseOrder(req, res) {
  const { orderId, items: requestedItems } = req.validated;
  const result = await inTransaction(async (client) => {
    const { rows: orders } = await client.query(
      "SELECT id, status FROM purchase_orders WHERE id = $1 FOR UPDATE",
      [orderId],
    );
    const order = orders[0];
    if (!order) throw httpError(404, "Pedido de compra no encontrado.");
    if (["received", "cancelled"].includes(order.status)) {
      throw httpError(409, "El pedido ya no admite recepción.");
    }
    const { rows: orderItems } = await client.query(
      `SELECT id, product_id, quantity, received_quantity
       FROM purchase_order_items WHERE purchase_order_id = $1 ORDER BY product_id FOR UPDATE`,
      [orderId],
    );
    const itemsToReceive = requestedItems || orderItems.map((item) => ({
      purchaseOrderItemId: item.id,
      quantity: item.quantity - item.received_quantity,
      expiryDate: null,
    })).filter((item) => item.quantity > 0);
    if (!itemsToReceive.length) throw httpError(409, "El pedido ya fue recibido por completo.");

    for (const item of itemsToReceive) {
      const orderItem = orderItems.find((line) => line.id === item.purchaseOrderItemId);
      if (!orderItem || item.quantity > orderItem.quantity - orderItem.received_quantity) {
        throw httpError(400, "La cantidad recibida supera lo pendiente del pedido.");
      }
      await client.query(
        "UPDATE purchase_order_items SET received_quantity = received_quantity + $1 WHERE id = $2",
        [item.quantity, orderItem.id],
      );
      const { rowCount } = await client.query(
        `UPDATE products SET stock = stock + $1, updated_at = now()
         WHERE id = $2 AND stock <= 2147483647 - $1`,
        [item.quantity, orderItem.product_id],
      );
      if (!rowCount) throw httpError(409, "La recepción supera el máximo de existencias permitido.");
      const lotNumber = `PO-${orderId.slice(0, 8)}-${orderItem.product_id}-${randomUUID().slice(0, 8)}`;
      await client.query(
        `INSERT INTO inventory_lots
         (product_id, purchase_order_item_id, lot_number, expiry_date, quantity_received, quantity_remaining)
         VALUES ($1, $2, $3, $4, $5, $5)`,
        [orderItem.product_id, orderItem.id, lotNumber, item.expiryDate, item.quantity],
      );
      await client.query(
        `INSERT INTO inventory_movements (product_id, user_id, reference_id, movement_type, quantity)
         VALUES ($1, $2, $3, 'purchase_in', $4)`,
        [orderItem.product_id, req.user.id, orderId, item.quantity],
      );
    }

    const fullyReceived = orderItems.every((line) => {
      const received = itemsToReceive.find((item) => item.purchaseOrderItemId === line.id)?.quantity || 0;
      return line.received_quantity + received === line.quantity;
    });
    const status = fullyReceived ? "received" : "partially_received";
    await client.query("UPDATE purchase_orders SET status = $1 WHERE id = $2", [status, orderId]);
    return { id: orderId, status };
  });
  res.json({ data: result });
}

export async function createInventoryAudit(req, res) {
  const { counts } = req.validated;
  const audit = await inTransaction(async (client) => {
    const productIds = counts.map((count) => count.productId).sort((a, b) => a - b);
    const { rows: products } = await client.query(
      "SELECT id, stock FROM products WHERE id = ANY($1::int[]) AND active = true ORDER BY id FOR UPDATE",
      [productIds],
    );
    if (products.length !== counts.length) throw httpError(400, "Uno o más productos no están disponibles.");
    const systemStock = new Map(products.map((product) => [product.id, product.stock]));
    const { rows: sessions } = await client.query(
      `INSERT INTO inventory_sessions (user_id, status, completed_at)
       VALUES ($1, 'completed', now()) RETURNING id, created_at`,
      [req.user.id],
    );
    const details = [];
    for (const item of counts) {
      const difference = item.stock - systemStock.get(item.productId);
      await client.query(
        `INSERT INTO inventory_counts (session_id, product_id, system_stock, counted_stock, difference)
         VALUES ($1, $2, $3, $4, $5)`,
        [sessions[0].id, item.productId, systemStock.get(item.productId), item.stock, difference],
      );
      await client.query(
        "UPDATE products SET stock = $1, updated_at = now() WHERE id = $2",
        [item.stock, item.productId],
      );
      await reconcileLotQuantities(client, item.productId, item.stock);
      if (difference !== 0) {
        await client.query(
          `INSERT INTO inventory_movements (product_id, user_id, reference_id, movement_type, quantity, notes)
           VALUES ($1, $2, $3, $4, $5, 'Ajuste por conteo físico')`,
          [
            item.productId,
            req.user.id,
            sessions[0].id,
            difference > 0 ? "adjustment_in" : "adjustment_out",
            Math.abs(difference),
          ],
        );
      }
      details.push({
        productId: item.productId,
        systemStock: systemStock.get(item.productId),
        stock: item.stock,
        difference,
      });
    }
    return { ...sessions[0], details };
  });
  res.status(201).json({ data: audit });
}
