import { Router } from "express";
import { v4 as uuid } from "uuid";
import { query } from "../db.js";
import { requireAuth, requireActiveSubscription } from "../middleware/requireAuth.js";

export const tablesRouter = Router();

tablesRouter.use(requireAuth, requireActiveSubscription);

async function getPlanLimit(restaurantId) {
  const [row] = await query(
    `SELECT p.max_tables FROM subscriptions s JOIN plans p ON p.id = s.plan_id
     WHERE s.restaurant_id = :rid ORDER BY s.created_at DESC LIMIT 1`,
    { rid: restaurantId }
  );
  return row?.max_tables ?? 0;
}

tablesRouter.get("/", async (req, res) => {
  const tables = await query(
    `SELECT id, name, capacity, active FROM restaurant_tables
     WHERE restaurant_id = :rid AND active = 1 ORDER BY created_at ASC`,
    { rid: req.restaurant.id }
  );
  const maxTables = await getPlanLimit(req.restaurant.id);

  res.json({ tables, maxTables, usedTables: tables.length });
});

tablesRouter.post("/", async (req, res) => {
  const { name, capacity = 2 } = req.body ?? {};
  if (!name) return res.status(400).json({ error: "Table name is required." });

  const maxTables = await getPlanLimit(req.restaurant.id);
  const [{ count }] = await query(
    `SELECT COUNT(*) AS count FROM restaurant_tables WHERE restaurant_id = :rid AND active = 1`,
    { rid: req.restaurant.id }
  );

  if (maxTables !== null && count >= maxTables) {
    return res.status(403).json({
      error: `Your plan allows up to ${maxTables} tables. Upgrade your plan to add more.`,
      maxTables,
      usedTables: count,
    });
  }

  const id = uuid();
  await query(
    `INSERT INTO restaurant_tables (id, restaurant_id, name, capacity) VALUES (:id, :rid, :name, :capacity)`,
    { id, rid: req.restaurant.id, name, capacity }
  );

  res.status(201).json({ id, name, capacity, active: 1 });
});

tablesRouter.delete("/:id", async (req, res) => {
  const result = await query(
    `UPDATE restaurant_tables SET active = 0 WHERE id = :id AND restaurant_id = :rid`,
    { id: req.params.id, rid: req.restaurant.id }
  );
  if (result.affectedRows === 0) {
    return res.status(404).json({ error: "Table not found." });
  }
  res.status(204).end();
});
