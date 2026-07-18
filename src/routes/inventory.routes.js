import { Router } from "express";
import { v4 as uuid } from "uuid";
import { query } from "../db.js";
import { requireAuth, requireActiveSubscription } from "../middleware/requireAuth.js";

export const inventoryRouter = Router();

inventoryRouter.use(requireAuth, requireActiveSubscription);

inventoryRouter.get("/", async (req, res) => {
  const items = await query(
    `SELECT id, name, quantity, unit, low_stock_threshold FROM inventory_items
     WHERE restaurant_id = :rid ORDER BY name ASC`,
    { rid: req.restaurant.id }
  );
  res.json({ items });
});

inventoryRouter.post("/", async (req, res) => {
  const { name, quantity = 0, unit = "pcs", lowStockThreshold = 0 } = req.body ?? {};
  if (!name) return res.status(400).json({ error: "Item name is required." });

  const id = uuid();
  await query(
    `INSERT INTO inventory_items (id, restaurant_id, name, quantity, unit, low_stock_threshold)
     VALUES (:id, :rid, :name, :quantity, :unit, :lowStockThreshold)`,
    { id, rid: req.restaurant.id, name, quantity, unit, lowStockThreshold }
  );
  res.status(201).json({ id, name, quantity, unit, low_stock_threshold: lowStockThreshold });
});

inventoryRouter.patch("/:id", async (req, res) => {
  const { name, quantity, unit, lowStockThreshold } = req.body ?? {};

  const fields = [];
  const params = { id: req.params.id, rid: req.restaurant.id };

  if (name !== undefined) { fields.push("name = :name"); params.name = name; }
  if (quantity !== undefined) { fields.push("quantity = :quantity"); params.quantity = quantity; }
  if (unit !== undefined) { fields.push("unit = :unit"); params.unit = unit; }
  if (lowStockThreshold !== undefined) { fields.push("low_stock_threshold = :lowStockThreshold"); params.lowStockThreshold = lowStockThreshold; }

  if (fields.length === 0) return res.status(400).json({ error: "Nothing to update." });

  const result = await query(
    `UPDATE inventory_items SET ${fields.join(", ")} WHERE id = :id AND restaurant_id = :rid`,
    params
  );

  if (result.affectedRows === 0) return res.status(404).json({ error: "Item not found." });
  res.json({ ok: true });
});

inventoryRouter.delete("/:id", async (req, res) => {
  const result = await query(
    `DELETE FROM inventory_items WHERE id = :id AND restaurant_id = :rid`,
    { id: req.params.id, rid: req.restaurant.id }
  );
  if (result.affectedRows === 0) return res.status(404).json({ error: "Item not found." });
  res.status(204).end();
});
