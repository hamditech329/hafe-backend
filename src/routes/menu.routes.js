import { Router } from "express";
import { v4 as uuid } from "uuid";
import { query, pool } from "../db.js";
import { requireAuth, requireActiveSubscription } from "../middleware/requireAuth.js";
import { seedDefaultMenu } from "../utils/seedDefaultMenu.js";

export const menuRouter = Router();

menuRouter.use(requireAuth, requireActiveSubscription);

menuRouter.post("/seed-defaults", async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await seedDefaultMenu(conn, req.restaurant.id);
    res.json({ ok: true });
  } finally {
    conn.release();
  }
});

menuRouter.get("/categories", async (req, res) => {
  const categories = await query(
    `SELECT id, name, sort_order FROM categories
     WHERE restaurant_id = :rid ORDER BY sort_order ASC, created_at ASC`,
    { rid: req.restaurant.id }
  );
  res.json({ categories });
});

menuRouter.post("/categories", async (req, res) => {
  const { name, sortOrder = 0 } = req.body ?? {};
  if (!name) return res.status(400).json({ error: "Category name is required." });

  const id = uuid();
  await query(
    `INSERT INTO categories (id, restaurant_id, name, sort_order) VALUES (:id, :rid, :name, :sortOrder)`,
    { id, rid: req.restaurant.id, name, sortOrder }
  );
  res.status(201).json({ id, name, sort_order: sortOrder });
});

menuRouter.delete("/categories/:id", async (req, res) => {
  const result = await query(
    `DELETE FROM categories WHERE id = :id AND restaurant_id = :rid`,
    { id: req.params.id, rid: req.restaurant.id }
  );
  if (result.affectedRows === 0) {
    return res.status(404).json({ error: "Category not found." });
  }
  res.status(204).end();
});

menuRouter.get("/items", async (req, res) => {
  const items = await query(
    `SELECT id, category_id, name, description, price, available
     FROM menu_items WHERE restaurant_id = :rid ORDER BY created_at ASC`,
    { rid: req.restaurant.id }
  );
  res.json({ items });
});

menuRouter.post("/items", async (req, res) => {
  const { name, description, price, categoryId, available = true } = req.body ?? {};
  if (!name || price === undefined) {
    return res.status(400).json({ error: "Name and price are required." });
  }

  const id = uuid();
  await query(
    `INSERT INTO menu_items (id, restaurant_id, category_id, name, description, price, available)
     VALUES (:id, :rid, :categoryId, :name, :description, :price, :available)`,
    {
      id,
      rid: req.restaurant.id,
      categoryId: categoryId ?? null,
      name,
      description: description ?? null,
      price,
      available: available ? 1 : 0,
    }
  );

  res.status(201).json({ id, name, description, price, available: !!available, category_id: categoryId ?? null });
});

menuRouter.patch("/items/:id", async (req, res) => {
  const { name, description, price, categoryId, available } = req.body ?? {};

  const fields = [];
  const params = { id: req.params.id, rid: req.restaurant.id };

  if (name !== undefined) { fields.push("name = :name"); params.name = name; }
  if (description !== undefined) { fields.push("description = :description"); params.description = description; }
  if (price !== undefined) { fields.push("price = :price"); params.price = price; }
  if (categoryId !== undefined) { fields.push("category_id = :categoryId"); params.categoryId = categoryId; }
  if (available !== undefined) { fields.push("available = :available"); params.available = available ? 1 : 0; }

  if (fields.length === 0) {
    return res.status(400).json({ error: "Nothing to update." });
  }

  const result = await query(
    `UPDATE menu_items SET ${fields.join(", ")} WHERE id = :id AND restaurant_id = :rid`,
    params
  );

  if (result.affectedRows === 0) {
    return res.status(404).json({ error: "Menu item not found." });
  }

  res.json({ ok: true });
});

menuRouter.patch("/items/:id/availability", async (req, res) => {
  const { available } = req.body ?? {};
  if (typeof available !== "boolean") {
    return res.status(400).json({ error: "`available` must be true or false." });
  }

  const result = await query(
    `UPDATE menu_items SET available = :available WHERE id = :id AND restaurant_id = :rid`,
    { available: available ? 1 : 0, id: req.params.id, rid: req.restaurant.id }
  );

  if (result.affectedRows === 0) {
    return res.status(404).json({ error: "Menu item not found." });
  }

  res.json({ ok: true, available });
});

menuRouter.delete("/items/:id", async (req, res) => {
  const result = await query(
    `DELETE FROM menu_items WHERE id = :id AND restaurant_id = :rid`,
    { id: req.params.id, rid: req.restaurant.id }
  );
  if (result.affectedRows === 0) {
    return res.status(404).json({ error: "Menu item not found." });
  }
  res.status(204).end();
});
