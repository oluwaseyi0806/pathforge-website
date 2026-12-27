// admin.js - the owner's admin page (admin.html). All data is shown with textContent,
// never as HTML, so nothing a customer types into the order form can run here.
(function () {
  "use strict";
  var TOKEN_KEY = "pf_admin_token";
  var data = { orders: [], activations: [], controls: [] };
  var SEATS = { A: 1, P: 2, B: 1 };
  var TIER = { A: "Academic", P: "Personal", B: "Business" };
  var $ = function (id) { return document.getElementById(id); };

  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k];
      else if (k === "cls") e.className = attrs[k];
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function day(iso) { return iso ? String(iso).slice(0, 10) : ""; }
  function say(text, ok, where) {
    var m = $(where || "msg"); m.textContent = text || ""; m.className = "msg " + (ok ? "ok" : "bad");
  }

  async function call(body) {
    var token = sessionStorage.getItem(TOKEN_KEY) || "";
    var r = await fetch("/api/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify(body),
    });
    var j = {};
    try { j = await r.json(); } catch (e) { j = { ok: false, message: "The server sent no answer (" + r.status + ")." }; }
    if (r.status === 401) { lock(); say(j.message, false, "login-msg"); throw new Error(j.message); }
    return j;
  }

  async function load() {
    say("Loading...", true);
    var j = await call({ action: "list" });
    if (!j.ok) { say(j.message, false); return; }
    data = j;
    render();
    say("Up to date - " + new Date().toLocaleTimeString(), true);
  }

  async function act(body) {
    try {
      var j = await call(body);
      say(j.message, j.ok);
      if (j.ok) await load();
    } catch (e) { /* message already shown */ }
  }

  // ---------------------------------------------------------------- stats
  function renderStats() {
    var paid = data.orders.filter(function (o) { return o.status === "paid" || o.status === "key_sent"; });
    var waiting = data.orders.filter(function (o) { return o.status === "awaiting_payment" || o.status === "academic_review"; });
    var revenue = paid.reduce(function (a, o) { return a + (o.amount_usd || 0); }, 0);
    var keys = {}; data.activations.forEach(function (a) { keys[a.key_id] = 1; });
    var box = $("stats"); box.textContent = "";
    [["$" + revenue.toLocaleString(), "paid orders (" + paid.length + ")"],
     [String(waiting.length), "orders waiting"],
     [String(Object.keys(keys).length), "keys in use"],
     [String(data.activations.length), "activated PCs"]].forEach(function (s) {
      box.appendChild(el("div", { cls: "stat" }, [el("b", { text: s[0] }), el("span", { text: s[1] })]));
    });
  }

  // ---------------------------------------------------------------- orders
  function renderOrders() {
    var q = $("order-filter").value.trim().toLowerCase();
    var tb = $("orders").querySelector("tbody"); tb.textContent = "";
    data.orders.filter(function (o) {
      return !q || [o.reference, o.name, o.email, o.organisation].join(" ").toLowerCase().indexOf(q) >= 0;
    }).forEach(function (o) {
      var actions = el("div", { cls: "row-actions" });
      if (o.status === "awaiting_payment" || o.status === "academic_review") {
        actions.appendChild(el("button", { text: "Paid", type: "button", onclick: function () {
          act({ action: "order_status", reference: o.reference, status: "paid" }); } }));
      }
      if (o.status !== "key_sent" && o.status !== "refunded" && o.status !== "cancelled") {
        actions.appendChild(el("button", { text: "Key sent", type: "button", cls: "primary", onclick: function () {
          var id = prompt("Key id you emailed (6 letters/digits, from issued_keys.csv):", o.licence_key_id || "");
          if (id === null) return;
          act({ action: "order_status", reference: o.reference, status: "key_sent", licence_key_id: id.trim() }); } }));
      }
      var more = el("select", { "aria-label": "Change status of " + o.reference, onchange: function () {
        var v = more.value; more.value = "";
        if (v && confirm("Set " + o.reference + " to " + v.replace("_", " ") + "?")) {
          act({ action: "order_status", reference: o.reference, status: v });
        }
      } }, [el("option", { value: "", text: "More..." }),
            el("option", { value: "awaiting_payment", text: "Awaiting payment" }),
            el("option", { value: "refunded", text: "Refunded" }),
            el("option", { value: "cancelled", text: "Cancelled" })]);
      actions.appendChild(more);
      tb.appendChild(el("tr", {}, [
        el("td", { text: day(o.created_at) }),
        el("td", {}, [el("code", { text: o.reference })]),
        el("td", { text: o.plan }),
        el("td", { text: String(o.amount_usd) }),
        el("td", {}, [document.createTextNode(o.name || ""), el("span", { cls: "sub", text: o.email || "" }),
                      o.organisation ? el("span", { cls: "sub", text: o.organisation }) : null,
                      o.note ? el("span", { cls: "sub", text: "Note: " + o.note }) : null]),
        el("td", { text: o.country || "" }),
        el("td", {}, [el("span", { cls: "pill " + o.status, text: o.status.replace("_", " ") })]),
        el("td", {}, [o.licence_key_id ? el("code", { text: o.licence_key_id }) : null]),
        el("td", {}, [actions]),
      ]));
    });
    if (!tb.children.length) tb.appendChild(el("tr", {}, [el("td", { colspan: "9", cls: "muted", text: "No orders yet." })]));
  }

  // ---------------------------------------------------------------- keys + PCs
  function renderKeys() {
    var q = $("key-filter").value.trim().toLowerCase();
    var byKey = {};
    data.activations.forEach(function (a) { (byKey[a.key_id] = byKey[a.key_id] || { pcs: [], info: a }).pcs.push(a); });
    data.controls.forEach(function (c) { if (!byKey[c.key_id]) byKey[c.key_id] = { pcs: [], info: { key_id: c.key_id } }; });
    var ctl = {}; data.controls.forEach(function (c) { ctl[c.key_id] = c; });
    var box = $("keys"); box.textContent = "";
    Object.keys(byKey).sort().forEach(function (id) {
      var k = byKey[id], c = ctl[id] || {}, info = k.info;
      var hay = [id, info.customer, info.email].concat(k.pcs.map(function (p) { return p.machine + " " + p.name; })).join(" ");
      if (q && hay.toLowerCase().indexOf(q) < 0) return;
      var normal = SEATS[info.tier] || 1;
      var seats = el("input", { type: "number", min: "1", max: "100", cls: "seats", value: String(c.seats || normal),
                                "aria-label": "Number of PCs for key " + id });
      var save = function (revoked) {
        var n = parseInt(seats.value, 10);
        act({ action: "key_control", key_id: id, revoked: revoked, seats: n === normal ? null : n, note: c.note || "" });
      };
      var used = k.pcs.length + " of " + (c.seats || normal) + " PCs";
      var top = el("div", { cls: "key-top" }, [
        el("span", { cls: "id", text: id }),
        el("span", { cls: "grow" }, [document.createTextNode((info.customer || "") + " "),
          el("span", { cls: "muted", text: [TIER[info.tier] || "", info.email || "", used].filter(Boolean).join("  |  ") })]),
        c.revoked ? el("span", { cls: "pill blocked", text: "BLOCKED" }) : null,
        seats,
        el("button", { type: "button", text: "Save PCs", onclick: function () { save(!!c.revoked); } }),
        c.revoked
          ? el("button", { type: "button", text: "Unblock", onclick: function () { save(false); } })
          : el("button", { type: "button", cls: "danger", text: "Block", onclick: function () {
              if (confirm("Block key " + id + "? Use this after a refund. The program stops working within a month.")) save(true);
            } }),
      ]);
      var list = el("ul", { cls: "pcs" });
      k.pcs.forEach(function (p) {
        list.appendChild(el("li", {}, [
          el("code", { text: p.machine }),
          el("span", { text: p.name || "(no name)" }),
          el("span", { cls: "muted", text: "v" + (p.version || "?") + "  |  first " + day(p.first_seen) + "  |  last seen " + day(p.last_seen) }),
          el("button", { type: "button", text: "Free", onclick: function () {
            if (confirm("Remove PC " + p.machine + " from key " + id + "?")) act({ action: "free_pc", key_id: id, machine: p.machine });
          } }),
        ]));
      });
      box.appendChild(el("div", { cls: "key" }, [top, list]));
    });
    if (!box.children.length) box.appendChild(el("p", { cls: "muted", text: "No activated keys yet." }));
  }

  function render() { renderStats(); renderOrders(); renderKeys(); }

  // ---------------------------------------------------------------- sign-in
  function lock() {
    sessionStorage.removeItem(TOKEN_KEY);
    $("app").hidden = true; $("login").hidden = false; $("refresh").hidden = true; $("logout").hidden = true;
    $("who").textContent = "";
  }
  function unlock() {
    $("app").hidden = false; $("login").hidden = true; $("refresh").hidden = false; $("logout").hidden = false;
    $("who").textContent = "signed in (this tab only)";
    load().catch(function () {});
  }

  $("login-form").addEventListener("submit", function (e) {
    e.preventDefault();
    sessionStorage.setItem(TOKEN_KEY, $("token").value);
    $("token").value = "";
    say("", true, "login-msg");
    unlock();
  });
  $("logout").addEventListener("click", lock);
  $("refresh").addEventListener("click", function () { load().catch(function () {}); });
  $("order-filter").addEventListener("input", renderOrders);
  $("key-filter").addEventListener("input", renderKeys);
  if (sessionStorage.getItem(TOKEN_KEY)) unlock();
})();
