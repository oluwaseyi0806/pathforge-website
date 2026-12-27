// api/activate.js - PathForge CAM licence activation (runs on Vercel's servers).
//
// The program calls this once per PC with its licence key and the PC's code:
//   POST {action: "activate" | "refresh" | "deactivate", key, machine, name, version}
//
//   activate   - checks the key's signature (your PUBLIC licence key), counts the PCs
//                that use the key (Personal 2, Business 1, Academic 1, or what you set on
//                the admin page), and answers with an activation code for that PC,
//                signed with ACTIVATION_SECRET. The program checks that code offline.
//   refresh    - the program's quiet monthly check: is the key blocked/refunded?
//   deactivate - frees the PC's place (customer moves to a new PC).
//
// Vercel > Settings > Environment Variables (private, never in files or chat):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   (already set)
//   ACTIVATION_SECRET   the long line from %USERPROFILE%\PathForge_PRIVATE\activation_key_for_vercel.txt
//   LICENCE_PUBLIC_KEY  optional: your public licence key, if it ever changes (the value below is the default)
// Supabase tables: internal/supabase-licences.sql
// Test the setup: open https://YOUR-SITE/api/activate (shows yes/no only).

const crypto = require("crypto");

// PUBLIC half of the owner's signing key (licence_public_key.py) - safe to publish.
const DEFAULT_PUBLIC_KEY = "82b6df0f1ac47830b104ead5aedb5e07e7fc6fb31d85ef68adf13573376a400d";
const SEATS = { A: 1, P: 2, B: 1 };
const TIERS = { A: "Academic", P: "Personal", B: "Business" };

function env(name) { return String(process.env[name] || "").trim().replace(/^["']|["']$/g, ""); }

function supa() {
  const url = env("SUPABASE_URL").replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const headers = Object.assign({ apikey: key, "Content-Type": "application/json" },
    key.startsWith("eyJ") ? { Authorization: "Bearer " + key } : {});
  return { url, key, headers };
}

// ---------------------------------------------------------------- base32 + keys
const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function b32encode(buf) {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += ABC[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ABC[(value << (5 - bits)) & 31];
  return out;
}
function b32decode(text) {
  let bits = 0, value = 0; const out = [];
  for (const ch of text) {
    const i = ABC.indexOf(ch);
    if (i < 0) throw new Error("bad letter");
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
function publicKeyObject(hex) {
  return crypto.createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(hex, "hex")]),
                                  format: "der", type: "spki" });
}
function privateKeyObject(hex) {
  return crypto.createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(hex, "hex")]),
                                   format: "der", type: "pkcs8" });
}
function unpack(prefix, text) {
  const t = String(text || "").replace(/\s+/g, "").toUpperCase();
  if (!t.startsWith(prefix)) throw new Error("prefix");
  const raw = b32decode(t.slice(prefix.length).replace(/-/g, ""));
  const n = raw.readUInt16BE(0);
  const payload = raw.subarray(2, 2 + n), sig = raw.subarray(2 + n);
  if (payload.length !== n || sig.length !== 64) throw new Error("short");
  return { payload, sig };
}
function pack(prefix, secretHex, payload) {
  const sig = crypto.sign(null, payload, privateKeyObject(secretHex));
  const len = Buffer.alloc(2); len.writeUInt16BE(payload.length);
  const body = b32encode(Buffer.concat([len, payload, sig]));
  const groups = body.match(/.{1,6}/g) || [];
  return prefix + groups.join("-");
}

// -> {tier, name, email, issued, expires, id} or throws Error(plain message)
function readKey(text) {
  let p;
  try { p = unpack("PFK1-", text); } catch (e) { throw new Error("That is not a complete PathForge licence key."); }
  const pub = env("LICENCE_PUBLIC_KEY") || DEFAULT_PUBLIC_KEY;
  if (!crypto.verify(null, p.payload, publicKeyObject(pub), p.sig)) throw new Error("The licence key is not valid.");
  const parts = p.payload.toString("utf8").split("|");
  if (parts.length !== 7 || parts[0] !== "1" || !SEATS[parts[1]]) throw new Error("This key is for a different version of PathForge.");
  const [, tier, name, email, issued, expires, id] = parts;
  if (expires && new Date().toISOString().slice(0, 10) > expires) throw new Error(`This ${TIERS[tier]} key ended on ${expires}.`);
  return { tier, name, email, issued, expires, id };
}

// ---------------------------------------------------------------- self-check page
async function selfCheck(res) {
  const lines = ["PathForge activation check", ""];
  let ok = true;
  const say = (good, t) => { lines.push((good ? "OK      " : "PROBLEM ") + t); if (!good) ok = false; };
  const s = supa();
  say(!!(s.url && s.key), s.url && s.key ? "Supabase settings are there" : "SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing");
  for (const table of ["activations", "licence_controls"]) {
    try {
      const r = await fetch(`${s.url}/rest/v1/${table}?select=key_id&limit=1`, { headers: s.headers });
      say(r.ok, r.ok ? `Table '${table}' found` : `Table '${table}' not found - run internal/supabase-licences.sql in Supabase`);
    } catch (e) { say(false, "Could not reach Supabase"); }
  }
  const secret = env("ACTIVATION_SECRET");
  let pub = "";
  try { pub = crypto.createPublicKey(privateKeyObject(secret)).export({ format: "der", type: "spki" }).subarray(12).toString("hex"); } catch (e) { /* bad */ }
  say(/^[0-9a-f]{64}$/i.test(secret) && !!pub, pub ? `ACTIVATION_SECRET is set (its public half starts ${pub.slice(0, 8)}... - must match the program)`
                                                    : "ACTIVATION_SECRET is missing or not 64 hex letters");
  say(true, "Licence public key starts " + (env("LICENCE_PUBLIC_KEY") || DEFAULT_PUBLIC_KEY).slice(0, 8) + "...");
  lines.push("", ok ? "ALL GOOD - customers can activate." : "Fix the PROBLEM lines, Redeploy, then open this page again.");
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).send(lines.join("\n"));
}

// ---------------------------------------------------------------- handler
module.exports = async function handler(req, res) {
  if (req.method === "GET") return selfCheck(res);
  if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ message: "Use POST." }); }
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};

  const action = String(body.action || "");
  const machine = String(body.machine || "").toUpperCase();
  if (!["activate", "refresh", "deactivate"].includes(action)) return res.status(400).json({ message: "Unknown action." });
  if (!/^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/.test(machine)) return res.status(400).json({ message: "This PC's code is missing. Please update PathForge CAM." });

  let lic;
  try { lic = readKey(body.key); } catch (e) {
    return res.status(action === "refresh" ? 200 : 400).json(action === "refresh" ? { ok: true, revoked: true, message: e.message } : { message: e.message });
  }
  const s = supa();
  const secret = env("ACTIVATION_SECRET");
  if (!s.url || !s.key || !/^[0-9a-f]{64}$/i.test(secret)) {
    return res.status(503).json({ message: "Online activation is not set up yet. Please message us on WhatsApp for an activation code." });
  }
  const pcName = String(body.name || "PC").replace(/[\u0000-\u001f]/g, " ").slice(0, 40);
  const version = String(body.version || "").slice(0, 20);
  const q = (path, opts) => fetch(`${s.url}/rest/v1/${path}`, Object.assign({ headers: s.headers }, opts));

  try {
    // the owner's settings for this key (admin page): more PCs, or blocked
    const cr = await q(`licence_controls?key_id=eq.${encodeURIComponent(lic.id)}&select=seats,revoked,note`);
    const control = cr.ok ? (await cr.json())[0] || {} : {};
    const seats = Number(control.seats) > 0 ? Number(control.seats) : SEATS[lic.tier];

    if (action === "deactivate") {
      await q(`activations?key_id=eq.${encodeURIComponent(lic.id)}&machine=eq.${machine}`, { method: "DELETE" });
      return res.status(200).json({ ok: true });
    }
    if (control.revoked) {
      return res.status(action === "refresh" ? 200 : 403).json(
        { ok: action === "refresh", revoked: true, message: "This licence key has been blocked. Please contact PathForge on WhatsApp." });
    }
    const ar = await q(`activations?key_id=eq.${encodeURIComponent(lic.id)}&select=machine,name,last_seen&order=first_seen.asc`);
    if (!ar.ok) throw new Error("db " + ar.status);
    const rows = await ar.json();
    const here = rows.find(r => r.machine === machine);
    const now = new Date().toISOString();

    if (action === "refresh") {
      if (here) await q(`activations?key_id=eq.${encodeURIComponent(lic.id)}&machine=eq.${machine}`,
                        { method: "PATCH", body: JSON.stringify({ last_seen: now, version }) });
      return res.status(200).json({ ok: true, revoked: false });
    }
    if (!here && rows.length >= seats) {
      const list = rows.map(r => r.name || "a PC").join(", ");
      return res.status(409).json({ message: `This ${TIERS[lic.tier]} key is already active on ${rows.length} PC${rows.length === 1 ? "" : "s"} (${list}), `
        + `the most it allows. On the PC you no longer use, open Help > Licence and click 'Remove from this PC', then try again. `
        + `Lost that PC? Message us on WhatsApp.` });
    }
    if (here) {
      await q(`activations?key_id=eq.${encodeURIComponent(lic.id)}&machine=eq.${machine}`,
              { method: "PATCH", body: JSON.stringify({ last_seen: now, name: pcName, version }) });
    } else {
      const ins = await q("activations", { method: "POST", headers: Object.assign({ Prefer: "return=minimal" }, s.headers),
        body: JSON.stringify({ key_id: lic.id, tier: lic.tier, customer: lic.name.slice(0, 120), email: lic.email.slice(0, 200),
                               machine, name: pcName, version, first_seen: now, last_seen: now }) });
      if (!ins.ok && ins.status !== 409) throw new Error("db " + ins.status);
    }
    const activation = pack("PFA1-", secret, Buffer.from(["1", lic.id, machine, now.slice(0, 10)].join("|"), "ascii"));
    return res.status(200).json({ ok: true, activation, seats, used: here ? rows.length : rows.length + 1 });
  } catch (e) {
    console.error("[activate] " + (e && e.message));
    return res.status(502).json({ message: "The activation server had a problem. Please try again in a few minutes." });
  }
};

module.exports._test = { readKey, pack, unpack, b32encode, b32decode };
