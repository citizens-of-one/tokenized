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
  assert.equal(span.getAttribute("data-usd-raw"), "$4.99");
  assert.equal(span.getAttribute("title"), "$4.99");
  assert.equal(span.children.length, 0, "textContent, never innerHTML — no child elements");
  assert.equal(body.querySelector("p").textContent, "Coffee 3.33M tokens today");
});

test("span carries data-usd-raw and data-usd-value", () => {
  const { body } = dom("<p>$1,600</p>");
  convertRoot(body, MID);
  const span = tokenized(body)[0];
  assert.equal(span.getAttribute("data-usd-raw"), "$1,600");
  assert.equal(span.getAttribute("data-usd-value"), "1600");
});

test("multiple amounts and ranges each become their own span", () => {
  const { body } = dom("<p>$1,000–$5,000 and $20</p>");
  convertRoot(body, MID);
  const spans = tokenized(body);
  assert.deepEqual(
    spans.map((s) => s.getAttribute("data-usd-value")),
    ["1000", "5000", "20"]
  );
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
    '<p><span class="tokenized" data-usd-raw="$5" data-usd-value="5" title="$5">X tokens</span> and $6</p>'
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

test("rePeg re-renders existing spans from data-usd-raw without re-walking", () => {
  const { body } = dom("<p>$1</p>");
  convertRoot(body, MID);
  assert.equal(tokenized(body)[0].textContent, "667K tokens");
  rePeg(body, BUDGET);
  assert.equal(tokenized(body)[0].textContent, "4M tokens");
  assert.equal(tokenized(body).length, 1, "re-peg mutates in place, adds no spans");
});

// --- exported skip selector sanity ------------------------------------
test("SKIP_SELECTOR covers the guardrail elements", () => {
  for (const sel of ["code", "pre", "textarea", "input", "[contenteditable]", ".tokenized", ".hljs"]) {
    assert.ok(SKIP_SELECTOR.includes(sel), `SKIP_SELECTOR should include ${sel}`);
  }
});
