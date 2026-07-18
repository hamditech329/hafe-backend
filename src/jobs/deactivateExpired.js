import cron from "node-cron";
import { pool } from "../db.js";

const GRACE_DAYS = Number(process.env.PAST_DUE_GRACE_DAYS ?? 3);

/**
 * Runs once a day:
 *  0. Any subscription with a scheduled downgrade whose current_period_end
 *     has arrived gets the downgrade applied now — this is what makes a
 *     downgrade "take effect at the end of the current billing cycle"
 *     instead of immediately.
 *  1. Any 'active' subscription whose current_period_end has passed
 *     moves to 'past_due' (renewal was due and wasn't paid).
 *  2. Any 'past_due' subscription older than GRACE_DAYS past its period
 *     end gets the restaurant fully 'suspended' — this is the
 *     auto-deactivation the owner asked for. (Grace period kept as-is.)
 */
async function runDeactivationSweep() {
  const conn = await pool.getConnection();
  try {
    const [downgradeResult] = await conn.execute(
      `UPDATE subscriptions
       SET plan_id = pending_plan_id, pending_plan_id = NULL
       WHERE pending_plan_id IS NOT NULL AND current_period_end < NOW()`
    );

    const [pastDueResult] = await conn.execute(
      `UPDATE subscriptions
       SET status = 'past_due'
       WHERE status = 'active' AND current_period_end < NOW()`
    );

    const [suspendResult] = await conn.execute(
      `UPDATE restaurants r
       JOIN subscriptions s ON s.restaurant_id = r.id
       SET r.status = 'suspended', s.status = 'suspended'
       WHERE s.status = 'past_due'
         AND s.current_period_end < DATE_SUB(NOW(), INTERVAL ? DAY)
         AND r.status != 'suspended'`,
      [GRACE_DAYS]
    );

    console.log(
      `[deactivation-sweep] applied ${downgradeResult.affectedRows} scheduled downgrade(s), ` +
        `marked ${pastDueResult.affectedRows} subscription(s) past_due, ` +
        `suspended ${suspendResult.affectedRows} restaurant(s).`
    );
  } finally {
    conn.release();
  }
}

export function scheduleDeactivationJob() {
  runDeactivationSweep().catch((err) =>
    console.error("[deactivation-sweep] initial run failed:", err)
  );

  cron.schedule("0 2 * * *", () => {
    runDeactivationSweep().catch((err) =>
      console.error("[deactivation-sweep] scheduled run failed:", err)
    );
  });
}
