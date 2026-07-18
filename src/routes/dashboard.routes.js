import { Router } from "express";
import { query } from "../db.js";
import { requireAuth, requireActiveSubscription } from "../middleware/requireAuth.js";

export const dashboardRouter = Router();

dashboardRouter.use(requireAuth, requireActiveSubscription);

dashboardRouter.get("/summary", async (req, res) => {
  const rid = req.restaurant.id;

  const [todayStats] = await query(
    `SELECT COALESCE(SUM(total), 0) AS revenueToday, COUNT(*) AS ordersToday
     FROM orders WHERE restaurant_id = :rid AND status != 'cancelled' AND DATE(created_at) = CURDATE()`,
    { rid }
  );

  const [tableStats] = await query(
    `SELECT COUNT(*) AS usedTables FROM restaurant_tables WHERE restaurant_id = :rid AND active = 1`,
    { rid }
  );

  const [plan] = await query(
    `SELECT p.max_tables, p.name AS plan_name FROM subscriptions s
     JOIN plans p ON p.id = s.plan_id
     WHERE s.restaurant_id = :rid ORDER BY s.created_at DESC LIMIT 1`,
    { rid }
  );

  const recentOrders = await query(
    `SELECT id, order_number, customer_name, status, total, created_at
     FROM orders WHERE restaurant_id = :rid ORDER BY created_at DESC LIMIT 6`,
    { rid }
  );

  const [pendingCount] = await query(
    `SELECT COUNT(*) AS count FROM orders WHERE restaurant_id = :rid AND status IN ('pending','preparing')`,
    { rid }
  );

  res.json({
    revenueToday: Number(todayStats.revenueToday),
    ordersToday: todayStats.ordersToday,
    pendingOrders: pendingCount.count,
    usedTables: tableStats.usedTables,
    maxTables: plan?.max_tables ?? 0,
    planName: plan?.plan_name ?? null,
    recentOrders,
  });
});
