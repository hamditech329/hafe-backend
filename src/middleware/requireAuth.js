import { verifyToken, AUTH_COOKIE_NAME } from "../utils/jwt.js";
import { query } from "../db.js";

/**
 * Verifies the session cookie and attaches `req.user` and `req.restaurant`.
 * Does NOT check subscription/payment status — see requireActiveSubscription.
 */
export async function requireAuth(req, res, next) {
  try {
    const token = req.cookies?.[AUTH_COOKIE_NAME];
    if (!token) {
      return res.status(401).json({ error: "Not signed in." });
    }

    const payload = verifyToken(token);

    const [user] = await query(
      `SELECT id, restaurant_id, full_name, email, phone, role
       FROM users WHERE id = :id LIMIT 1`,
      { id: payload.sub }
    );

    if (!user) {
      return res.status(401).json({ error: "Session no longer valid." });
    }

    const [restaurant] = await query(
      `SELECT id, name, slug, phone, theme, status, logo_url, brand_color FROM restaurants WHERE id = :id LIMIT 1`,
      { id: user.restaurant_id }
    );

    if (!restaurant) {
      return res.status(401).json({ error: "Restaurant not found." });
    }

    req.user = user;
    req.restaurant = restaurant;
    next();
  } catch (err) {
    return res.status(401).json({ error: "Session expired, please log in again." });
  }
}

/**
 * Blocks access to operational features (tables, POS, etc.) once a
 * restaurant has been deactivated for non-payment. Billing routes stay
 * open so the owner can pay and reactivate.
 */
export function requireActiveSubscription(req, res, next) {
  const status = req.restaurant?.status;
  const allowed = new Set(["trialing", "active"]);

  if (!allowed.has(status)) {
    return res.status(402).json({
      error:
        "This restaurant's plan is not active. Please complete payment in Billing to restore access.",
      restaurantStatus: status,
    });
  }

  next();
}
