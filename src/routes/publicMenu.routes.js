import { Router } from "express";
import { query } from "../db.js";

export const publicMenuRouter = Router();

publicMenuRouter.get("/:slug", async (req, res) => {
  const [restaurant] = await query(
    `SELECT id, name FROM restaurants WHERE slug = :slug AND status IN ('trialing', 'active')`,
    { slug: req.params.slug }
  );

  if (!restaurant) {
    return res.status(404).json({ error: "Menu not found." });
  }

  const categories = await query(
    `SELECT id, name, sort_order FROM categories
     WHERE restaurant_id = :rid ORDER BY sort_order ASC, created_at ASC`,
    { rid: restaurant.id }
  );

  const items = await query(
    `SELECT id, category_id, name, description, price FROM menu_items
     WHERE restaurant_id = :rid AND available = 1 ORDER BY created_at ASC`,
    { rid: restaurant.id }
  );

  res.json({
    restaurant: { name: restaurant.name },
    categories,
    items,
  });
});
