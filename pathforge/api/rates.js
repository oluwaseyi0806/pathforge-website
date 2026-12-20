// api/rates.js - today's exchange rates for the "about this much in your money"
// line on buy.html. Free source, no key needed: open.er-api.com (ExchangeRate-API).
// Vercel keeps the answer for 6 hours, so the source is asked only a few times a day.
// The price is always charged in US dollars; this is only an estimate for the visitor.

const KEEP = ["NGN", "GHS", "KES", "ZAR", "EGP", "MAD", "XOF", "XAF", "TZS", "UGX", "RWF", "ETB",
              "EUR", "GBP", "CAD", "AUD", "NZD", "CHF", "SEK", "NOK", "DKK", "PLN", "CZK", "HUF", "TRY",
              "INR", "PKR", "BDT", "LKR", "CNY", "JPY", "KRW", "SGD", "MYR", "IDR", "THB", "PHP", "VND",
              "AED", "SAR", "QAR", "ILS", "BRL", "MXN", "ARS", "CLP", "COP", "PEN"];

module.exports = async function handler(req, res) {
  try {
    const r = await fetch("https://open.er-api.com/v6/latest/USD");
    const data = await r.json();
    if (data.result !== "success" || !data.rates) throw new Error("bad answer");
    const rates = {};
    KEEP.forEach(function (c) { if (typeof data.rates[c] === "number") rates[c] = data.rates[c]; });
    res.setHeader("Cache-Control", "public, s-maxage=21600, stale-while-revalidate=86400");
    return res.status(200).json({ base: "USD", updated: data.time_last_update_utc || "", rates: rates });
  } catch (e) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ message: "Rates are not available right now." });
  }
};
