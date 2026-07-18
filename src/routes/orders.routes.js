import { Router } from "express";
import { v4 as uuid } from "uuid";
import { query, withTransaction } from "../db.js";
import { requireAuth, requireActiveSubscription } from "../middleware/requireAuth.js";

export const ordersRouter = Router();

ordersRouter.use(requireAuth, requireActiveSubscription);

async function attachItems(restaurantId, orders) {
  if (orders.length === 0) return orders;

  const orderIds = orders.map((o) => o.id);
  const placeholders = orderIds.map(() => "?").join(",");

  const items = await query(
    `SELECT id, order_id, name, quantity, price, total, notes
     FROM order_items WHERE order_id IN (${placeholders})`,
    orderIds
  );

  const byOrder = {};
  for (const item of items) {
    (byOrder[item.order_id] ??= []).push(item);
  }

  return orders.map((o) => ({ ...o, items: byOrder[o.id] ?? [] }));
}

ordersRouter.get("/", async (req, res) => {
  const statusFilter = req.query.status
    ? String(req.query.status).split(",").map((s) => s.trim())
    : null;

  let orders;
  if (statusFilter) {
    const placeholders = statusFilter.map(() => "?").join(",");
    orders = await query(
      `SELECT id, table_id, order_number, customer_name, status, subtotal, total, notes, source, created_at, updated_at
       FROM orders WHERE restaurant_id = ? AND status IN (${placeholders})
       ORDER BY created_at DESC`,
      [req.restaurant.id, ...statusFilter]
    );
  } else {
    orders = await query(
      `SELECT id, table_id, order_number, customer_name, status, subtotal, total, notes, source, created_at, updated_at
       FROM orders WHERE restaurant_id = :rid ORDER BY created_at DESC`,
      { rid: req.restaurant.id }
    );
  }

  res.json({ orders: await attachItems(req.restaurant.id, orders) });
});

ordersRouter.post("/", async (req, res) => {
  const { tableId, customerName, notes, items, source = "pos" } = req.body ?? {};

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "An order needs at least one item." });
  }

  const subtotal = items.reduce((sum, i) => sum + Number(i.price) * Number(i.quantity), 0);
  const orderId = uuid();

  await withTransaction(async (conn) => {
    const [[{ nextNumber }]] = await conn.query(
      `SELECT COALESCE(MAX(order_number), 0) + 1 AS nextNumber FROM orders WHERE restaurant_id = ? FOR UPDATE`,
      [req.restaurant.id]
    );

    await conn.execute(
      `INSERT INTO orders (id, restaurant_id, table_id, order_number, customer_name, status, subtotal, total, notes, source)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
      [orderId, req.restaurant.id, tableId ?? null, nextNumber, customerName ?? null, subtotal, subtotal, notes ?? null, source]
    );

    for (const item of items) {
      await conn.execute(
        `INSERT INTO order_items (id, order_id, menu_item_id, name, quantity, price, total, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          uuid(),
          orderId,
          item.menuItemId ?? null,
          item.name,
          item.quantity,
          item.price,
          Number(item.price) * Number(item.quantity),
          item.notes ?? null,
        ]
      );
    }
  });

  res.status(201).json({ id: orderId });
});

ordersRouter.patch("/:id/status", async (req, res) => {
  const { status } = req.body ?? {};
  const allowed = ["pending", "preparing", "ready", "completed", "cancelled"];

  if (!allowed.includes(status)) {
    return res.status(400).json({ error: "Invalid status." });
  }

  const result = await query(
    `UPDATE orders SET status = :status WHERE id = :id AND restaurant_id = :rid`,
    { status, id: req.params.id, rid: req.restaurant.id }
  );

  if (result.affectedRows === 0) {
    return res.status(404).json({ error: "Order not found." });
  }

  res.json({ ok: true, status });
});
