// tests/activate.test.js - api/activate.js with a fake Supabase (no network).
// The keys below were made by the PROGRAM's Python code (licence.make_key) with a TEST key pair,
// so this also proves the website reads exactly what the program writes.
const assert = require("assert");
const crypto = require("crypto");
const h = require("../pathforge/api/activate.js");
process.env.LICENCE_PUBLIC_KEY = "03a107bff3ce10be1d70dd18e74bc09967e4d6309ba50d5f1ddc8664125531b8";
process.env.ACTIVATION_SECRET = Buffer.from(Array.from({ length: 32 }, (_, i) => i + 1)).toString("hex");
process.env.SUPABASE_URL = "https://db.test"; process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
const PERSONAL = "PFK1-AAUDC7-CQPRAW-IYJAJ5-RGS7DB-MRQUA6-BOMNXW-27BSGA-ZDMLJR-GIWTEN-34PRAU-EQZSGM-2FLSMH-M3SZ6Y-R2Z7TF-QK2ZEV-SVJC7Z-6S7M5X-RWILNA-BH6MVF-JI7666-CLFODU-K4DOM3-NI43AO-MYTFJU-XPD3V5-QAYVW3-TMWO4W-DPE5RH-BQ";
const BUSINESS = "PFK1-AATDC7-CCPRBG-S6RAJR-2GI7DC-IB4C4Y-3PNV6D-EMBSGY-WTCMRN-GI3XY7-CCJFND-EMZU56-NBJRVD-2JKFAD-YS57BT-J3WHC6-AFWCBN-3IH4G3-67XMAD-6JKEY6-GZ7WBC-QDPMFD-BR7HHQ-HNBJNX-VSNXJJ-WAHS6X-7T7RWG-QIISZM-DLEBY";
const SERVER_PUBLIC = "79b5562e8fe654f94078b112e8a98ba7901f853ae695bed7e0e3910bad049664";

const rows = []; let control = null;
global.fetch = async (url, opts = {}) => {
  const m = opts.method || "GET";
  const ok = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
  if (url.includes("licence_controls")) return ok(control ? [control] : []);
  const key = (url.match(/key_id=eq\.([A-Z2-7]+)/) || [])[1];
  if (m === "GET") return ok(rows.filter(r => r.key_id === key));
  if (m === "POST") { rows.push(JSON.parse(opts.body)); return ok(null, 201); }
  if (m === "DELETE") { const mm = url.match(/machine=eq\.([A-Z2-7-]+)/)[1]; const i = rows.findIndex(r => r.key_id === key && r.machine === mm); if (i >= 0) rows.splice(i, 1); return ok(null, 204); }
  return ok(null, 204);
};
const call = body => new Promise(resolve => {
  const res = { s: 200, setHeader() {}, status(x) { this.s = x; return this; }, json(b) { resolve({ status: this.s, body: b }); }, send(b) { resolve({ status: this.s, body: b }); } };
  h({ method: "POST", body }, res);
});
const verifyCode = (code, keyId, machine) => {
  const { payload, sig } = h._test.unpack("PFA1-", code);
  const pub = crypto.createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(SERVER_PUBLIC, "hex")]), format: "der", type: "spki" });
  const [, id, mach] = payload.toString().split("|");
  return crypto.verify(null, payload, pub, sig) && id === keyId && mach === machine;
};
let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log("PASS " + name); } catch (e) { failed++; console.log("FAIL " + name + " - " + e.message); } };
(async () => {
  const PC1 = "7KQ3-M2XD-PA6F-4TNB", PC2 = "AAAA-BBBB-CCCC-DDDD", PC3 = "EEEE-FFFF-GGGG-HHHH";
  await check("Personal key activates PC 1 with a code only that PC accepts", async () => {
    const r = await call({ action: "activate", key: PERSONAL, machine: PC1, name: "Office" });
    assert.strictEqual(r.status, 200); assert.ok(verifyCode(r.body.activation, "ABC234", PC1)); assert.ok(!verifyCode(r.body.activation, "ABC234", PC2));
  });
  await check("Personal key: PC 2 yes, PC 3 refused with a plain message", async () => {
    assert.strictEqual((await call({ action: "activate", key: PERSONAL, machine: PC2, name: "Laptop" })).status, 200);
    const r = await call({ action: "activate", key: PERSONAL, machine: PC3 });
    assert.strictEqual(r.status, 409); assert.match(r.body.message, /Remove from this PC/);
  });
  await check("same PC again does not use another place", async () => {
    const r = await call({ action: "activate", key: PERSONAL, machine: PC1 }); assert.strictEqual(r.body.used, 2);
  });
  await check("removing PC 2 frees its place for PC 3", async () => {
    await call({ action: "deactivate", key: PERSONAL, machine: PC2 });
    assert.strictEqual((await call({ action: "activate", key: PERSONAL, machine: PC3 })).status, 200);
  });
  await check("Business key: one PC per key", async () => {
    assert.strictEqual((await call({ action: "activate", key: BUSINESS, machine: PC1 })).status, 200);
    assert.strictEqual((await call({ action: "activate", key: BUSINESS, machine: PC2 })).status, 409);
  });
  await check("admin page can give a key more PCs", async () => {
    control = { seats: 3 }; assert.strictEqual((await call({ action: "activate", key: BUSINESS, machine: PC2 })).status, 200); control = null;
  });
  await check("a changed key is refused", async () => {
    assert.strictEqual((await call({ action: "activate", key: PERSONAL.slice(0, -2) + "AA", machine: PC1 })).status, 400);
  });
  await check("bad PC code is refused", async () => {
    assert.strictEqual((await call({ action: "activate", key: PERSONAL, machine: "7KQ3-M2XD-PA9F-4TNB" })).status, 400);
  });
  await check("blocked key: monthly check says revoked, new activations refused", async () => {
    control = { revoked: true };
    assert.strictEqual((await call({ action: "refresh", key: PERSONAL, machine: PC1 })).body.revoked, true);
    assert.strictEqual((await call({ action: "activate", key: PERSONAL, machine: PC1 })).status, 403);
    control = null;
  });
  await check("no ACTIVATION_SECRET: polite 503, nothing saved", async () => {
    const s = process.env.ACTIVATION_SECRET; process.env.ACTIVATION_SECRET = ""; const n = rows.length;
    const r = await call({ action: "activate", key: PERSONAL, machine: "QQQQ-RRRR-SSSS-TTTT" });
    process.env.ACTIVATION_SECRET = s; assert.strictEqual(r.status, 503); assert.strictEqual(rows.length, n);
  });
  console.log(failed ? failed + " failed" : "activation: all passed"); process.exit(failed ? 1 : 0);
})();
