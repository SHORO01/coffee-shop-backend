require("dotenv").config();

console.log("🔥 ACTIVE BACKEND SERVER.JS RUNNING");

const express = require("express");
const cors = require("cors");
const path = require("path");
const db = require("./db");

const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");

const Stripe = require("stripe");

const STRIPE_KEY = process.env.STRIPE_SECRET_KEY || process.env.STRIPE_API_KEY;

if (!STRIPE_KEY) {
  console.error("❌ Stripe key not found in Railway env");
  process.exit(1);
}

const stripe = new Stripe(STRIPE_KEY);

const app = express();
const PORT = process.env.PORT || 3001;

/* =======================
   MIDDLEWARE
======================= */
app.use(cors());
app.use(express.json());
app.use("/images", express.static(path.join(__dirname, "images")));

/* =======================
   JWT ADMIN MIDDLEWARE
======================= */
function requireAdmin(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token) return res.status(401).json({ error: "Missing token" });

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET || "dev-secret");
    req.admin = payload;
    next();
  } catch {
    return res.status(401).json({ error: "Invalid token" });
  }
}

/* =======================
   TEST DB
======================= */
app.get("/api/test-db", (req, res) => {
  db.query("SELECT 1", err => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ ok: true });
  });
});

/* =======================
   PRODUCTS
======================= */
app.get("/api/products", (req, res) => {
  db.query("SELECT * FROM products", (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

/* =======================
   STRIPE – CREATE PAYMENT INTENT
======================= */
app.post("/api/stripe/create-payment-intent", async (req, res) => {
  const { cart } = req.body;

  if (!cart || cart.length === 0) {
    return res.status(400).json({ error: "Cart is empty" });
  }

  try {
    const ids = cart.map(i => i.id);

    db.query(
      "SELECT id, price FROM products WHERE id IN (?)",
      [ids],
      async (err, products) => {
        if (err) return res.status(500).json({ error: err.message });

        let total = 0;
        cart.forEach(item => {
          const product = products.find(p => p.id === item.id);
          if (product) total += Number(product.price) * Number(item.quantity);
        });

        const paymentIntent = await stripe.paymentIntents.create({
          amount: Math.round(total * 100),
          currency: "usd",
          automatic_payment_methods: { enabled: true }
        });

        res.json({ clientSecret: paymentIntent.client_secret });
      }
    );
  } catch (err) {
    console.error("Stripe error:", err);
    res.status(500).json({ error: "Stripe failed" });
  }
});

/* =======================
   CREATE ORDER
======================= */
app.post("/api/orders", (req, res) => {
  const { cart } = req.body;
  if (!cart || !cart.length) {
    return res.status(400).json({ error: "Cart empty" });
  }

  const ids = cart.map(i => i.id);

  db.query(
    "SELECT id, price FROM products WHERE id IN (?)",
    [ids],
    (err, products) => {
      if (err) return res.status(500).json({ error: err.message });

      let total = 0;
      cart.forEach(i => {
        const p = products.find(x => x.id === i.id);
        if (p) total += Number(p.price) * Number(i.quantity);
      });

      db.query(
        "INSERT INTO orders (total) VALUES (?)",
        [total],
        (err, r) => {
          if (err) return res.status(500).json({ error: err.message });
          const orderId = r.insertId;

          const items = cart.map(i => {
            const p = products.find(x => x.id === i.id);
            return [orderId, i.id, i.quantity, p ? p.price : 0];
          });

          db.query(
            "INSERT INTO order_items (order_id, product_id, quantity, price) VALUES ?",
            [items],
            err2 => {
              if (err2) return res.status(500).json({ error: err2.message });

              db.query(
                "INSERT INTO order_status_history (order_id, status) VALUES (?, 'waiting')",
                [orderId],
                () => res.json({ success: true, orderId })
              );
            }
          );
        }
      );
    }
  );
});

/* =======================
   ADMIN LOGIN
======================= */
app.post("/api/admin/login", (req, res) => {
  const { username, password } = req.body;

  db.query(
    "SELECT * FROM admins WHERE username=? LIMIT 1",
    [username],
    async (err, rows) => {
      if (err) return res.status(500).json({ error: err.message });
      if (!rows.length) return res.status(401).json({ error: "Invalid credentials" });

      const admin = rows[0];
      const ok = admin.password_hash
        ? await bcrypt.compare(password, admin.password_hash)
        : admin.password === password;

      if (!ok) return res.status(401).json({ error: "Invalid credentials" });

      const token = jwt.sign(
        { adminId: admin.id, username: admin.username },
        process.env.JWT_SECRET || "dev-secret",
        { expiresIn: "2h" }
      );

      res.json({ success: true, token });
    }
  );
});

/* =======================
   TEST ROUTES
======================= */
app.get("/__admin_test__", (req, res) => {
  res.json({ ok: true, server: "running" });
});

app.post("/__test_stripe_route__", (req, res) => {
  res.json({ ok: true });
});

/* =======================
   START SERVER
======================= */
app.listen(PORT, () => {
  console.log("✅ Backend running on http://localhost:" + PORT);
});
