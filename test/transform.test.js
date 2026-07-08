"use strict";

// Contract for the DOM transform in src/content.js (walk + skip rules +
// span splice + idempotency + unwrapAll + rePeg). Uses linkedom as a
// test-only DOM; it never ships. See spec §4 and §7.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { parseHTML } = require("linkedom");

const { convertRoot, unwrapAll, rePeg, SKIP_SELECTOR } = require("../src/content.js");

const MID = { enabled: true, preset: "mid", customPricePerMillionUsd: 1.5, abbreviate: true };
const BUDGET = { ...MID, preset: "budget" };

function dom(inner) {
  const { document } = parseHTML(`<html><body>${inner}</body></html>`);
  return { document, body: document.body };
}
const tokenized = (body) => Array.from(body.querySelectorAll(".tokenized"));

// --- basic conversion --------------------------------------------------
test("converts a dollar amount into a .tokenized span", () => {
  const { body } = dom("<p>Coffee $4.99 today</p>");
  convertRoot(body, MID);
  const spans = tokenized(body);
  assert.equal(spans.length, 1);
  const span = spans[0];
  assert.equal(span.textContent, "3.33M tokens");
  assert.equal(span.getAttribute("data-raw"), "$4.99");
  assert.equal(span.getAttribute("title"), "$4.99");
  assert.equal(span.children.length, 0, "textContent, never innerHTML — no child elements");
  assert.equal(body.querySelector("p").textContent, "Coffee 3.33M tokens today");
});

test("span carries data-raw and data-amount", () => {
  const { body } = dom("<p>$1,600</p>");
  convertRoot(body, MID);
  const span = tokenized(body)[0];
  assert.equal(span.getAttribute("data-raw"), "$1,600");
  assert.equal(span.getAttribute("data-amount"), "1600");
});

test("multiple amounts and ranges each become their own span", () => {
  const { body } = dom("<p>$1,000–$5,000 and $20</p>");
  convertRoot(body, MID);
  const spans = tokenized(body);
  assert.deepEqual(
    spans.map((s) => s.getAttribute("data-amount")),
    ["1000", "5000", "20"]
  );
});

// --- non-USD currencies (the walk gate must not drop them) -------------
test("converts non-USD amounts in the walk", () => {
  const { body } = dom("<p>A latte is £4.99 or 19,99 € or 50 GBP</p>");
  convertRoot(body, MID);
  const spans = tokenized(body);
  assert.equal(spans.length, 3);
  assert.deepEqual(spans.map((s) => s.getAttribute("data-currency")), ["GBP", "EUR", "GBP"]);
  assert.deepEqual(spans.map((s) => s.getAttribute("data-raw")), ["£4.99", "19,99 €", "50 GBP"]);
});

test("Amazon .a-price converts a £-denominated offscreen", () => {
  const { body } = dom(
    '<span class="a-price"><span class="a-offscreen">£4.99</span>' +
      '<span aria-hidden="true"><span class="a-price-symbol">£</span>' +
      '<span class="a-price-whole">4<span class="a-price-decimal">.</span></span>' +
      '<span class="a-price-fraction">99</span></span></span>'
  );
  convertRoot(body, MID);
  const span = body.querySelector('.a-price [aria-hidden="true"] .tokenized');
  assert.ok(span, "£ visible price should convert");
  assert.equal(span.getAttribute("data-currency"), "GBP");
  assert.equal(span.getAttribute("data-raw"), "£4.99");
  assert.equal(body.querySelector(".a-offscreen").textContent, "£4.99");
});

// --- skip rules --------------------------------------------------------
test("skips code / pre / kbd / samp", () => {
  const { body } = dom("<code>$5</code><pre>$6</pre><kbd>$7</kbd><samp>$8</samp>");
  convertRoot(body, MID);
  assert.equal(tokenized(body).length, 0);
  assert.equal(body.querySelector("code").textContent, "$5");
});

test("never alters input value or textarea content", () => {
  const { body } = dom('<textarea>$9</textarea><input value="$10">');
  convertRoot(body, MID);
  assert.equal(tokenized(body).length, 0);
  assert.equal(body.querySelector("textarea").textContent, "$9");
  assert.equal(body.querySelector("input").getAttribute("value"), "$10");
});

test("skips contenteditable", () => {
  const { body } = dom('<div contenteditable="true">$11</div>');
  convertRoot(body, MID);
  assert.equal(tokenized(body).length, 0);
});

test("skips syntax-highlighter / code-editor containers", () => {
  const { body } = dom(
    '<span class="hljs">$12</span>' +
      '<span class="language-js">$13</span>' +
      '<span class="token">$14</span>' +
      '<div class="CodeMirror">$15</div>' +
      '<div class="monaco-editor">$16</div>' +
      '<div class="ace_editor">$17</div>'
  );
  convertRoot(body, MID);
  assert.equal(tokenized(body).length, 0);
});

test("skips real Prism language-* containers", () => {
  const { body } = dom('<div class="language-js">$5</div>');
  convertRoot(body, MID);
  assert.equal(tokenized(body).length, 0);
});

test("does NOT skip when 'language-' is only a substring of an unrelated class", () => {
  // Regression: Wikipedia's Vector skin puts classes like
  // "vector-feature-language-in-header-enabled" on <html>/<body>; an unanchored
  // [class*="language-"] selector would skip the entire page.
  const { body } = dom('<div class="vector-feature-language-in-header-enabled"><p>$5</p></div>');
  convertRoot(body, MID);
  assert.equal(tokenized(body).length, 1);
});

// --- idempotency & double-convert guard --------------------------------
test("running the walk twice produces identical DOM (idempotent)", () => {
  const { body } = dom("<p>Coffee $4.99, rent $1,600, salary $100,000</p>");
  convertRoot(body, MID);
  const once = body.innerHTML;
  convertRoot(body, MID);
  const twice = body.innerHTML;
  assert.equal(twice, once);
});

test("never reprocesses an existing .tokenized span", () => {
  const { body } = dom(
    '<p><span class="tokenized" data-raw="$5" data-amount="5" title="$5">X tokens</span> and $6</p>'
  );
  convertRoot(body, MID);
  const spans = tokenized(body);
  assert.equal(spans.length, 2, "the pre-existing span plus the newly converted $6");
  assert.equal(spans[0].textContent, "X tokens", "pre-existing span left untouched");
});

// --- unwrap & re-peg ---------------------------------------------------
test("unwrapAll restores the original text", () => {
  const { body } = dom("<p>Coffee $4.99 today</p>");
  convertRoot(body, MID);
  unwrapAll(body);
  assert.equal(tokenized(body).length, 0);
  assert.equal(body.querySelector("p").textContent, "Coffee $4.99 today");
});

test("unwrap round-trips ranges, signs and parens", () => {
  const original = "Range $1,000–$5,000, loss -$5, note ($20)";
  const { body } = dom(`<p>${original}</p>`);
  convertRoot(body, MID);
  unwrapAll(body);
  assert.equal(body.querySelector("p").textContent, original);
});

test("rePeg re-renders existing spans from data-raw without re-walking", () => {
  const { body } = dom("<p>$1</p>");
  convertRoot(body, MID);
  assert.equal(tokenized(body)[0].textContent, "667K tokens");
  rePeg(body, BUDGET);
  assert.equal(tokenized(body)[0].textContent, "4M tokens");
  assert.equal(tokenized(body).length, 1, "re-peg mutates in place, adds no spans");
});

// --- Amazon .a-price adapter (split-node price widget) ------------------
const AMZ =
  '<span class="a-price">' +
  '<span class="a-offscreen">$19.99</span>' +
  '<span aria-hidden="true"><span class="a-price-symbol">$</span>' +
  '<span class="a-price-whole">19<span class="a-price-decimal">.</span></span>' +
  '<span class="a-price-fraction">99</span></span>' +
  '</span>';

test("Amazon .a-price: renders tokens into the visible price via .a-offscreen", () => {
  const { body } = dom(AMZ);
  convertRoot(body, MID);
  const vis = body.querySelector('.a-price [aria-hidden="true"]');
  const span = vis.querySelector(".tokenized");
  assert.ok(span, "visible price should contain a .tokenized span");
  assert.equal(span.textContent, "13.3M tokens");
  assert.equal(span.getAttribute("data-raw"), "$19.99");
  assert.equal(span.getAttribute("title"), "$19.99");
});

test("Amazon .a-price: preserves the real amount in .a-offscreen (accessibility)", () => {
  const { body } = dom(AMZ);
  convertRoot(body, MID);
  assert.equal(body.querySelector(".a-offscreen").textContent, "$19.99");
  assert.equal(body.querySelectorAll(".a-price .tokenized").length, 1, "offscreen copy is not also converted");
});

test("Amazon .a-price: idempotent across repeated walks", () => {
  const { body } = dom(AMZ);
  convertRoot(body, MID);
  const once = body.innerHTML;
  convertRoot(body, MID);
  assert.equal(body.innerHTML, once);
  assert.equal(body.querySelectorAll(".tokenized").length, 1);
});

test("Amazon .a-price: falls back to visible fragments when .a-offscreen is empty", () => {
  // Real Amazon variant: some .a-price widgets ship an EMPTY .a-offscreen and
  // carry the amount only in the visible symbol/whole/fraction fragments.
  const { body } = dom(
    '<span class="a-price"><span class="a-offscreen"></span>' +
      '<span aria-hidden="true"><span class="a-price-symbol">$</span>' +
      '<span class="a-price-whole">7<span class="a-price-decimal">.</span></span>' +
      '<span class="a-price-fraction">19</span></span></span>'
  );
  convertRoot(body, MID);
  const span = body.querySelector('.a-price [aria-hidden="true"] .tokenized');
  assert.ok(span, "visible price should convert even with an empty .a-offscreen");
  assert.equal(span.textContent, "4.79M tokens");
  assert.equal(span.getAttribute("data-raw"), "$7.19");
});

test("Amazon .a-price: converts a whole-dollar widget with no .a-offscreen", () => {
  const { body } = dom(
    '<span class="a-price"><span aria-hidden="true">' +
      '<span class="a-price-symbol">$</span><span class="a-price-whole">7</span></span></span>'
  );
  convertRoot(body, MID);
  const span = body.querySelector('.a-price .tokenized');
  assert.ok(span);
  assert.equal(span.getAttribute("data-raw"), "$7");
});

test("Amazon .a-price: unwrapAll restores the visible dollar amount", () => {
  const { body } = dom(AMZ);
  convertRoot(body, MID);
  unwrapAll(body);
  assert.equal(body.querySelectorAll(".tokenized").length, 0);
  assert.equal(body.querySelector('.a-price [aria-hidden="true"]').textContent, "$19.99");
});

// --- Amazon Brand Store "Price__" split-node component -----------------
// Storefront tiles split the price into sibling spans (currency / whole /
// decimal / fraction) with hashed CSS-module classes and NO .a-offscreen
// copy, so neither the text-node walk nor the .a-price adapter catches them.
const STORE_PRICE =
  '<div class="tile"><span>' +
  '<span class="Price__currency__QSapR">$</span>' +
  '<span class="Price__whole__mQGs5">74</span>' +
  '<span class="Price__decimalSeparator__vydon">.</span>' +
  '<span class="Price__fractional__wJiJp">00</span>' +
  "</span></div>";

test("Amazon storefront split price (Price__ component) converts", () => {
  const { body } = dom(STORE_PRICE);
  convertRoot(body, MID);
  const span = body.querySelector(".tokenized");
  assert.ok(span, "split-node storefront price should convert");
  assert.equal(span.getAttribute("data-raw"), "$74.00");
  assert.equal(span.getAttribute("data-currency"), "USD");
  assert.equal(span.textContent, "49.3M tokens");
  assert.equal(body.querySelector('[class*="Price__currency"]'), null, "original currency fragment removed");
});

test("Amazon storefront split price: idempotent", () => {
  const { body } = dom(STORE_PRICE);
  convertRoot(body, MID);
  const once = body.innerHTML;
  convertRoot(body, MID);
  assert.equal(body.innerHTML, once);
  assert.equal(body.querySelectorAll(".tokenized").length, 1);
});

test("split-price adapter is scoped: a bare lone-$ split is left alone", () => {
  // No Price__ hook → not our split widget → must not be touched (avoids
  // false positives on generic "$" + number sibling spans).
  const { body } = dom("<span><span>$</span><span>5</span></span>");
  convertRoot(body, MID);
  assert.equal(body.querySelectorAll(".tokenized").length, 0);
});

// --- exported skip selector sanity ------------------------------------
test("SKIP_SELECTOR covers the guardrail elements", () => {
  for (const sel of ["code", "pre", "textarea", "input", "[contenteditable]", ".tokenized", ".hljs"]) {
    assert.ok(SKIP_SELECTOR.includes(sel), `SKIP_SELECTOR should include ${sel}`);
  }
});
