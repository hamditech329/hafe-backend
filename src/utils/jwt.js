import jwt from "jsonwebtoken";

export function signToken(payload) {
  return jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN ?? "7d",
  });
}

export function verifyToken(token) {
  return jwt.verify(token, process.env.JWT_SECRET);
}

export const AUTH_COOKIE_NAME = "hafe_session";

export function authCookieOptions() {
  const secure = process.env.COOKIE_SECURE === "true";
  return {
    httpOnly: true,
    // Frontend (Vercel) and backend (Railway) are on different domains, so
    // the cookie must be SameSite=None to be sent on cross-site requests.
    // Browsers require Secure=true whenever SameSite=None is used — falls
    // back to "lax" if COOKIE_SECURE isn't set (e.g. local dev over http),
    // since "none" without Secure gets rejected outright.
    sameSite: secure ? "none" : "lax",
    secure,
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    path: "/",
  };
}
