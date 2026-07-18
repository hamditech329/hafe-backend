import crypto from "node:crypto";
import "dotenv/config";

const BASE_URL = process.env.CHAPA_BASE_URL ?? "https://api.chapa.co/v1";

function authHeaders() {
  return {
    Authorization: `Bearer ${process.env.CHAPA_SECRET_KEY}`,
    "Content-Type": "application/json",
  };
}

/**
 * Starts a Chapa hosted checkout. Chapa has no "save card, charge later"
 * primitive (unlike Stripe SetupIntents), so this always initiates a real
 * charge for the plan's price — that charge IS the "add your card" step.
 */
export async function initializeCheckout({
  amount,
  currency,
  email,
  firstName,
  lastName,
  txRef,
  metadata,
}) {
  const res = await fetch(`${BASE_URL}/transaction/initialize`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      amount: String(amount),
      currency,
      email,
      first_name: firstName,
      last_name: lastName,
      tx_ref: txRef,
      callback_url: process.env.CHAPA_CALLBACK_URL,
      return_url: `${process.env.CHAPA_RETURN_URL}?tx_ref=${encodeURIComponent(txRef)}`,
      customization: {
        title: "HAFE Plan",
        description: "Restaurant plan subscription",
      },
      meta: metadata,
    }),
  });

  const data = await res.json();

  if (!res.ok || data.status !== "success") {
    throw new Error(data.message || "Chapa checkout could not be started.");
  }

  return {
    checkoutUrl: data.data.checkout_url,
  };
}

/** Confirms a transaction's true status directly with Chapa (never trust the client redirect alone). */
export async function verifyTransaction(txRef) {
  const res = await fetch(`${BASE_URL}/transaction/verify/${encodeURIComponent(txRef)}`, {
    headers: authHeaders(),
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.message || "Could not verify transaction with Chapa.");
  }

  return data; // data.status === 'success' && data.data.status === 'success'
}

/**
 * Validates the `Chapa-Signature` / `x-chapa-signature` header Chapa sends
 * with webhook calls, using CHAPA_WEBHOOK_SECRET (HMAC-SHA256 of the raw body).
 */
export function isValidWebhookSignature(rawBody, signatureHeader) {
  if (!signatureHeader || !process.env.CHAPA_WEBHOOK_SECRET) return false;

  const expected = crypto
    .createHmac("sha256", process.env.CHAPA_WEBHOOK_SECRET)
    .update(rawBody)
    .digest("hex");

  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signatureHeader));
  } catch {
    return false;
  }
}
