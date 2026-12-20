// buy.js - the Buy page: local-currency estimate, plan buttons, order form.
// Orders go to our own server function /api/order (bank details come from there,
// never from the website files). Turnstile spam protection is set up by site.js.
(function () {
  var cfg = window.PATHFORGE_CONFIG || {};
  var wa = String(cfg.whatsappNumber || "").replace(/\D/g, "");
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- plan buttons fill the form ---------- */
  var form = $("ord");
  function setPlan(plan) {
    var r = form.querySelector('input[name=plan][value="' + plan + '"]');
    if (r) { r.checked = true; onPlan(); }
  }
  function onPlan() {
    var plan = form.elements.plan.value;
    var lab = $("ord-org-label"), org = $("ord-org");
    if (plan === "Academic") {
      lab.innerHTML = 'School, college or university <span class="req" aria-hidden="true">*</span>';
      org.required = true;
    } else {
      lab.textContent = plan === "Business" ? "Company (for the invoice)" : "Company (optional)";
      org.required = false;
    }
    $("ord-go").textContent = plan === "Academic" ? "Request my free key" : "Send order";
  }
  document.querySelectorAll("[data-choose]").forEach(function (b) {
    b.addEventListener("click", function () {
      setPlan(b.getAttribute("data-choose"));
      $("order").scrollIntoView({ behavior: "smooth", block: "start" });
      setTimeout(function () { $("ord-name").focus({ preventScroll: true }); }, 450);
    });
  });
  Array.prototype.forEach.call(form.elements.plan, function (r) { r.addEventListener("change", onPlan); });
  var want = (location.hash.match(/plan=(Personal|Business|Academic)/) || [])[1];
  if (want) setPlan(want);
  onPlan();

  /* ---------- local-currency estimate ---------- */
  var NAMES = { NGN: "Nigerian naira", GHS: "Ghanaian cedi", KES: "Kenyan shilling", ZAR: "South African rand",
    EGP: "Egyptian pound", MAD: "Moroccan dirham", XOF: "West African CFA franc", XAF: "Central African CFA franc",
    TZS: "Tanzanian shilling", UGX: "Ugandan shilling", RWF: "Rwandan franc", ETB: "Ethiopian birr",
    EUR: "Euro", GBP: "British pound", CAD: "Canadian dollar", AUD: "Australian dollar", NZD: "New Zealand dollar",
    CHF: "Swiss franc", SEK: "Swedish krona", NOK: "Norwegian krone", DKK: "Danish krone", PLN: "Polish zloty",
    CZK: "Czech koruna", HUF: "Hungarian forint", TRY: "Turkish lira", INR: "Indian rupee", PKR: "Pakistani rupee",
    BDT: "Bangladeshi taka", LKR: "Sri Lankan rupee", CNY: "Chinese yuan", JPY: "Japanese yen", KRW: "South Korean won",
    SGD: "Singapore dollar", MYR: "Malaysian ringgit", IDR: "Indonesian rupiah", THB: "Thai baht", PHP: "Philippine peso",
    VND: "Vietnamese dong", AED: "UAE dirham", SAR: "Saudi riyal", QAR: "Qatari riyal", ILS: "Israeli shekel",
    BRL: "Brazilian real", MXN: "Mexican peso", ARS: "Argentine peso", CLP: "Chilean peso", COP: "Colombian peso", PEN: "Peruvian sol" };
  var REGION_CUR = { NG: "NGN", GH: "GHS", KE: "KES", ZA: "ZAR", EG: "EGP", MA: "MAD", SN: "XOF", CI: "XOF", BJ: "XOF",
    TG: "XOF", CM: "XAF", TZ: "TZS", UG: "UGX", RW: "RWF", ET: "ETB", GB: "GBP", CA: "CAD", AU: "AUD", NZ: "NZD",
    CH: "CHF", SE: "SEK", NO: "NOK", DK: "DKK", PL: "PLN", CZ: "CZK", HU: "HUF", TR: "TRY", IN: "INR", PK: "PKR",
    BD: "BDT", LK: "LKR", CN: "CNY", JP: "JPY", KR: "KRW", SG: "SGD", MY: "MYR", ID: "IDR", TH: "THB", PH: "PHP",
    VN: "VND", AE: "AED", SA: "SAR", QA: "QAR", IL: "ILS", BR: "BRL", MX: "MXN", AR: "ARS", CL: "CLP", CO: "COP", PE: "PEN",
    DE: "EUR", FR: "EUR", IT: "EUR", ES: "EUR", NL: "EUR", BE: "EUR", IE: "EUR", PT: "EUR", AT: "EUR", FI: "EUR", GR: "EUR" };
  var sel = $("cur"), out = $("conv-out"), when = $("conv-time");
  var rates = null;

  function money(v, cur) {
    try { return new Intl.NumberFormat(undefined, { style: "currency", currency: cur, maximumFractionDigits: 0 }).format(v); }
    catch (e) { return cur + " " + Math.round(v).toLocaleString(); }
  }
  function nice(v) {            // round to 2 significant-ish figures so it reads as an estimate
    if (v >= 100000) return Math.round(v / 1000) * 1000;
    if (v >= 1000) return Math.round(v / 10) * 10;
    return Math.round(v);
  }
  function show() {
    var cur = sel.value;
    try { if (cur) localStorage.setItem("pf-cur", cur); } catch (e) { /* private mode */ }
    document.querySelectorAll(".local-est").forEach(function (el) {
      if (!rates || !cur || !rates[cur]) { el.hidden = true; return; }
      el.textContent = "About " + money(nice(Number(el.getAttribute("data-usd")) * rates[cur]), cur) + " today";
      el.hidden = false;
    });
    if (!cur) { out.textContent = "Choose your currency to see an estimate."; return; }
    if (!rates || !rates[cur]) { out.textContent = "No rate for this currency right now."; return; }
    out.textContent = "Personal $299 \u2248 " + money(nice(299 * rates[cur]), cur) +
                      "  \u00b7  Business $800 \u2248 " + money(nice(800 * rates[cur]), cur);
  }
  function fill(list) {
    list.sort(function (a, b) { return (NAMES[a] || a).localeCompare(NAMES[b] || b); });
    list.forEach(function (c) {
      var o = document.createElement("option"); o.value = c; o.textContent = (NAMES[c] || c) + " (" + c + ")"; sel.appendChild(o);
    });
    var saved = ""; try { saved = localStorage.getItem("pf-cur") || ""; } catch (e) { /* ignore */ }
    var region = ((navigator.language || "").split("-")[1] || "").toUpperCase();
    var guess = saved || REGION_CUR[region] || "";
    if (guess && list.indexOf(guess) >= 0) sel.value = guess;
    show();
  }
  sel.addEventListener("change", show);
  fetch("/api/rates").then(function (r) { return r.ok ? r.json() : Promise.reject(); }).then(function (d) {
    rates = d.rates || {};
    if (d.updated) when.textContent = "Rate from " + d.updated.replace(/ \+0000$/, " UTC") + " (open.er-api.com).";
    fill(Object.keys(rates));
  }).catch(function () {
    // no live rate: fall back to the naira rate in site-config.js, if set
    var ngn = Number(cfg.ngnPerUsd || 0);
    if (ngn > 0) { rates = { NGN: ngn }; fill(["NGN"]); when.textContent = "Approximate rate."; }
    else { $("local-price").hidden = true; }
  });

  /* ---------- order form ---------- */
  var loadedAt = Date.now();
  var msg = $("ord-msg"), btn = $("ord-go");
  function say(text, isError) {
    msg.textContent = text; msg.hidden = !text;
    msg.className = "notice" + (isError ? " err" : "");
    msg.setAttribute("role", isError ? "alert" : "status");
  }
  function fieldError(el, text) {
    el.setAttribute("aria-invalid", text ? "true" : "false");
    var id = el.id + "-err", e = $(id);
    if (!text) { if (e) e.remove(); el.removeAttribute("aria-describedby"); return; }
    if (!e) { e = document.createElement("p"); e.id = id; e.className = "small field-err"; (el.closest(".f") || el.closest("label")).appendChild(e); }
    e.textContent = text; el.setAttribute("aria-describedby", id);
  }
  ["ord-name", "ord-email", "ord-org", "ord-ok"].forEach(function (id) {
    var el = $(id);
    el.addEventListener(el.type === "checkbox" ? "change" : "input", function () { fieldError(el, ""); });
  });

  var BANK_LABELS = [["accountName", "Account name"], ["bankName", "Bank"], ["accountNumber", "Account number"],
    ["iban", "IBAN"], ["swift", "SWIFT / BIC"], ["routingNumber", "Routing number"], ["bankAddress", "Bank address"],
    ["intermediaryBank", "Intermediary bank"], ["intermediarySwift", "Intermediary SWIFT"], ["note", "Note"]];

  function done(res, data) {
    var ref = res.reference;
    $("pay-ref").textContent = ref;
    document.querySelectorAll(".js-ref").forEach(function (el) { el.textContent = ref; });
    var paid = res.amountUsd > 0;
    $("pay-money").hidden = !paid; $("pay-free").hidden = paid;
    $("pay-amount").textContent = "US$" + res.amountUsd + " (" + data.plan + " licence)";
    var dl = $("pay-bank"); dl.innerHTML = "";
    var lines = ["PathForge CAM order " + ref, data.plan + " licence: US$" + res.amountUsd, "Payment description: " + ref];
    if (paid && res.bank) {
      BANK_LABELS.forEach(function (p) {
        if (!res.bank[p[0]]) return;
        var dt = document.createElement("dt"); dt.textContent = p[1];
        var dd = document.createElement("dd"); dd.textContent = res.bank[p[0]];
        dl.appendChild(dt); dl.appendChild(dd);
        lines.push(p[1] + ": " + res.bank[p[0]]);
      });
    }
    dl.hidden = !(paid && res.bank); $("pay-nobank").hidden = !(paid && !res.bank);
    $("pay-copy").onclick = function () {
      navigator.clipboard.writeText(lines.join("\n")).then(function () {
        $("pay-copy").textContent = "Copied"; setTimeout(function () { $("pay-copy").textContent = "Copy the details"; }, 1600);
      });
    };
    $("pay-copy").hidden = !paid;
    if (wa) {
      var a = document.querySelector(".js-wa-order");
      a.href = "https://wa.me/" + wa + "?text=" + encodeURIComponent("Hello PathForge, my order reference is " + ref + " (" + data.plan + ").");
      a.hidden = false;
    }
    $("order").hidden = true;
    $("paid").hidden = false;
    $("paybox").focus();
    $("paid").scrollIntoView({ behavior: "smooth", block: "start" });
    if (window.va) window.va("event", { name: "order", plan: data.plan });
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var get = function (n) { return String(form.elements[n].value || "").trim(); };
    var data = { plan: get("plan"), name: get("name"), email: get("email"), country: get("country"),
                 organisation: get("organisation"), machine: get("machine"), note: get("note"),
                 terms: form.elements.terms.checked, company: get("company"), elapsed: Date.now() - loadedAt,
                 token: form._tsToken || "", tsFailed: !!form._tsFailed };
    var problems = [];
    if (!data.name) problems.push([$("ord-name"), "Enter the name for the licence."]);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) problems.push([$("ord-email"), "Enter a valid email, like name@example.com. The key is sent there."]);
    if (data.plan === "Academic" && !data.organisation) problems.push([$("ord-org"), "Enter your school, college or university."]);
    if (!data.terms) problems.push([$("ord-ok"), "Please accept the terms and refund policy."]);
    if (problems.length) {
      problems.forEach(function (p) { fieldError(p[0], p[1]); });
      problems[0][0].focus();
      say("Please fix the " + (problems.length === 1 ? "field" : problems.length + " fields") + " marked in red.", true);
      return;
    }
    say("", false);
    btn.disabled = true; var label = btn.textContent; btn.textContent = "Sending...";
    fetch("/api/order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { return { status: r.status, body: b }; }); })
      .then(function (r) {
        btn.disabled = false; btn.textContent = label;
        if (r.status === 200 && r.body.reference) { done(r.body, data); return; }
        var text = r.body.message || "Your order couldn't be sent.";
        if (wa) text += " You can also order on WhatsApp: +" + wa;
        say(text, true);
        if (form._tsId !== undefined && window.turnstile) window.turnstile.reset(form._tsId);
      })
      .catch(function () {
        btn.disabled = false; btn.textContent = label;
        say("No connection. Check your internet and try again." + (wa ? " Or order on WhatsApp: +" + wa : ""), true);
      });
  });
})();
