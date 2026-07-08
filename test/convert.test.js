"use strict";

// Contract for the pure conversion core (src/convert.js).
// Written test-first per the design spec §3 and CLAUDE.md build discipline.
// Zero dependencies — `node --test`.

const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
  parseDollars,
  dollarsToTokens,
  abbreviate,
  formatToken,
  PRESETS,
  DEFAULTS,
} = require("../src/convert.js");

// Helpers ---------------------------------------------------------------
const MID = { enabled: true, preset: "mid", customPricePerMillionUsd: 1.5, abbreviate: true };
const MID_RAW = { ...MID, abbreviate: false };
const FRONTIER = { ...MID, preset: "frontier" };
const BUDGET = { ...MID, preset: "budget" };

const values = (s) => parseDollars(s).map((m) => m.value);
const one = (s) => {
  const ms = parseDollars(s);
  assert.equal(ms.length, 1, `expected exactly one match in ${JSON.stringify(s)}, got ${ms.length}`);
  return ms[0];
};

// parseDollars — plain amounts -----------------------------------------
test("plain dollar amount", () => {
  const m = one("$4.99");
  assert.equal(m.value, 4.99);
  assert.equal(m.raw, "$4.99");
  assert.equal(m.sign, 1);
  assert.equal(m.wrapper, "none");
  assert.equal(m.start, 0);
  assert.equal(m.end, 5);
});

test("cents and small amounts", () => {
  assert.equal(one("$0.75").value, 0.75);
  assert.equal(one("$20").value, 20);
});

test("grouped thousands (western)", () => {
  const m = one("$1,600");
  assert.equal(m.value, 1600);
  assert.equal(m.raw, "$1,600");
  assert.equal(m.numericRaw, "1,600");
});

test("zero amounts", () => {
  assert.equal(one("$0").value, 0);
  assert.equal(one("$0.00").value, 0);
});

test("western grouping, multiple groups", () => {
  assert.equal(one("$1,234,567").value, 1234567);
});

test("indian grouping (strip commas, parse digit run)", () => {
  assert.equal(one("$1,00,000").value, 100000);
  assert.equal(one("$12,34,567").value, 1234567);
});

// parseDollars — letter magnitude suffixes -----------------------------
test("letter suffixes expand when attached", () => {
  assert.equal(one("$2.3B").value, 2_300_000_000);
  assert.equal(one("$1.2M").value, 1_200_000);
  assert.equal(one("$500K").value, 500_000);
  assert.equal(one("$4T").value, 4_000_000_000_000);
  assert.equal(one("$1K").value, 1_000);
});

test("letter suffix expands inside prose", () => {
  const m = one("Revenue hit $2.3B last year");
  assert.equal(m.value, 2_300_000_000);
  assert.equal(m.raw, "$2.3B");
});

test("letter suffix keeps numericRaw as the bare number", () => {
  assert.equal(one("$2.3B").numericRaw, "2.3");
});

// parseDollars — finance false-positive guards (spec §3.2, §3.3) -------
test("detached letter does NOT expand ($5 B)", () => {
  const m = one("$5 B");
  assert.equal(m.value, 5);
  assert.equal(m.raw, "$5");
});

test("share-class context does NOT expand ($5B shares)", () => {
  const m = one("$5B shares");
  assert.equal(m.value, 5);
  assert.equal(m.raw, "$5");
});

test("Series B / Class B without a dollar are not matched", () => {
  assert.equal(parseDollars("Series B").length, 0);
  assert.equal(parseDollars("Class B stock").length, 0);
});

test("bare $5B (no share-class word) still expands", () => {
  assert.equal(one("$5B").value, 5_000_000_000);
});

test("letter glued to a longer word does NOT expand ($5Ballot)", () => {
  const m = one("$5Ballot box");
  assert.equal(m.value, 5);
  assert.equal(m.raw, "$5");
});

// parseDollars — word magnitude suffixes -------------------------------
test("word magnitude suffixes expand", () => {
  const m = one("$1.2 million");
  assert.equal(m.value, 1_200_000);
  assert.equal(m.raw, "$1.2 million");
  assert.equal(one("$3 billion").value, 3_000_000_000);
  assert.equal(one("$4 thousand").value, 4_000);
  assert.equal(one("$2 trillion").value, 2_000_000_000_000);
});

test("word suffix respects word boundary ($4 thousandaire)", () => {
  const m = one("$4 thousandaire");
  assert.equal(m.value, 4);
  assert.equal(m.raw, "$4");
});

// parseDollars — USD normalization -------------------------------------
test("USD spellings are treated as $", () => {
  assert.equal(one("US$5").value, 5);
  assert.equal(one("US$5").raw, "US$5");
  assert.equal(one("USD $5").value, 5);
  assert.equal(one("$5 USD").value, 5);
});

// Rewritten for currency expansion (v3 spec §7): these previously asserted
// "non-USD → no match"; the feature reverses that.
test("dollar-family variants resolve to their currency", () => {
  assert.equal(one("CA$5").currency, "CAD");
  assert.equal(one("A$5").currency, "AUD");
  assert.equal(one("NZ$5").currency, "NZD");
  assert.equal(one("US$5").currency, "USD");
  assert.equal(one("CA$5").value, 5);
});

test("non-dollar currency symbols convert to their currency", () => {
  assert.equal(one("€5").currency, "EUR");
  assert.equal(one("£5").currency, "GBP");
  assert.equal(one("¥5").currency, "JPY");
  assert.equal(parseDollars("no money here").length, 0);
  assert.equal(parseDollars("€5")[0].value, 5);
});

// parseDollars — trailing unit noise not absorbed ----------------------
test("trailing unit noise is not absorbed", () => {
  const a = one("$1,600/mo");
  assert.equal(a.value, 1600);
  assert.equal(a.raw, "$1,600");
  const b = one("$20/month");
  assert.equal(b.value, 20);
  assert.equal(b.raw, "$20");
});

// parseDollars — ranges → two matches ----------------------------------
test("ranges produce two independent matches", () => {
  assert.deepEqual(values("$1,000–$5,000"), [1000, 5000]);
  assert.deepEqual(values("$1,000-$5,000"), [1000, 5000]);
  assert.deepEqual(values("$1K–$5K"), [1000, 5000]);
});

test("range endpoints are both positive (dash is not a sign)", () => {
  const ms = parseDollars("$5-$10");
  assert.equal(ms.length, 2);
  assert.deepEqual(ms.map((m) => m.sign), [1, 1]);
  assert.deepEqual(ms.map((m) => m.value), [5, 10]);
});

// parseDollars — sign / accounting parens ------------------------------
test("leading minus sets sign -1", () => {
  const m = one("-$5");
  assert.equal(m.sign, -1);
  assert.equal(m.value, 5);
  assert.equal(m.raw, "-$5");
  assert.equal(m.wrapper, "none");
});

test("accounting parens set wrapper paren", () => {
  const m = one("($5)");
  assert.equal(m.wrapper, "paren");
  assert.equal(m.value, 5);
  assert.equal(m.sign, 1);
  assert.equal(m.raw, "($5)");
});

// parseDollars — multiple matches in one string ------------------------
test("multiple amounts in a sentence", () => {
  assert.deepEqual(values("Coffee $4.99, rent $1,600, salary $100,000"), [4.99, 1600, 100000]);
});

// dollarsToTokens ------------------------------------------------------
test("dollarsToTokens rounds to whole tokens", () => {
  assert.equal(dollarsToTokens(1, 666667), 666667);
  assert.equal(dollarsToTokens(0, 666667), 0);
  assert.equal(dollarsToTokens(1.5, 4_000_000), 6_000_000);
  assert.equal(dollarsToTokens(4.99, 666667), Math.round(4.99 * 666667));
});

// abbreviate -----------------------------------------------------------
test("abbreviate to <=3 significant figures with K/M/B/T", () => {
  assert.equal(abbreviate(4_990_000), "4.99M");
  assert.equal(abbreviate(1_200_000_000), "1.2B");
  assert.equal(abbreviate(667e12), "667T");
  assert.equal(abbreviate(750_000), "750K");
  assert.equal(abbreviate(1_000), "1K");
  assert.equal(abbreviate(3_326_668), "3.33M");
});

test("abbreviate sub-1000 is raw", () => {
  assert.equal(abbreviate(999), "999");
  assert.equal(abbreviate(0), "0");
  assert.equal(abbreviate(42), "42");
});

test("abbreviate boundary rounds up across tiers (999999 -> 1M)", () => {
  assert.equal(abbreviate(999_999), "1M");
});

test("abbreviate trims trailing zeros", () => {
  assert.equal(abbreviate(2_000_000), "2M");
  assert.equal(abbreviate(1_500_000_000), "1.5B");
});

// peg presets ----------------------------------------------------------
test("presets expose the documented $/M price basis", () => {
  assert.equal(PRESETS.frontier, 15);
  assert.equal(PRESETS.mid, 1.5);
  assert.equal(PRESETS.budget, 0.25);
});

test("defaults match the storage schema", () => {
  assert.deepEqual(DEFAULTS, {
    enabled: true,
    preset: "mid",
    customPricePerMillionUsd: 1.5,
    abbreviate: true,
  });
});

// formatToken ----------------------------------------------------------
test("formatToken default peg (mid-market), abbreviated", () => {
  assert.equal(formatToken(one("$1"), MID), "667K tokens");
  assert.equal(formatToken(one("$4.99"), MID), "3.33M tokens");
});

test("formatToken raw (abbreviation off) uses grouped thousands", () => {
  assert.equal(formatToken(one("$1"), MID_RAW), "666,667 tokens");
});

test("formatToken frontier and budget presets", () => {
  assert.equal(formatToken(one("$1"), FRONTIER), "66.7K tokens");
  assert.equal(formatToken(one("$1"), BUDGET), "4M tokens");
});

test("formatToken custom $/M", () => {
  const custom = { enabled: true, preset: "custom", customPricePerMillionUsd: 2, abbreviate: true };
  assert.equal(formatToken(one("$1"), custom), "500K tokens");
});

test("formatToken reconstructs sign", () => {
  assert.equal(formatToken(one("-$5"), MID), "-3.33M tokens");
});

test("formatToken reconstructs accounting parens", () => {
  assert.equal(formatToken(one("($5)"), MID), "(3.33M tokens)");
});

test("formatToken zero is 0 tokens", () => {
  assert.equal(formatToken(one("$0"), MID), "0 tokens");
  assert.equal(formatToken(one("$0.00"), MID), "0 tokens");
});
