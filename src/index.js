import "dotenv/config";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";

import { authRouter } from "./routes/auth.routes.js";
import { plansRouter } from "./routes/plans.routes.js";
import { billingRouter } from "./routes/billing.routes.js";
import { tablesRouter } from "./routes/tables.routes.js";
import { settingsRouter } from "./routes/settings.routes.js";
import { menuRouter } from "./routes/menu.routes.js";
import { publicMenuRouter } from "./routes/publicMenu.routes.js";
import { ordersRouter } from "./routes/orders.routes.js";
import { dashboardRouter } from "./routes/dashboard.routes.js";
import { inventoryRouter } from "./routes/inventory.routes.js";
import { customersRouter } from "./routes/customers.routes.js";
import { analyticsRouter } from "./routes/analytics.routes.js";
import { scheduleDeactivationJob } from "./jobs/deactivateExpired.js";

const app = express();

app.use(
  cors({
    origin: process.env.FRONTEND_URL,
    credentials: true,
  })
);
app.use(cookieParser());

app.use(
  express.json({
    limit: "5mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf.toString();
    },
  })
);

app.get("/api/health", (_req, res) => res.json({ ok: true }));

app.use("/api/auth", authRouter);
app.use("/api/plans", plansRouter);
app.use("/api/billing", billingRouter);
app.use("/api/tables", tablesRouter);
app.use("/api/settings", settingsRouter);
app.use("/api/menu", menuRouter);
app.use("/api/public/menu", publicMenuRouter);
app.use("/api/orders", ordersRouter);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/inventory", inventoryRouter);
app.use("/api/customers", customersRouter);
app.use("/api/analytics", analyticsRouter);

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "Something went wrong. Please try again." });
});

const port = process.env.PORT ?? 4000;
app.listen(port, () => {
  console.log(`HAFE backend listening on http://localhost:${port}`);
  scheduleDeactivationJob();
});
