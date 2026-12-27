// tests/admin.test.js - admin API: password check, input checks, Supabase calls (fake fetch).
const assert = require("assert");
process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "eyJtest";
const handler = require("../pathforge/api/admin.js");
let pass = 0, fail = 0;
const calls = [];
global.fetch = async (url, opt) => {
  calls.push({ url, method: opt.method, body: opt.body ? JSON.parse(opt.body) : null, prefer: opt.headers.Prefer });
  let body = "[]";
  if (opt.method === "PATCH" && url.includes("PF-AAAAAA")) body = JSON.stringify([{ reference: "PF-AAAAAA" }]);
  if (opt.method === "DELETE" && url.includes("ABC234")) body = JSON.stringify([{ key_id: "ABC234" }]);
  if (opt.method === "POST") body = "";
  return { ok: true, status: 200, text: async () => body };
};
function res() {
  const r = { code: 0, body: null, headers: {} };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
}
async function run(name, req, check) {
  const r = res();
  try { await handler(req, r); check(r); pass++; console.log("PASS  admin  " + name); }
  catch (e) { fail++; console.log("FAIL  admin  " + name + " - " + e.message); }
}
const TOKEN = "correct-horse-battery-staple-123456";
const post = (body, token) => ({ method: "POST", headers: { authorization: "Bearer " + (token || TOKEN) }, body });
(async () => {
  delete process.env.ADMIN_TOKEN;
  await run("switched off without ADMIN_TOKEN", post({ action: "list" }), (r) => assert.strictEqual(r.code, 503));
  process.env.ADMIN_TOKEN = "short";
  await run("too-short ADMIN_TOKEN keeps it off", post({ action: "list" }, "short"), (r) => assert.strictEqual(r.code, 503));
  process.env.ADMIN_TOKEN = TOKEN;
  await run("GET is refused", { method: "GET", headers: {} }, (r) => assert.strictEqual(r.code, 405));
  await run("wrong password is refused", post({ action: "list" }, "nope-nope-nope-nope-nope-nope"), (r) => assert.strictEqual(r.code, 401));
  await run("no password is refused", { method: "POST", headers: {}, body: { action: "list" } }, (r) => assert.strictEqual(r.code, 401));
  await run("list works and is not cached", post({ action: "list" }), (r) => {
    assert.strictEqual(r.code, 200); assert.ok(Array.isArray(r.body.orders)); assert.strictEqual(r.headers["Cache-Control"], "no-store"); });
  await run("bad order reference", post({ action: "order_status", reference: "x;drop", status: "paid" }), (r) => assert.strictEqual(r.code, 400));
  await run("bad status", post({ action: "order_status", reference: "PF-AAAAAA", status: "free" }), (r) => assert.strictEqual(r.code, 400));
  await run("bad key id on order", post({ action: "order_status", reference: "PF-AAAAAA", status: "key_sent", licence_key_id: "ab'1" }), (r) => assert.strictEqual(r.code, 400));
  calls.length = 0;
  await run("key sent saves status, key id and paid date", post({ action: "order_status", reference: "pf-aaaaaa", status: "key_sent", licence_key_id: "abc234" }), (r) => {
    assert.strictEqual(r.code, 200); const c = calls[0];
    assert.strictEqual(c.method, "PATCH"); assert.ok(c.url.endsWith("orders?reference=eq.PF-AAAAAA"));
    assert.strictEqual(c.body.licence_key_id, "ABC234"); assert.ok(c.body.paid_at); });
  await run("unknown order is 404", post({ action: "order_status", reference: "PF-BBBBBB", status: "paid" }), (r) => assert.strictEqual(r.code, 404));
  await run("seats out of range", post({ action: "key_control", key_id: "ABC234", seats: 500 }), (r) => assert.strictEqual(r.code, 400));
  calls.length = 0;
  await run("block a key upserts licence_controls", post({ action: "key_control", key_id: "abc234", revoked: true, seats: 3 }), (r) => {
    assert.strictEqual(r.code, 200); const c = calls[0];
    assert.ok(c.url.includes("licence_controls?on_conflict=key_id")); assert.ok(c.prefer.includes("merge-duplicates"));
    assert.deepStrictEqual([c.body.key_id, c.body.revoked, c.body.seats], ["ABC234", true, 3]); });
  await run("free a PC deletes the activation", post({ action: "free_pc", key_id: "ABC234", machine: "7KQ3-M2XD-PA6F-4TNB" }), (r) => assert.strictEqual(r.code, 200));
  await run("free with a bad PC code", post({ action: "free_pc", key_id: "ABC234", machine: "7KQ3-M2XD-PA9F-4TNB" }), (r) => assert.strictEqual(r.code, 400));
  await run("unknown action", post({ action: "drop_tables" }), (r) => assert.strictEqual(r.code, 400));
  console.log("admin checks: " + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})();
