import { Router } from "express";
import bcrypt from "bcryptjs";
import { query } from "../db.js";
import { requireAuth } from "../middleware/requireAuth.js";

export const settingsRouter = Router();

settingsRouter.use(requireAuth);

/** Name, phone, and email — the three "professional" identity fields. */
settingsRouter.patch("/profile", async (req, res) => {
  const { fullName, phone } = req.body ?? {};
  // Email is intentionally not editable here — it's the account identifier
  // and stays fixed once signed up. Shown read-only on the Profile tab.

  if (fullName) {
    await query(`UPDATE users SET full_name = :fullName WHERE id = :id`, {
      fullName,
      id: req.user.id,
    });
  }

  if (phone !== undefined) {
    await query(`UPDATE users SET phone = :phone WHERE id = :id`, {
      phone: phone || null,
      id: req.user.id,
    });
  }

  res.json({ ok: true });
});

settingsRouter.patch("/password", async (req, res) => {
  const { currentPassword, newPassword } = req.body ?? {};

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: "Current and new password are required." });
  }
  if (newPassword.length < 8) {
    return res.status(400).json({ error: "New password must be at least 8 characters." });
  }

  const [user] = await query(`SELECT password_hash FROM users WHERE id = :id`, {
    id: req.user.id,
  });

  const valid = await bcrypt.compare(currentPassword, user.password_hash);
  if (!valid) {
    return res.status(401).json({ error: "Current password is incorrect." });
  }

  const newHash = await bcrypt.hash(newPassword, 12);
  await query(`UPDATE users SET password_hash = :hash WHERE id = :id`, {
    hash: newHash,
    id: req.user.id,
  });

  res.json({ ok: true });
});

/** Restaurant-wide light/dark preference (shared by everyone on staff). */
/** Restaurant name, logo, and custom brand color — separate from the owner's personal profile. */
settingsRouter.patch("/restaurant", async (req, res) => {
  const { name, logoUrl, brandColor } = req.body ?? {};

  const fields = [];
  const params = { id: req.restaurant.id };

  if (name !== undefined && name.trim()) {
    const [existing] = await query(
      "SELECT id FROM restaurants WHERE LOWER(name) = LOWER(:name) AND id != :id",
      { name: name.trim(), id: req.restaurant.id }
    );
    if (existing) {
      return res.status(409).json({ error: "That restaurant name is already taken. Please choose a different one." });
    }
    fields.push("name = :name");
    params.name = name.trim();
  }
  if (logoUrl !== undefined) {
    fields.push("logo_url = :logoUrl");
    params.logoUrl = logoUrl || null;
  }
  if (brandColor !== undefined) {
    if (!/^#[0-9a-fA-F]{6}$/.test(brandColor)) {
      return res.status(400).json({ error: "Brand color must be a hex value like #16a34a." });
    }
    fields.push("brand_color = :brandColor");
    params.brandColor = brandColor;
  }

  if (fields.length === 0) {
    return res.status(400).json({ error: "Nothing to update." });
  }

  await query(`UPDATE restaurants SET ${fields.join(", ")} WHERE id = :id`, params);
  res.json({ ok: true });
});

settingsRouter.patch("/theme", async (req, res) => {
  const { theme } = req.body ?? {};
  if (theme !== "light" && theme !== "dark") {
    return res.status(400).json({ error: "Theme must be 'light' or 'dark'." });
  }

  await query(`UPDATE restaurants SET theme = :theme WHERE id = :id`, {
    theme,
    id: req.restaurant.id,
  });

  res.json({ ok: true, theme });
});
