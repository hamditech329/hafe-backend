import { Router } from "express";
import { query } from "../db.js";
import { requireAuth, requireActiveSubscription } from "../middleware/requireAuth.js";

export const customersRouter = Router();

customersRouter.use(requireAuth, requireActiveSubscription);

customersRouter.get("/", async (req, res) => {
  const customers = await query(
    `SELECT
       COALESCE(customer_name, 'Guest') AS name,
       COUNT(*) AS order_count,
       SUM(total) AS total_spent,
       MAX(created_at) AS last_order_at
     FROM orders
     WHERE restaurant_id = :rid AND status != 'cancelled'
     GROUP BY COALESCE(customer_name, 'Guest')
     ORDER BY total_spent DESC`,
    { rid: req.restaurant.id }
  );

  res.json({
    customers: customers.map((c) => ({
      ...c,
      total_spent: Number(c.total_spent),
    })),
  });
});
