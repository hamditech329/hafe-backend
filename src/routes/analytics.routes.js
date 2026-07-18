import { Router } from "express";
import { query } from "../db.js";
import { requireAuth, requireActiveSubscription } from "../middleware/requireAuth.js";

export const analyticsRouter = Router();

analyticsRouter.use(requireAuth, requireActiveSubscription);

analyticsRouter.get("/summary", async (req, res) => {
  const rid = req.restaurant.id;

  const dailyRevenue = await query(
    `SELECT DATE(created_at) AS day, COALESCE(SUM(total), 0) AS revenue, COUNT(*) AS orders
     FROM orders
     WHERE restaurant_id = :rid AND status != 'cancelled' AND created_at >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
     GROUP BY DATE(created_at)
     ORDER BY day ASC`,
    { rid }
  );

  const topItems = await query(
    `SELECT oi.name, SUM(oi.quantity) AS quantity_sold, SUM(oi.total) AS revenue
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     WHERE o.restaurant_id = :rid AND o.status != 'cancelled'
     GROUP BY oi.name
     ORDER BY quantity_sold DESC
     LIMIT 5`,
    { rid }
  );

  const [totals] = await query(
    `SELECT COALESCE(SUM(total), 0) AS totalRevenue, COUNT(*) AS totalOrders
     FROM orders WHERE restaurant_id = :rid AND status != 'cancelled'`,
    { rid }
  );

  res.json({
    dailyRevenue: dailyRevenue.map((d) => ({
      day: d.day,
      revenue: Number(d.revenue),
      orders: d.orders,
    })),
    topItems: topItems.map((i) => ({
      name: i.name,
      quantitySold: i.quantity_sold,
      revenue: Number(i.revenue),
    })),
    totalRevenue: Number(totals.totalRevenue),
    totalOrders: totals.totalOrders,
  });
});
