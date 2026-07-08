"use strict";

/**
 * Tokenized — pure conversion core.
 *
 * PURE and dependency-free. Knows nothing about the DOM or Chrome APIs.
 * All lexical interpretation of currency amounts lives here; content.js only
 * consumes the results.
 * Specs: docs/superpowers/specs/2026-07-07-tokenized-design.md (USD MVP) and
 *        docs/superpowers/specs/2026-07-08-currency-expansion-tier1.md (v3, currencies).
 */
(function (root) {
  // --- Peg model -------------------------------------------------------
  const PRESETS = { frontier: 15, mid: 1.5, budget: 0.25 };
  const DEFAULTS = { enabled: true, preset: "mid", customPricePerMillionUsd: 1.5, abbreviate: true };

  // --- FX (approximate, bundled, refreshed per release) ----------------
  const FX_AS_OF = "2026-07";
  const FX_TO_USD = {
    USD: 1, EUR: 1.08, GBP: 1.27, JPY: 0.0067, CNY: 0.14, CAD: 0.73, AUD: 0.66,
    INR: 0.012, BRL: 0.18, CHF: 1.1, KRW: 0.00073, MXN: 0.058, RUB: 0.011,
    SEK: 0.095, NOK: 0.093, DKK: 0.145, PLN: 0.25, TRY: 0.031, ILS: 0.27,
    ZAR: 0.054, HKD: 0.128, SGD: 0.74, NZD: 0.61, THB: 0.028, CZK: 0.043,
    HUF: 0.0028, BGN: 0.55,
  };

  // Currencies whose decimal separator is '.' (grouping ','); everything else
  // is routed through the structural "ambiguous" resolver.
  const DOT_DECIMAL = new Set([
    "USD", "GBP", "JPY", "CNY", "INR", "CAD", "AUD", "NZD", "HKD", "SGD",
    "MXN", "KRW", "THB", "ILS", "CHF",
  ]);

  // 3-letter codes that collide with English words / tech acronyms; excluded
  // from bare-ISO auto-match (they still convert via their symbol).
  const ISO_EXCLUDE = new Set(["TRY", "TOP", "SOS", "GEL", "CAD", "ILS"]);

  const LETTER_MAGNITUDE = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };
  const WORD_MAGNITUDE = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 };
  const SHARE_CLASS_AFTER = /^\s*(?:shares?|series|class(?:es)?)\b/i;

  // --- currency markers ------------------------------------------------
  const SYMBOLS = "$£€¥₹₩₽₪₺฿¢";
  const PREFIX_SYMBOL = {
    "£": "GBP", "€": "EUR", "¥": "JPY", "₹": "INR", "₩": "KRW",
    "₽": "RUB", "₪": "ILS", "₺": "TRY", "฿": "THB",
  };
  const DOLLAR_VARIANT = {
    US: "USD", CA: "CAD", C: "CAD", AU: "AUD", A: "AUD", NZ: "NZD",
    HK: "HKD", MX: "MXN", S: "SGD", R: "BRL",
  };
  const SUFFIX_MARKER = {
    "€": "EUR", "¢": "USD_CENTS", kr: "SEK", "zł": "PLN", "Kč": "CZK", "лв": "BGN",
  };

  const ISO_CODES = Object.keys(FX_TO_USD).filter((c) => !ISO_EXCLUDE.has(c));

  // Node-gate: does this text contain any currency marker worth parsing?
  // symbols ∪ word-boundaried FX ISO codes (minus excludes) ∪ digit-anchored
  // suffix tokens (kr/zł/Kč/лв are neither a symbol nor an ISO code). One test.
  const HAS_CURRENCY_HINT = new RegExp(
    "[" + escapeClass(SYMBOLS) + "]" +
      "|(?<![A-Za-z])(?:" + ISO_CODES.join("|") + ")(?![A-Za-z])" +
      "|\\d[ \\u00a0\\u202f]?(?:kr|zł|Kč|лв)"
  );

  function escapeClass(s) {
    return s.replace(/[\^\]\\-]/g, "\\$&");
  }

  const NUM = "\\d+(?:[.,\\u00a0\\u202f\\u2019']\\d+)*"; // digits + . , NBSP narrow-NBSP apostrophes (NOT ASCII space)
  const LMAG = "([KMBT](?![A-Za-z]))?"; // attached letter magnitude
  const WMAG = "(?:\\s*(thousand|million|billion|trillion)\\b)?";
  const DVAR = "US|CA|AU|NZ|HK|MX|C|A|S|R"; // longest-first
  const PSYM = "[" + escapeClass("£€¥₹₩₽₪₺฿") + "]";
  const ISOALT = ISO_CODES.join("|");
  const SUFTOK = "[€¢]|kr|zł|Kč|лв";
  const SEP = "[ \\u00a0\\u202f]"; // amount↔marker gap: ASCII space, NBSP, or narrow-NBSP

  // Master matcher. Left boundary + sign-guard also excludes currency symbols so
  // a '-' after a complete amount (e.g. "5 €-10 €") reads as a range separator.
  // Five branches; each captures its own number so post-processing knows the form.
  const RE = new RegExp(
    "(?<![A-Za-z$\\d.,)" + escapeClass(SYMBOLS) + "])" +
      "(-)?" + // 1 sign
      "(\\()?" + // 2 open paren
      "(?:" +
        // A: $-family prefix   3 variant  4 '$'  5 num  6 lmag  7 wmag
        "(?:(" + DVAR + ")?(\\$))(" + NUM + ")" + LMAG + WMAG +
      "|" +
        // B: symbol prefix     8 sym  9 num  10 lmag  11 wmag
        "(" + PSYM + ")(" + NUM + ")" + LMAG + WMAG +
      "|" +
        // C: ISO prefix        12 code  13 num  14 lmag  15 wmag
        "(" + ISOALT + ")" + SEP + "?(" + NUM + ")" + LMAG + WMAG + "(?![A-Za-z])" +
      "|" +
        // D: symbol/token suffix  16 num  17 lmag  18 wmag  19 marker
        "(" + NUM + ")" + LMAG + WMAG + SEP + "?(" + SUFTOK + ")" +
      "|" +
        // E: ISO suffix        20 num  21 lmag  22 wmag  23 code
        "(" + NUM + ")" + LMAG + WMAG + SEP + "(" + ISOALT + ")(?![A-Za-z])" +
      ")" +
      "(\\))?", // 24 close paren
    "gi"
  );

  // group index → branch descriptor
  const BRANCHES = [
    { num: 5, lmag: 6, wmag: 7, kind: "dollar", marker: 3, lit: 4 },
    { num: 9, lmag: 10, wmag: 11, kind: "psym", marker: 8 },
    { num: 13, lmag: 14, wmag: 15, kind: "isoPre", marker: 12 },
    { num: 16, lmag: 17, wmag: 18, kind: "suffix", marker: 19 },
    { num: 20, lmag: 21, wmag: 22, kind: "isoSuf", marker: 23 },
  ];

  function currencyOf(desc, m) {
    if (desc.kind === "dollar") {
      const v = m[desc.marker]; // variant letters or undefined
      return { currency: v ? DOLLAR_VARIANT[v.toUpperCase()] : "USD", cents: false };
    }
    if (desc.kind === "psym") return { currency: PREFIX_SYMBOL[m[desc.marker]], cents: false };
    if (desc.kind === "suffix") {
      const cur = SUFFIX_MARKER[m[desc.marker]];
      if (cur === "USD_CENTS") return { currency: "USD", cents: true };
      return { currency: cur, cents: false };
    }
    // ISO prefix/suffix — code is the currency
    return { currency: m[desc.marker].toUpperCase(), cents: false };
  }

  // Resolve a written number string to a numeric value, per §4.1 (currency-driven).
  function resolve(numStr, currency, magnitudeFollows) {
    // strip NBSP / narrow-NBSP / both apostrophes as grouping (NOT ASCII space)
    let s = numStr.replace(/[  ’']/g, "");
    const hasDot = s.indexOf(".") !== -1;
    const hasComma = s.indexOf(",") !== -1;
    if (DOT_DECIMAL.has(currency)) return parseFloat(s.split(",").join(""));
    // ambiguous
    if (hasDot && hasComma) {
      const decimal = s.lastIndexOf(".") > s.lastIndexOf(",") ? "." : ",";
      const group = decimal === "." ? "," : ".";
      return parseFloat(s.split(group).join("").replace(decimal, "."));
    }
    if (hasDot || hasComma) {
      const sep = hasDot ? "." : ",";
      const parts = s.split(sep);
      if (parts.length > 2) return parseFloat(s.split(sep).join("")); // grouping
      const trailing = parts[1] || "";
      // 3 trailing digits = grouping, UNLESS a magnitude word/letter follows (bias decimal)
      if (trailing.length === 3 && !magnitudeFollows) return parseFloat(s.split(sep).join(""));
      return parseFloat(s.replace(sep, "."));
    }
    return parseFloat(s);
  }

  /**
   * parseCurrency(text) -> Match[]
   * Match = { start, end, raw, numericRaw, value, currency, sign, wrapper }
   */
  function parseCurrency(text) {
    if (typeof text !== "string" || !HAS_CURRENCY_HINT.test(text)) return [];
    const out = [];
    RE.lastIndex = 0;
    let m;
    while ((m = RE.exec(text)) !== null) {
      const minus = m[1];
      const open = m[2];
      let close = m[24];
      let start = m.index;
      let end = start + m[0].length;

      const desc = BRANCHES.find((b) => m[b.num] !== undefined);
      if (!desc) continue;

      // Suffix forms: if the number is a trailing fragment of an ASCII/space-
      // grouped number ("50 000 kr" → don't convert just "000 kr"), skip it.
      // NBSP-grouped numbers stay a single token, so they aren't caught here.
      if (desc.kind === "suffix" || desc.kind === "isoSuf") {
        if (/\d[ \u00a0\u202f]$/.test(text.slice(Math.max(0, m.index - 2), m.index))) continue;
      }

      const numericRaw = m[desc.num];
      const letterRaw = m[desc.lmag];
      const wordRaw = m[desc.wmag];
      const { currency, cents } = currencyOf(desc, m);

      // Balance accounting parens: only a matched pair counts.
      if (open && !close) start += 1;
      if (close && !open) {
        end -= 1;
        close = undefined;
      }
      const wrapper = open && close ? "paren" : "none";

      // Magnitude, honoring the share-class guard on the letter suffix.
      let magnitude = 1;
      let letterRejected = false;
      if (letterRaw) {
        const afterIdx = m.index + m[0].lastIndexOf(letterRaw) + letterRaw.length;
        if (!SHARE_CLASS_AFTER.test(text.slice(afterIdx))) {
          magnitude = LETTER_MAGNITUDE[letterRaw.toUpperCase()];
        } else {
          letterRejected = true;
        }
      } else if (wordRaw) {
        magnitude = WORD_MAGNITUDE[wordRaw.toLowerCase()];
      }
      const magnitudeFollows = !!(magnitude !== 1);

      // If the letter suffix was rejected, trim it (and anything after) out.
      if (letterRejected) {
        const base = m[0].lastIndexOf(letterRaw);
        end = m.index + base;
        close = undefined;
      }

      let value = resolve(numericRaw, currency, magnitudeFollows) * magnitude;
      if (cents) value = value * 0.01;
      const sign = minus ? -1 : 1;
      const raw = text.slice(start, end);

      out.push({ start, end, raw, numericRaw, value, currency, sign, wrapper: letterRejected ? "none" : wrapper });
    }
    return out;
  }

  /** dollarsToTokens(usd, tokensPerDollar) -> integer */
  function dollarsToTokens(usd, tokensPerDollar) {
    return Math.round(usd * tokensPerDollar);
  }

  function sig3(v) {
    if (v === 0) return 0;
    const mag = Math.floor(Math.log10(Math.abs(v)));
    const factor = Math.pow(10, 2 - mag);
    return Math.round(v * factor) / factor;
  }

  /** abbreviate(n) -> string */
  function abbreviate(n) {
    if (n < 1000) return String(n);
    const tiers = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]];
    for (let i = 0; i < tiers.length; i++) {
      const [div, suffix] = tiers[i];
      if (n >= div) {
        let v = sig3(n / div);
        let suf = suffix;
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

  function fxFor(currency) {
    return FX_TO_USD[currency] != null ? FX_TO_USD[currency] : 1;
  }

  /** amountToTokens(value, currency, settings) -> integer */
  function amountToTokens(value, currency, settings) {
    return dollarsToTokens(value * fxFor(currency), tokensPerDollarFor(settings));
  }

  /** formatToken(match, settings) -> string */
  function formatToken(match, settings) {
    const tokens = amountToTokens(match.value, match.currency || "USD", settings);
    const body = settings.abbreviate ? abbreviate(tokens) : tokens.toLocaleString("en-US");
    let out = body + " tokens";
    if (match.sign === -1) out = "-" + out;
    if (match.wrapper === "paren") out = "(" + out + ")";
    return out;
  }

  const api = {
    parseCurrency,
    parseDollars: parseCurrency, // backward-compat alias
    resolve,
    dollarsToTokens,
    amountToTokens,
    abbreviate,
    formatToken,
    tokensPerDollarFor,
    fxFor,
    PRESETS,
    DEFAULTS,
    FX_TO_USD,
    FX_AS_OF,
    HAS_CURRENCY_HINT,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TokenizedConvert = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
