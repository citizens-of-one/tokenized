"use strict";

/**
 * Tokenized — pure conversion core.
 *
 * PURE and dependency-free. Knows nothing about the DOM or Chrome APIs.
 * All lexical interpretation of dollar amounts lives here; content.js only
 * consumes the results. See docs/superpowers/specs/2026-07-07-tokenized-design.md §3.
 */
(function (root) {
  // --- Peg model -------------------------------------------------------
  // Preset value = price basis in USD per 1,000,000 tokens.
  // tokensPerDollar = 1_000_000 / pricePerMillionUsd.
  const PRESETS = { frontier: 15, mid: 1.5, budget: 0.25 };

  const DEFAULTS = {
    enabled: true,
    preset: "mid",
    customPricePerMillionUsd: 1.5,
    abbreviate: true,
  };

  const LETTER_MAGNITUDE = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };
  const WORD_MAGNITUDE = {
    thousand: 1e3,
    million: 1e6,
    billion: 1e9,
    trillion: 1e12,
  };

  // Words that, following a bare letter suffix, signal a stock-class / label
  // context rather than a magnitude ("$5B shares", "Series B", "Class B").
  const SHARE_CLASS_AFTER = /^\s*(?:shares?|series|class(?:es)?)\b/i;

  // Master matcher. Groups:
  //   1 minus  2 open-paren  3 "US"  4 number  5 letter-suffix  6 word-suffix  7 close-paren
  // Lookbehind rejects a `$`/`-`/`(` glued to a letter, digit, or another `$`
  // (kills CA$/A$ prefixes and treats a range dash as a separator, not a sign).
  const RE = new RegExp(
    "(?<![A-Za-z$\\d.,)])" + // hard left boundary
      "(-)?" + // 1: negative sign
      "(\\()?" + // 2: opening accounting paren
      "(US)?" + // 3: US$ marker
      "\\$" +
      "(\\d+(?:,\\d+)*(?:\\.\\d+)?)" + // 4: number, grouped, optional decimal
      "([KMBT](?![A-Za-z]))?" + // 5: attached letter magnitude (not glued to a word)
      "(?:\\s*(thousand|million|billion|trillion)\\b)?" + // 6: word magnitude
      "(\\))?", // 7: closing paren
    "gi"
  );

  /**
   * parseDollars(text) -> Match[]
   * Match = { start, end, raw, numericRaw, value, sign, wrapper }
   */
  function parseDollars(text) {
    if (typeof text !== "string" || text.indexOf("$") === -1) return [];
    const out = [];
    RE.lastIndex = 0;
    let m;
    while ((m = RE.exec(text)) !== null) {
      const [, minus, open, , numericRaw, letterRaw, wordRaw] = m;
      let start = m.index;
      let end = start + m[0].length;
      let close = m[7];

      // Balance the accounting parens: only a matched pair counts.
      if (open && !close) {
        // stray "(" — not ours; drop it from the match
        start += 1;
      }
      if (close && !open) {
        // stray ")" — belongs to surrounding text; drop it
        end -= 1;
        close = undefined;
      }
      const wrapper = open && close ? "paren" : "none";

      // Resolve the letter magnitude, honoring the finance guards.
      let magnitude = 1;
      let letterConsumed = 0;
      if (letterRaw) {
        // index just past the letter in the source
        const afterLetter = text.slice(m.index + m[0].indexOf(letterRaw) + letterRaw.length);
        if (!SHARE_CLASS_AFTER.test(afterLetter)) {
          magnitude = LETTER_MAGNITUDE[letterRaw.toUpperCase()];
          letterConsumed = letterRaw.length;
        }
      } else if (wordRaw) {
        magnitude = WORD_MAGNITUDE[wordRaw.toLowerCase()];
      }

      // If the letter suffix was rejected (guard), trim it (and any word/close
      // that the regex swallowed after it) back out of the match.
      if (letterRaw && letterConsumed === 0) {
        const base = m[0].indexOf(letterRaw);
        end = m.index + base; // stop right after the number
        close = undefined;
      }

      const value = parseFloat(numericRaw.replace(/,/g, "")) * magnitude;
      const sign = minus ? -1 : 1;
      const raw = text.slice(start, end);

      out.push({ start, end, raw, numericRaw, value, sign, wrapper });
    }
    return out;
  }

  /** dollarsToTokens(usd, tokensPerDollar) -> integer */
  function dollarsToTokens(usd, tokensPerDollar) {
    return Math.round(usd * tokensPerDollar);
  }

  // Round to <=3 significant figures.
  function sig3(v) {
    if (v === 0) return 0;
    const mag = Math.floor(Math.log10(Math.abs(v)));
    const factor = Math.pow(10, 2 - mag);
    return Math.round(v * factor) / factor;
  }

  /** abbreviate(n) -> string ("4.99M", "1.2B", "750K", sub-1000 raw) */
  function abbreviate(n) {
    if (n < 1000) return String(n);
    const tiers = [
      [1e12, "T"],
      [1e9, "B"],
      [1e6, "M"],
      [1e3, "K"],
    ];
    for (let i = 0; i < tiers.length; i++) {
      const [div, suffix] = tiers[i];
      if (n >= div) {
        let v = sig3(n / div);
        let suf = suffix;
        // Rounding may push into the next tier (999,999 -> "1M").
        if (v >= 1000 && i > 0) {
          v = sig3(v / 1000);
          suf = tiers[i - 1][1];
        }
        return String(v) + suf;
      }
    }
    return String(n);
  }

  function tokensPerDollarFor(settings) {
    const price =
      settings.preset === "custom"
        ? Number(settings.customPricePerMillionUsd)
        : PRESETS[settings.preset] != null
        ? PRESETS[settings.preset]
        : PRESETS.mid;
    return 1e6 / price;
  }

  /** formatToken(match, settings) -> string ("4.99M tokens", "(4M tokens)") */
  function formatToken(match, settings) {
    const tokens = dollarsToTokens(match.value, tokensPerDollarFor(settings));
    const body = settings.abbreviate ? abbreviate(tokens) : tokens.toLocaleString("en-US");
    let out = body + " tokens";
    if (match.sign === -1) out = "-" + out;
    if (match.wrapper === "paren") out = "(" + out + ")";
    return out;
  }

  const api = {
    parseDollars,
    dollarsToTokens,
    abbreviate,
    formatToken,
    tokensPerDollarFor,
    PRESETS,
    DEFAULTS,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TokenizedConvert = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
