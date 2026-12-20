// api/order.js - runs on Vercel's servers, never in the visitor's browser.
//
// A customer orders a licence on buy.html. This function:
//   1. checks the form (and Cloudflare Turnstile, like the sign-up form),
//   2. makes an order reference such as PF-7KM3QX,
//   3. saves the order in Supabase (table "orders" - run internal/supabase-orders.sql once),
//   4. optionally emails YOU that a new order arrived,
//   5. answers with the reference, the price in US dollars and YOUR bank details,
//      so the customer can pay by bank transfer.
//
// Everything private lives only in Vercel -> Settings -> Environment Variables:
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   (already set for the sign-up form)
//   TURNSTILE_SECRET_KEY                      (already set, optional)
//   BANK_DETAILS   your USD bank account as one line of JSON, for example
//     {"accountName":"PathForge ...","bankName":"...","accountNumber":"...","swift":"...",
//      "bankAddress":"...","intermediaryBank":"...","intermediarySwift":"...","note":"..."}
//   RESEND_API_KEY + ORDER_NOTIFY_EMAIL      (optional) - an email to you for every order
// The bank details are NOT in the website files, so they never appear on GitHub.
// Open  https://YOUR-SITE/api/order?check=1  to test the setup (shows yes/no only).

const crypto = require("crypto");

const PRICES = { Personal: 299, Business: 800, Academic: 0 };
const VERSION = "order v1";

function clean(v, max) {
  return String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
}

function env(name) {
  return String(process.env[name] || "").trim().replace(/^["']|["']$/g, "");
}

function supa() {
  const url = env("SUPABASE_URL").replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const headers = Object.assign({ apikey: key }, key.startsWith("eyJ") ? { Authorization: "Bearer " + key } : {});
  return { url, key, headers };
}

function bankDetails() {
  const raw = process.env.BANK_DETAILS;
  if (!raw) return null;
  try {
    const b = JSON.parse(raw);
    const keep = ["accountName", "bankName", "accountNumber", "swift", "routingNumber", "iban", "bankAddress",
                  "intermediaryBank", "intermediarySwift", "note"];
    const out = {};
    keep.forEach(function (k) { if (b[k]) out[k] = clean(b[k], 200); });
    return out.accountNumber || out.iban ? out : null;
  } catch (e) {
    console.error("[order] BANK_DETAILS is not valid JSON - check the quotes and commas in Vercel");
    return null;
  }
}

// PF- + 6 letters/digits without look-alikes (no 0/O, 1/I/L)
function makeReference() {
  const abc = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
  const bytes = crypto.randomBytes(6);
  let s = "PF-";
  for (let i = 0; i < 6; i++) s += abc[bytes[i] % abc.length];
  return s;
}

async function selfCheck(res) {
  const lines = ["PathForge order check (" + VERSION + ")", ""];
  let allOk = true;
  const say = (ok, t) => { lines.push((ok ? "OK      " : "PROBLEM ") + t); if (!ok) allOk = false; };
  const s = supa();
  say(!!s.url && !!s.key, s.url && s.key ? "Supabase settings are there" : "SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing");
  if (s.url && s.key) {
    try {
      const r = await fetch(s.url + "/rest/v1/orders?select=reference&limit=1", { headers: s.headers });
      say(r.ok, r.ok ? "Table 'orders' found" : "Table 'orders' not found (" + r.status + "). Run internal/supabase-orders.sql in Supabase -> SQL Editor");
    } catch (e) { say(false, "Could not reach Supabase: " + (e && e.message)); }
  }
  const raw = process.env.BANK_DETAILS;
  const b = bankDetails();
  say(!!b, b ? "BANK_DETAILS is set (" + Object.keys(b).join(", ") + ")"
    : raw ? "BANK_DETAILS is set but can't be read: it must be JSON with at least accountNumber or iban"
          : "BANK_DETAILS is missing - customers will be told you send the bank details by email/WhatsApp");
  say(true, "Order emails to you: " + (env("RESEND_API_KEY") && env("ORDER_NOTIFY_EMAIL") ? "on" : "off (optional)"));
  lines.push("", allOk ? "ALL GOOD - orders will save." : "Fix the PROBLEM lines, Redeploy, then open this page again.");
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).send(lines.join("\n"));
}

async function notifyOwner(order) {
  const key = env("RESEND_API_KEY"), to = env("ORDER_NOTIFY_EMAIL");
  if (!key || !to) return;
  const text = [
    "New PathForge order " + order.reference,
    "Plan: " + order.plan + "  ($" + order.amount_usd + ")",
    "Name: " + order.name,
    "Email: " + order.email,
    "Country: " + (order.country || "-"),
    "Organisation / school: " + (order.organisation || "-"),
    "Machine: " + (order.machine || "-"),
    "Note: " + (order.note || "-"),
    "",
    order.amount_usd > 0
      ? "When the money arrives: make_licence_key.bat, then email the key and mark the order paid in Supabase."
      : "Academic request: check the school details, then make_licence_key.bat (tier A).",
  ].join("\n");
  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ from: "PathForge orders <onboarding@resend.dev>", to: [to],
                             subject: "Order " + order.reference + " - " + order.plan, text: text }),
    });
  } catch (e) { console.error("[order] owner email failed: " + (e && e.message)); }
}

module.exports = async function handler(req, res) {
  if (req.method === "GET") return selfCheck(res);
  if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ message: "Use POST." }); }

  const s = supa();
  if (!s.url || !s.key) return res.status(503).json({ error: "not_configured", message: "Online ordering is not connected yet." });

  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};

  // spam trap + too fast to be human: pretend it worked, save nothing
  if (clean(body.company, 200) || Number(body.elapsed) < 2500) {
    return res.status(200).json({ ok: true, reference: makeReference(), amountUsd: PRICES[body.plan] || 0, bank: null });
  }

  const plan = Object.prototype.hasOwnProperty.call(PRICES, body.plan) ? body.plan : "";
  const order = {
    reference: makeReference(),
    plan: plan,
    amount_usd: PRICES[plan],
    name: clean(body.name, 120),
    email: clean(body.email, 200).toLowerCase(),
    country: clean(body.country, 80) || null,
    organisation: clean(body.organisation, 160) || null,
    machine: clean(body.machine, 120) || null,
    note: clean(body.note, 600) || null,
    status: plan === "Academic" ? "academic_review" : "awaiting_payment",
  };
  if (!plan) return res.status(400).json({ message: "Choose a plan." });
  if (!order.name) return res.status(400).json({ message: "Enter the name for the licence." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.email)) return res.status(400).json({ message: "Enter a valid email address - the key is sent there." });
  if (plan === "Academic" && !order.organisation) return res.status(400).json({ message: "Enter your school, college or university." });
  if (body.terms !== true) return res.status(400).json({ message: "Please accept the terms and refund policy." });

  const tsSecret = env("TURNSTILE_SECRET_KEY");
  if (tsSecret) {
    try {
      const form = new URLSearchParams();
      form.append("secret", tsSecret);
      form.append("response", clean(body.token, 4096));
      const v = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
      const out = await v.json();
      if (!out.success && !body.tsFailed) return res.status(400).json({ message: "The security check didn't pass. Please complete it again and resend." });
    } catch (e) { /* Cloudflare unreachable: accept, the order is checked by a person anyway */ }
  }

  // save (try again with a new reference in the very rare case it already exists)
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(s.url + "/rest/v1/orders", {
        method: "POST",
        headers: Object.assign({ "Content-Type": "application/json", Prefer: "return=minimal" }, s.headers),
        body: JSON.stringify(order),
      });
      if (r.ok) {
        await notifyOwner(order);
        return res.status(200).json({ ok: true, reference: order.reference, amountUsd: order.amount_usd,
                                      plan: plan, bank: order.amount_usd > 0 ? bankDetails() : null });
      }
      if (r.status === 409) { order.reference = makeReference(); continue; }
      let detail = ""; try { detail = (await r.text()).slice(0, 300); } catch (e) { /* ignore */ }
      console.error("[order] Supabase said " + r.status + " " + detail);
      return res.status(502).json({ message: "Your order wasn't saved (error db_" + r.status + "). Please try again, or message us on WhatsApp." });
    } catch (e) {
      console.error("[order] could not reach Supabase - " + (e && e.message));
      return res.status(502).json({ message: "Your order wasn't saved (server unreachable). Please try again in a minute." });
    }
  }
  return res.status(502).json({ message: "Please try again." });
};
