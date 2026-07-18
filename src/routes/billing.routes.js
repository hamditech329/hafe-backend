import { Router } from "express";
import { v4 as uuid } from "uuid";
import { query, withTransaction } from "../db.js";
import { requireAuth } from "../middleware/requireAuth.js";
import {
  initializeCheckout,
  verifyTransaction,
  isValidWebhookSignature,
} from "../services/chapa.service.js";

export const billingRouter = Router();

const TRIAL_WINDOW_DAYS = Number(process.env.TRIAL_WINDOW_DAYS ?? 14);
const BILLING_CYCLE_DAYS = Number(process.env.BILLING_CYCLE_DAYS ?? 30);

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

/**
 * Step 3+4 of the signup wizard: pick a plan, get a Chapa checkout link.
 * Completing this charge is what stands in for "adding a card".
 */
billingRouter.post("/checkout", requireAuth, async (req, res) => {
  const { planKey, purpose = "signup" } = req.body ?? {};

  const [plan] = await query(
    `SELECT id, plan_key, name, price_amount, currency, max_tables FROM plans WHERE plan_key = :planKey AND active = 1`,
    { planKey }
  );
  if (!plan) return res.status(400).json({ error: "Unknown plan selected." });

  // Reuse an existing pending/renewing subscription row for this restaurant, or create one.
  let [subscription] = await query(
    `SELECT id, status FROM subscriptions WHERE restaurant_id = :rid ORDER BY created_at DESC LIMIT 1`,
    { rid: req.restaurant.id }
  );

  const subscriptionId = subscription?.id ?? uuid();

  if (!subscription) {
    await query(
      `INSERT INTO subscriptions (id, restaurant_id, plan_id, status)
       VALUES (:id, :rid, :planId, 'pending_payment')`,
      { id: subscriptionId, rid: req.restaurant.id, planId: plan.id }
    );
  } else {
    await query(`UPDATE subscriptions SET plan_id = :planId WHERE id = :id`, {
      planId: plan.id,
      id: subscriptionId,
    });
  }

  const txRef = `hafe_${req.restaurant.id.slice(0, 8)}_${Date.now()}`;

  await query(
    `INSERT INTO payments (id, restaurant_id, subscription_id, tx_ref, amount, currency, status, purpose)
     VALUES (:id, :rid, :subId, :txRef, :amount, :currency, 'pending', :purpose)`,
    {
      id: uuid(),
      rid: req.restaurant.id,
      subId: subscriptionId,
      txRef,
      amount: plan.price_amount,
      currency: plan.currency,
      purpose,
    }
  );

  const [nameParts] = [req.user.full_name.split(" ")];
  const firstName = nameParts[0] ?? req.user.full_name;
  const lastName = nameParts.slice(1).join(" ") || "Owner";

  const { checkoutUrl } = await initializeCheckout({
    amount: plan.price_amount,
    currency: plan.currency,
    email: req.user.email,
    firstName,
    lastName,
    txRef,
    metadata: { restaurantId: req.restaurant.id, planKey: plan.plan_key },
  });

  res.json({ checkoutUrl, txRef });
});

/**
 * Chapa server-to-server webhook. Always re-verifies with Chapa directly —
 * never trusts the payload alone, even though the signature is also checked.
 */
billingRouter.post("/webhook", async (req, res) => {
  const chapaSig = req.headers["chapa-signature"];
  const xChapaSig = req.headers["x-chapa-signature"];
  const rawBody = req.rawBody ?? JSON.stringify(req.body);

  const crypto = await import("node:crypto");
  const computedHash = crypto
    .createHmac("sha256", process.env.CHAPA_WEBHOOK_SECRET)
    .update(rawBody)
    .digest("hex");

  console.log("=== Chapa webhook debug ===");
  console.log("chapa-signature header:", chapaSig);
  console.log("x-chapa-signature header:", xChapaSig);
  console.log("Computed hash of payload:", computedHash);
  console.log("Matches x-chapa-signature?", computedHash === xChapaSig);

  const signature = xChapaSig;

  if (!isValidWebhookSignature(rawBody, signature)) {
    return res.status(401).json({ error: "Invalid webhook signature." });
  }

  const txRef = req.body?.tx_ref;
  if (!txRef) return res.status(400).json({ error: "Missing tx_ref." });

  const verification = await verifyTransaction(txRef);
  const paid = verification?.status === "success" && verification?.data?.status === "success";

  const [payment] = await query(
    `SELECT id, restaurant_id, subscription_id, amount, currency FROM payments WHERE tx_ref = :txRef`,
    { txRef }
  );
  if (!payment) return res.status(404).json({ error: "Unknown transaction." });

  await withTransaction(async (conn) => {
    await conn.execute(
      `UPDATE payments SET status = ?, raw_payload = ?, paid_at = ? WHERE id = ?`,
      [paid ? "success" : "failed", JSON.stringify(verification), paid ? new Date() : null, payment.id]
    );

    if (paid) {
      const now = new Date();
      const trialEndsAt = addDays(now, TRIAL_WINDOW_DAYS);
      const periodEnd = addDays(now, BILLING_CYCLE_DAYS);

      await conn.execute(
        `UPDATE subscriptions
         SET status = 'active', trial_ends_at = ?, current_period_end = ?, last_tx_ref = ?
         WHERE id = ?`,
        [trialEndsAt, periodEnd, txRef, payment.subscription_id]
      );
      await conn.execute(`UPDATE restaurants SET status = 'active' WHERE id = ?`, [
        payment.restaurant_id,
      ]);
    } else {
      await conn.execute(`UPDATE subscriptions SET status = 'past_due' WHERE id = ?`, [
        payment.subscription_id,
      ]);
    }
  });

  res.status(200).json({ received: true });
});

/**
 * Changes plan following the subscription rules:
 *  - Upgrade (more tables) -> pays immediately via Chapa, applies right away.
 *  - Downgrade (fewer tables) -> no payment now; scheduled to take effect
 *    at the end of the current billing period (current_period_end).
 *    Existing resources over the new limit are left alone; only new
 *    resource creation is blocked once the new limit is active.
 */
billingRouter.post("/change-plan", requireAuth, async (req, res) => {
  const { planKey } = req.body ?? {};

  const [newPlan] = await query(
    `SELECT id, plan_key, name, price_amount, currency, max_tables FROM plans WHERE plan_key = :planKey AND active = 1`,
    { planKey }
  );
  if (!newPlan) return res.status(400).json({ error: "Unknown plan selected." });

  const [subscription] = await query(
    `SELECT s.id, s.current_period_end, p.max_tables AS current_max_tables
     FROM subscriptions s JOIN plans p ON p.id = s.plan_id
     WHERE s.restaurant_id = :rid ORDER BY s.created_at DESC LIMIT 1`,
    { rid: req.restaurant.id }
  );
  if (!subscription) return res.status(400).json({ error: "No active subscription found." });

  const isUpgrade = newPlan.max_tables > subscription.current_max_tables;
  const isDowngrade = newPlan.max_tables < subscription.current_max_tables;

  if (isUpgrade) {
    // Reuse the existing checkout flow — paying is what makes it "immediate".
    return res.json({ requiresPayment: true });
  }

  if (isDowngrade) {
    await query(
      `UPDATE subscriptions SET pending_plan_id = :planId WHERE id = :id`,
      { planId: newPlan.id, id: subscription.id }
    );
    return res.json({
      requiresPayment: false,
      scheduled: true,
      effectiveDate: subscription.current_period_end,
      newPlanName: newPlan.name,
    });
  }

  return res.json({ requiresPayment: false, scheduled: false, message: "You're already on this plan." });
});

/** Cancels a scheduled downgrade — the current plan simply continues as-is. */
billingRouter.post("/cancel-pending-downgrade", requireAuth, async (req, res) => {
  await query(
    `UPDATE subscriptions SET pending_plan_id = NULL WHERE restaurant_id = :rid`,
    { rid: req.restaurant.id }
  );
  res.json({ ok: true });
});

/** Polled by the frontend's payment-result screen while waiting for the webhook. */
billingRouter.get("/status", requireAuth, async (req, res) => {
  const [subscription] = await query(
    `SELECT s.status, s.trial_ends_at, s.current_period_end, s.pending_plan_id,
            p.plan_key, p.name AS plan_name, p.max_tables, p.price_amount, p.currency,
            pp.name AS pending_plan_name, pp.max_tables AS pending_max_tables
     FROM subscriptions s
     JOIN plans p ON p.id = s.plan_id
     LEFT JOIN plans pp ON pp.id = s.pending_plan_id
     WHERE s.restaurant_id = :rid ORDER BY s.created_at DESC LIMIT 1`,
    { rid: req.restaurant.id }
  );

  res.json({
    restaurantStatus: req.restaurant.status,
    subscription: subscription ?? null,
  });
});
