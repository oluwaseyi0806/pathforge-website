// api/admin.js - the owner's admin page backend (admin.html). Runs on Vercel's servers.
//
// Lets ONLY the owner (who knows ADMIN_TOKEN) see orders and activated PCs and change them:
//   list               orders (newest 200), activations (newest 500), per-key settings
//   order_status       set an order to paid / key_sent / refunded / cancelled, with the key id
//   key_control        block or unblock a key (refunds), or give it more or fewer PCs
//   free_pc            remove one PC from a key (customer's old PC died)
//
// Vercel > Settings > Environment Variables (private, never in files or chat):
//   ADMIN_TOKEN   a long random password only you know (at least 24 characters)
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   (already set)
// Without ADMIN_TOKEN the admin page is switched off.

const crypto = require("crypto");

const STATUSES = ["awaiting_payment", "academic_review", "paid", "key_sent", "refunded", "cancelled"];
const KEY_ID = /^[A-Z2-7]{6}$/;
const MACHINE = /^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/;
const REFERENCE = /^PF-[A-Z0-9]{6}$/;

function env(name) { return String(process.env[name] || "").trim().replace(/^["']|["']$/g, ""); }

function supa() {
  const url = env("SUPABASE_URL").replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const headers = Object.assign({ apikey: key, "Content-Type": "application/json" },
    key.startsWith("eyJ") ? { Authorization: "Bearer " + key } : {});
  return { url, key, headers };
}

// Compare the token in constant time (hashing first makes the lengths equal).
function tokenOk(given) {
  const want = env("ADMIN_TOKEN");
  if (want.length < 24 || typeof given !== "string" || !given) return false;
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(want).digest();
  return crypto.timingSafeEqual(a, b);
}

function send(res, code, body) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.status(code).json(body);
}

async function rest(s, method, path, body, prefer) {
  const headers = Object.assign({}, s.headers, prefer ? { Prefer: prefer } : {});
  const r = await fetch(s.url + "/rest/v1/" + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  if (!r.ok) throw new Error("Supabase " + r.status + ": " + text.slice(0, 200));
  return text ? JSON.parse(text) : null;
}

async function list(s) {
  const [orders, activations, controls] = await Promise.all([
    rest(s, "GET", "orders?select=reference,created_at,plan,amount_usd,name,email,country,organisation,status,paid_at,licence_key_id,note&order=created_at.desc&limit=200"),
    rest(s, "GET", "activations?select=key_id,tier,customer,email,machine,name,version,first_seen,last_seen&order=last_seen.desc&limit=500"),
    rest(s, "GET", "licence_controls?select=key_id,seats,revoked,note,updated_at&order=updated_at.desc&limit=500"),
  ]);
  return { orders, activations, controls };
}

async function orderStatus(s, b) {
  const ref = String(b.reference || "").toUpperCase();
  if (!REFERENCE.test(ref)) return [400, "Order reference looks wrong (PF-XXXXXX)."];
  if (!STATUSES.includes(b.status)) return [400, "Unknown status."];
  const keyId = String(b.licence_key_id || "").toUpperCase().trim();
  if (keyId && !KEY_ID.test(keyId)) return [400, "Key id should be 6 letters/digits (A-Z, 2-7)."];
  const patch = { status: b.status };
  if (keyId) patch.licence_key_id = keyId;
  if (b.status === "paid" || b.status === "key_sent") patch.paid_at = new Date().toISOString();
  const rows = await rest(s, "PATCH", "orders?reference=eq." + encodeURIComponent(ref), patch, "return=representation");
  if (!rows || !rows.length) return [404, "No order with that reference."];
  return [200, "Order " + ref + " is now " + b.status.replace("_", " ") + "."];
}

async function keyControl(s, b) {
  const keyId = String(b.key_id || "").toUpperCase();
  if (!KEY_ID.test(keyId)) return [400, "Key id should be 6 letters/digits (A-Z, 2-7)."];
  const row = { key_id: keyId, revoked: !!b.revoked, updated_at: new Date().toISOString(),
                note: String(b.note || "").slice(0, 300) };
  if (b.seats === null || b.seats === "" || b.seats === undefined) row.seats = null;
  else {
    const n = Number(b.seats);
    if (!Number.isInteger(n) || n < 1 || n > 100) return [400, "PCs must be a whole number from 1 to 100."];
    row.seats = n;
  }
  await rest(s, "POST", "licence_controls?on_conflict=key_id", row, "resolution=merge-duplicates,return=minimal");
  return [200, "Key " + keyId + (row.revoked ? " is BLOCKED" : " is active") +
               (row.seats ? ", " + row.seats + " PC(s)." : ", normal PC count.")];
}

async function freePc(s, b) {
  const keyId = String(b.key_id || "").toUpperCase();
  const machine = String(b.machine || "").toUpperCase();
  if (!KEY_ID.test(keyId) || !MACHINE.test(machine)) return [400, "Key id or PC code looks wrong."];
  const rows = await rest(s, "DELETE", "activations?key_id=eq." + keyId + "&machine=eq." + encodeURIComponent(machine),
                          null, "return=representation");
  if (!rows || !rows.length) return [404, "That PC is not on that key."];
  return [200, "PC " + machine + " removed from key " + keyId + ". The customer can activate another PC."];
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { ok: false, message: "Use the admin page." });
  if (env("ADMIN_TOKEN").length < 24) {
    return send(res, 503, { ok: false, message: "The admin page is off. Add ADMIN_TOKEN (24+ characters) in Vercel." });
  }
  const auth = String(req.headers.authorization || "");
  if (!tokenOk(auth.replace(/^Bearer\s+/i, ""))) {
    await new Promise((r) => setTimeout(r, 700));          // slows down guessing
    return send(res, 401, { ok: false, message: "Wrong admin password." });
  }
  const s = supa();
  if (!s.url || !s.key) return send(res, 503, { ok: false, message: "Supabase settings are missing in Vercel." });
  const b = (req.body && typeof req.body === "object") ? req.body : {};
  try {
    if (b.action === "list") return send(res, 200, Object.assign({ ok: true }, await list(s)));
    const fn = { order_status: orderStatus, key_control: keyControl, free_pc: freePc }[b.action];
    if (!fn) return send(res, 400, { ok: false, message: "Unknown action." });
    const [code, message] = await fn(s, b);
    return send(res, code, { ok: code === 200, message });
  } catch (e) {
    console.error("[admin]", e && e.message);
    return send(res, 502, { ok: false, message: "Database problem: " + (e && e.message) });
  }
};

module.exports._test = { tokenOk, orderStatus, keyControl, freePc };
