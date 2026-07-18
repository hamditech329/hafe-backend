import { Router } from "express";
import bcrypt from "bcryptjs";
import { v4 as uuid } from "uuid";
import { query, withTransaction } from "../db.js";
import { slugify } from "../utils/slug.js";
import { seedDefaultMenu } from "../utils/seedDefaultMenu.js";
import crypto from "node:crypto";
import { signToken, AUTH_COOKIE_NAME, authCookieOptions } from "../utils/jwt.js";
import { requireAuth } from "../middleware/requireAuth.js";

export const authRouter = Router();

/**
 * Step 1+2 of the signup wizard (account + restaurant) in one call.
 * Creates the restaurant in `pending_payment` status — it becomes
 * `active` only after Step 3 (plan) + Step 4 (Chapa payment) succeed.
 */
authRouter.post("/signup", async (req, res) => {
  const { fullName, restaurantName, phone, email, password } = req.body ?? {};

  if (!fullName || !restaurantName || !email || !password) {
    return res.status(400).json({ error: "All fields are required." });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: "Password must be at least 8 characters." });
  }

  const normalizedEmail = String(email).trim().toLowerCase();

  const [existing] = await query("SELECT id FROM users WHERE email = :email", {
    email: normalizedEmail,
  });
  if (existing) {
    return res.status(409).json({ error: "An account with this email already exists." });
  }

  const [existingRestaurant] = await query(
    "SELECT id FROM restaurants WHERE LOWER(name) = LOWER(:name)",
    { name: restaurantName }
  );
  if (existingRestaurant) {
    return res.status(409).json({ error: "That restaurant name is already taken. Please choose a different one." });
  }

  const restaurantId = uuid();
  const userId = uuid();
  const passwordHash = await bcrypt.hash(password, 12);
  const slug = slugify(restaurantName);

  await withTransaction(async (conn) => {
    await conn.execute(
      `INSERT INTO restaurants (id, name, slug, phone, status) VALUES (?, ?, ?, ?, 'pending_payment')`,
      [restaurantId, restaurantName, slug, phone ?? null]
    );

    await conn.execute(
      `INSERT INTO users (id, restaurant_id, full_name, email, phone, password_hash, role)
       VALUES (?, ?, ?, ?, ?, ?, 'owner')`,
      [userId, restaurantId, fullName, normalizedEmail, phone ?? null, passwordHash]
    );

    await seedDefaultMenu(conn, restaurantId);
  });

  const token = signToken({ sub: userId });
  res.cookie(AUTH_COOKIE_NAME, token, authCookieOptions());

  res.status(201).json({
    user: { id: userId, fullName, email: normalizedEmail, role: "owner" },
    restaurant: { id: restaurantId, name: restaurantName, slug, status: "pending_payment" },
  });
});

authRouter.post("/login", async (req, res) => {
  const { email, password } = req.body ?? {};
  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required." });
  }

  const normalizedEmail = String(email).trim().toLowerCase();

  const [user] = await query(
    `SELECT id, restaurant_id, full_name, email, password_hash, role FROM users WHERE email = :email`,
    { email: normalizedEmail }
  );

  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: "Invalid email or password." });
  }

  const token = signToken({ sub: user.id });
  res.cookie(AUTH_COOKIE_NAME, token, authCookieOptions());

  res.json({
    user: {
      id: user.id,
      fullName: user.full_name,
      email: user.email,
      role: user.role,
    },
  });
});

authRouter.post("/logout", (req, res) => {
  res.clearCookie(AUTH_COOKIE_NAME, { path: "/" });
  res.status(204).end();
});


/**
 * Always responds with the same generic message whether or not the email
 * exists, to avoid leaking which emails are registered. In dev (no email
 * service configured yet), the actual reset link is printed to this
 * console instead of being emailed — see the README for wiring up real
 * email delivery.
 */
authRouter.post("/forgot-password", async (req, res) => {
  const { email } = req.body ?? {};
  if (!email) return res.status(400).json({ error: "Email is required." });

  const normalizedEmail = String(email).trim().toLowerCase();

  const [user] = await query("SELECT id FROM users WHERE email = :email", {
    email: normalizedEmail,
  });

  if (user) {
    const token = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await query(
      `INSERT INTO password_reset_tokens (id, user_id, token, expires_at) VALUES (:id, :userId, :token, :expiresAt)`,
      { id: uuid(), userId: user.id, token, expiresAt }
    );

    const resetLink = `${process.env.FRONTEND_URL}/reset-password?token=${token}`;
    console.log("=== Password reset requested ===");
    console.log(`Email: ${normalizedEmail}`);
    console.log(`Reset link (would normally be emailed): ${resetLink}`);
    console.log("=================================");
  }

  res.json({
    message: "If an account exists with that email, a reset link has been sent.",
  });
});

authRouter.post("/reset-password", async (req, res) => {
  const { token, newPassword } = req.body ?? {};

  if (!token || !newPassword) {
    return res.status(400).json({ error: "Token and new password are required." });
  }
  if (newPassword.length < 8) {
    return res.status(400).json({ error: "Password must be at least 8 characters." });
  }

  const [resetToken] = await query(
    `SELECT id, user_id, expires_at FROM password_reset_tokens WHERE token = :token`,
    { token }
  );

  if (!resetToken || new Date(resetToken.expires_at) < new Date()) {
    return res.status(400).json({ error: "This reset link is invalid or has expired." });
  }

  const newHash = await bcrypt.hash(newPassword, 12);
  await query(`UPDATE users SET password_hash = :hash WHERE id = :id`, {
    hash: newHash,
    id: resetToken.user_id,
  });
  await query(`DELETE FROM password_reset_tokens WHERE id = :id`, { id: resetToken.id });

  res.json({ ok: true });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const [subscription] = await query(
    `SELECT s.status, s.trial_ends_at, s.current_period_end, p.plan_key, p.name AS plan_name, p.max_tables
     FROM subscriptions s JOIN plans p ON p.id = s.plan_id
     WHERE s.restaurant_id = :rid ORDER BY s.created_at DESC LIMIT 1`,
    { rid: req.restaurant.id }
  );

  res.json({
    user: req.user,
    restaurant: req.restaurant,
    subscription: subscription ?? null,
  });
});
