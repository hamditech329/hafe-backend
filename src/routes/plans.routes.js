import { Router } from "express";
import { query } from "../db.js";

export const plansRouter = Router();

plansRouter.get("/", async (_req, res) => {
  const plans = await query(
    `SELECT plan_key, name, price_amount, currency, max_tables
     FROM plans WHERE active = 1 ORDER BY sort_order ASC`
  );
  res.json({ plans });
});
