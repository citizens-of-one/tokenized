"use strict";

// Contract for the currency expansion (v3 spec §10). node:test, zero-dep.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  parseCurrency,
  amountToTokens,
  formatToken,
  HAS_CURRENCY_HINT,
} = require("../src/convert.js");

const MID = { enabled: true, preset: "mid", customPricePerMillionUsd: 1.5, abbreviate: true };
const one = (s) => {
  const ms = parseCurrency(s);
  assert.equal(ms.length, 1, `expected one match in ${JSON.stringify(s)}, got ${ms.length}`);
  return ms[0];
};
const vals = (s) => parseCurrency(s).map((m) => m.value);
const curs = (s) => parseCurrency(s).map((m) => m.currency);

// --- prefix symbols ---------------------------------------------------
test("prefix symbols map to currency", () => {
  assert.deepEqual([one("£4.99").currency, one("£4.99").value], ["GBP", 4.99]);
  assert.equal(one("€5").currency, "EUR");
  assert.equal(one("¥1200").currency, "JPY");
  assert.equal(one("₹500").currency, "INR");
  assert.equal(one("₩5000").currency, "KRW");
  assert.equal(one("₽100").currency, "RUB");
  assert.equal(one("R$20").currency, "BRL");
  assert.equal(one("₪30").currency, "ILS");
  assert.equal(one("฿99").currency, "THB");
});

// --- $-variant disambiguation (longest-first) -------------------------
test("dollar-family variants, longest-first", () => {
  assert.equal(one("US$5").currency, "USD");
  assert.equal(one("CA$5").currency, "CAD");
  assert.equal(one("C$5").currency, "CAD");
  assert.equal(one("AU$5").currency, "AUD");
  assert.equal(one("A$5").currency, "AUD");
  assert.equal(one("NZ$5").currency, "NZD");
  assert.equal(one("HK$5").currency, "HKD");
  assert.equal(one("MX$5").currency, "MXN");
  const au = one("AU$5");
  assert.equal(au.value, 5, "AU$5 must not mis-slice to A + U$5");
  assert.equal(au.raw, "AU$5");
});

// --- suffix symbols / tokens ------------------------------------------
test("suffix symbols and tokens", () => {
  assert.deepEqual([one("19,99 €").currency, one("19,99 €").value], ["EUR", 19.99]);
  assert.equal(one("5 kr").currency, "SEK");
  assert.equal(one("10 zł").currency, "PLN");
  assert.equal(one("50 Kč").currency, "CZK");
  assert.equal(one("20 лв").currency, "BGN");
});

// --- NBSP between amount and suffix marker (real EU pages) ------------
test("NBSP / narrow-NBSP separates amount from a suffix marker", () => {
  assert.equal(one("4,99 €").value, 4.99); // NBSP before €
  assert.equal(one("4,99 €").value, 4.99); // narrow NBSP before €
  assert.equal(one("50 000 kr").currency, "SEK"); // NBSP grouping + NBSP before kr
  assert.equal(one("50 000 kr").value, 50000);
  assert.equal(one("100 GBP").value, 100); // NBSP before ISO code
});

test("ASCII-space-grouped number is not mis-sliced into a suffix fragment", () => {
  // Documented §4.2 limitation: plain ASCII space is NOT a grouping separator.
  // "50 000 kr" must NOT convert to just "000 kr" (0 tokens) — skip it entirely.
  assert.equal(parseCurrency("50 000 kr").length, 0);
  assert.equal(parseCurrency("1 500 SEK").length, 0);
});

// --- ISO codes (gated) ------------------------------------------------
test("ISO codes both sides", () => {
  assert.deepEqual([one("50 GBP").currency, one("50 GBP").value], ["GBP", 50]);
  assert.equal(one("EUR 50").currency, "EUR");
  assert.equal(one("USD 5").currency, "USD");
  assert.equal(one("100 SEK").currency, "SEK");
  assert.equal(one("50 CHF").currency, "CHF");
});

// --- HAS_CURRENCY_HINT gate -------------------------------------------
test("hint gate catches ISO-only text and rejects prose", () => {
  assert.equal(HAS_CURRENCY_HINT.test("Salary: 50000 GBP"), true);
  assert.equal(HAS_CURRENCY_HINT.test("500000 SEK"), true);
  assert.equal(HAS_CURRENCY_HINT.test("the cost was high"), false);
  assert.equal(one("Salary: 50000 GBP").value, 50000);
});

// --- USD regression (must stay exact) ---------------------------------
test("USD dot-decimal keeps all fractional digits", () => {
  assert.equal(one("$3.999").value, 3.999);
  assert.equal(one("$0.002").value, 0.002);
  assert.equal(one("$1.2345").value, 1.2345);
  assert.equal(one("$1,234.56").value, 1234.56);
  assert.equal(one("$1,234,567").value, 1234567);
});

test("dot-decimal currencies never lose the decimal", () => {
  assert.equal(one("£3.999").value, 3.999);
  assert.equal(one("¥1,50").value, 150); // JPY: comma = grouping
  assert.equal(one("CHF 1'000.50").value, 1000.5); // apostrophe grouping stripped
});

// --- ambiguous (EUR) separators ---------------------------------------
test("EUR ambiguous separators resolve correctly", () => {
  assert.equal(one("€1.234,56").value, 1234.56);
  assert.equal(one("€19,99").value, 19.99);
  assert.equal(one("€1.500").value, 1500);
  assert.equal(one("€1.2345").value, 1.2345);
  assert.equal(one("€1.234.567").value, 1234567);
  assert.equal(one("€19.99").value, 19.99);
  assert.equal(one("€1 234,56").value, 1234.56); // NBSP grouping
});

// --- magnitude with non-USD + bias ------------------------------------
test("magnitude suffixes work for non-USD, with separator bias", () => {
  assert.equal(one("€5B").value, 5_000_000_000);
  assert.equal(one("€1.2 million").value, 1_200_000);
  assert.equal(one("€1.234 million").value, 1_234_000); // bias: decimal, not 1234 million
});

// --- cents ------------------------------------------------------------
test("cents suffix is USD × 0.01", () => {
  const m = one("50¢");
  assert.equal(m.currency, "USD");
  assert.equal(m.value, 0.5);
});

// --- sign / paren / range with suffix symbol --------------------------
test("sign, paren, and ranges with a suffix symbol", () => {
  assert.equal(one("(5 €)").wrapper, "paren");
  assert.equal(one("-5 €").sign, -1);
  assert.deepEqual(vals("5 €-10 €"), [5, 10]); // ASCII hyphen → two positives
  assert.deepEqual(parseCurrency("5 €-10 €").map((m) => m.sign), [1, 1]);
  assert.deepEqual(vals("5 €–10 €"), [5, 10]); // en-dash
});

// --- false-positive negatives -----------------------------------------
test("prose and non-currency tokens do not match", () => {
  assert.equal(parseCurrency("6 Ft tall").length, 0);
  assert.equal(parseCurrency("TRY IT FREE").length, 0);
  assert.equal(parseCurrency("kroner").length, 0);
  assert.equal(parseCurrency("Fr. Smith").length, 0);
  assert.equal(parseCurrency("Fr 5 minutes").length, 0);
  assert.equal(parseCurrency("export 3 CAD drawings").length, 0);
  assert.equal(parseCurrency("runway 2 ILS").length, 0);
  assert.equal(parseCurrency("5 CAT").length, 0);
});

// --- FX math ----------------------------------------------------------
test("FX math converts through USD before the peg", () => {
  assert.equal(amountToTokens(1, "GBP", MID), Math.round(1.27 * (1e6 / 1.5)));
  assert.equal(amountToTokens(1, "EUR", MID), Math.round(1.08 * (1e6 / 1.5)));
  assert.equal(amountToTokens(1000, "JPY", MID), Math.round(1000 * 0.0067 * (1e6 / 1.5)));
  assert.equal(amountToTokens(100, "INR", MID), Math.round(100 * 0.012 * (1e6 / 1.5)));
});

test("formatToken end-to-end for a non-USD amount", () => {
  // €1B → 1.08B USD → tokens
  const out = formatToken(one("€1B"), MID);
  assert.match(out, /tokens$/);
  assert.equal(out, formatToken({ value: 1e9, currency: "EUR", sign: 1, wrapper: "none" }, MID));
});

// --- multiple currencies in one string --------------------------------
test("mixed currencies in a sentence", () => {
  assert.deepEqual(curs("Prices: $5, £4, €3"), ["USD", "GBP", "EUR"]);
});
