# Tokenized — Currency Expansion (Tier 1) Design Spec — v3

> Expand conversion from USD-only to **the ~25 most common web currencies**, pegged to tokens via a **static, bundled, approximate FX table** updated per extension version. No network calls. Zero-build, forkable.

- **Extends & supersedes:** `2026-07-07-tokenized-design.md`. This spec **reverses that spec's §1 "USD only" non-goal** — when this ships, that line and its `CA$`/`€`/`£` exclusions are updated. Called out explicitly because it is a locked decision being changed.
- **Spec date:** 2026-07-08 · **Revision:** v3 (after adversarial pass 2). **Status:** pass-2 blockers closed below; empirical re-verify then TDD build.
- **v3 changelog (what pass 2 forced):** (1) `HAS_CURRENCY_HINT` is now defined concretely and provably catches ISO-only text like `50 GBP` (§6); (2) suffix-currency ranges (`5 €-10 €`) no longer go negative on an ASCII hyphen (§4.3); (3) ISO acronym collisions (`CAD`, `ILS`) excluded (§3); (4) ASCII apostrophe stripped and the dead `comma-decimal` branch removed (§4.1); (5) a following magnitude word biases an ambiguous separator toward decimal (§4.3); (6) bare `Fr` prefix dropped (§3); (7) ISO-only currencies documented (§5).
- **Confirmed constraints (Brian):** no live FX; approximate is fine; the FX table ships in the extension and is refreshed via versioned auto-updates; goal is broad coverage of real web currency values.
- **v2 changelog (what pass 1 forced):** (1) the `$`-only fast-paths are the feature's kill switch — replaced with a currency-presence gate; (2) separator handling is now **currency-driven**, not a digit-count guess, which is the only way to keep the USD path exact; (3) the "60 tests unchanged" claim was false — the test contract is rewritten honestly; (4) trimmed the suffix/ISO set to kill `TRY`/`Ft` false positives; (5) `¢` moved to suffix; (6) space→NBSP-only grouping; (7) `content.js` requires real changes (§6).

---

## 1. Goal & success criteria

Any currency amount from the supported set — `£4.99`, `€1.234,56`, `19,99 €`, `¥1200`, `₹500`, `50 GBP`, `CA$20`, `50¢` — is rewritten to its token equivalent:

```
usd    = amount × fxToUsd[currency]     // FX pre-multiply; fxToUsd["USD"] = 1
tokens = round( usd × tokensPerDollar )  // peg unchanged
```

"All currencies" in practice = the **~25 highest-prevalence web currencies** (§5). Long-tail ISO 4217 is a fork.

**Done when:**
1. The supported currencies convert on real pages, including **amazon.co.uk** (`£`, via the `.a-offscreen` adapter) and a **euro page written EU-style** (`1.234,56 €`).
2. **USD conversion *outcomes* are unchanged.** Every existing USD test passes untouched **except** the two negative-assertion tests that pin "non-USD → no match" (`convert.test.js`: *"non-USD currency prefixes are rejected"*, *"non-dollar currency symbols are ignored"*) — those are **intentionally rewritten** to assert the new behavior. No other USD test changes. (See §7 — the old "60 tests unchanged" promise was self-contradictory and is retired.)
3. New `node --test` cases pin every symbol, both symbol positions, ISO codes, `$`-variant disambiguation, the separator conventions per currency, collision defaults, `¢`, and FX math.
4. The popup surfaces that non-USD converts at approximate rates with the `FX_AS_OF` date.

---

## 2. Conversion pipeline & match shape

Match `value` becomes the **amount in the source currency**; a `currency` field (ISO code) is added. `formatToken` multiplies by `fxToUsd[currency]` before the peg.

```
{ start, end, raw, numericRaw, value /* source-currency amount */, currency /* "EUR" */, sign, wrapper }
```

- `fxToUsd["USD"] = 1`, so `$5` → USD 5 → identical output to today.
- New thin helper `amountToTokens(value, currency, settings) = dollarsToTokens(value × fxToUsd[currency], tokensPerDollarFor(settings))`. `dollarsToTokens`/`abbreviate` unchanged.

**DOM data attributes (renamed — they no longer only hold USD):** the `.tokenized` span carries `data-raw` (original text incl. symbol, for hover-restore + re-peg), `data-currency`, and `data-amount` (source-currency numeric). Replaces the old `data-usd-raw`/`data-usd-value`. `content.js`, `rePeg`, `unwrapAll`, and their tests update accordingly. (`rePeg` still works by re-parsing `data-raw`, which now round-trips the symbol.)

---

## 3. What the parser recognizes (`parseCurrency`; `parseDollars` kept as alias)

**Prefix symbols (before the number):**
`$`→USD · `£`→GBP · `€`→EUR · `¥`→JPY · `₹`→INR · `₩`→KRW · `₽`→RUB · `₪`→ILS · `₺`→TRY · `฿`→THB · `R$`→BRL. (Bare `Fr` is **dropped** — `Fr 5 minutes` is not money; CHF is reachable via the `CHF` ISO code.)

**`$`-variant disambiguation — explicit, longest-first alternation (NOT a loosened lookbehind):**
`US$`→USD · `C$`/`CA$`→CAD · `A$`/`AU$`→AUD · `NZ$`→NZD · `HK$`→HKD · `S$`→SGD · `MX$`→MXN · `R$`→BRL. Ordering is longest-first (`AU`/`CA`/`MX`/`NZ`/`HK` before bare letters; `US$` distinct from `USD`) so `AU$5` never mis-slices to `A`+`U$5`. A bare `$` not preceded by a known code = **USD**. An unrecognized letter+`$` (`XY$5`) is rejected — **the existing `(?<![A-Za-z$\d.,)])` lookbehind is preserved for the bare-`$` case**; the variant prefixes are matched by explicit alternation *in front of* `$`, not by weakening the lookbehind.

**Suffix symbols (after the number, ≤1 ASCII space, hard word boundary after):**
`€` (`19,99 €`) · `kr`→SEK · `zł`→PLN · `Kč`→CZK · `лв`→BGN. **Dropped from auto-match: `Ft` (= "feet"), `Fr` as a bare suffix (= Friday/Father).** `Fr` matches only as a *prefix* French-franc-style `Fr 5`/`CHF`. `kr` requires strict adjacency (number, ≤1 space, `kr`, boundary).

**`¢` — suffix, cents:** `50¢` / `50 ¢` → **USD × 0.01** (i.e. `value = 0.50`, `currency = "USD"`). It is NOT a prefix.

**ISO codes (3 letters, uppercase, adjacent to the number, ≤1 space, both sides):**
`EUR 50`, `50 GBP`, `USD 5`, `100 SEK`, `50 CHF`… Only codes in the FX table match. **Collision-prone codes are excluded from ISO auto-match** (`ISO_EXCLUDE`) — they still convert via their symbol: `TRY` ("try"/CTA), `TOP`, `SOS`, `GEL`, plus the technical-acronym collisions `CAD` (computer-aided design; reachable via `CA$`) and `ILS` (instrument landing system; reachable via `₪`). The list is a curated constant, tunable per release. An unknown 3-letter run never matches. Because the amount must be directly adjacent (≤1 space) and the code word-boundaried, `"export 3 CAD drawings"` does not convert (CAD excluded), and `"runway 2 ILS"` does not (ILS excluded).

Magnitude suffixes (`K/M/B/T` letters and `thousand/million/billion/trillion` words) and ranges/sign/paren all still apply, now positioned relative to whichever side the currency marker is on (§4.3).

---

## 4. Number parsing (the part pass 1 broke)

### 4.1 Separator resolution is **currency-driven**, not a digit-count guess
Because the currency is known once matched, its decimal convention is known. This is what keeps USD byte-for-byte identical.

```
SEP_CONVENTION — two buckets only (the empty comma-decimal bucket from v2 is removed):
  dot-decimal   (‘.’ = decimal, ‘,’ = grouping):
      USD GBP JPY CNY INR CAD AUD NZD HKD SGD MXN KRW THB ILS CHF*   (*CHF: apostrophe = grouping)
  ambiguous     (structural resolver, below) — everything else:
      EUR SEK NOK DKK PLN CZK HUF RUB TRY BRL BGN ZAR

resolve(numStr, currency):
  strip NBSP (U+00A0), narrow-NBSP (U+202F), and BOTH apostrophes (U+2019 ’ and ASCII ') as grouping   # NOT plain ASCII space
  conv = SEP_CONVENTION[currency]  # dot-decimal or ambiguous
  if conv == dot-decimal:    decimal='.', group=','   → strip group, parse         # $3.999 → 3.999, CHF 1'000.50 → 1000.50 (FIX)
  else:  # ambiguous
     if both '.' and ',' present:  the LAST-occurring is decimal, the other grouping   # €1.234,56 → 1234.56
     elif one separator type, occurring once:
         trailing = digits after it
         if len(trailing) == 3:  grouping    # €1.500 → 1500
         else:                    decimal     # €19.99→19.99, €1,50→1.50, €1.2345→1.2345 (FIX: 1,2, or 4+ digits = decimal)
     elif same separator occurs multiple times:  grouping   # €1.234.567 → 1234567
     else: integer
```

**Fixes vs v1:** dot-decimal currencies never lose a decimal (`$3.999`→3.999, `$0.002`→0.002, `$1.2345`→1.2345); the ambiguous single-separator rule now treats **only exactly-3 trailing digits as grouping** (so `1.2345`→decimal, not `12345`).

### 4.2 ASCII space is a token delimiter, never a grouping separator
Localized pages emit NBSP/narrow-NBSP for thousands (`1 234,56`), which §4.1 strips. Plain ASCII space stays the boundary between the number and a suffix symbol (`19,99 €`). This resolves the `1 234,56` ambiguity by decree: NBSP = grouping, space = delimiter. Plain-ASCII-space thousands (`1 234`) are **not** joined into one number (documented limitation, fork territory).

**Build-time correction (found in live/fixture verification):** the amount↔marker gap is `[ NBSP narrow-NBSP]` (ASCII space **or** NBSP U+00A0 **or** narrow-NBSP U+202F), not ASCII-space-only — real EU pages put an NBSP there (`4,99 €`, `50 000 kr`, `100 GBP`). Without it those amounts silently never convert; the hint gate's suffix-token clause carries the same fix. Consequence: an ASCII-space-grouped number abutting a suffix marker (`50 000 kr`) would mis-slice into the trailing fragment (`000 kr` → 0 tokens), so a code-level guard skips a suffix match whose number is immediately preceded by `\d[space]` — `50 000 kr` (ASCII) is left untouched while `50 000 kr` (NBSP) converts to 50000.

### 4.3 numericRaw, magnitude, sign/paren, ranges with a currency on either side
- `numericRaw` = the number substring exactly as written (incl. its separators); `value` is computed by `resolve()` **then** multiplied by any magnitude (`€1.2 million`, `€5B` still expand — magnitude applies after separator resolution).
- **Magnitude-word bias (pass-2 fix):** when a magnitude word/letter immediately follows the number, an *ambiguous* single separator is biased toward **decimal**. Otherwise `€1.234 million` → separator read as grouping → `1234 million` = 1.234 **billion** (1000× high). With the bias, `€1.234 million` → `1.234` × 1e6 = 1.234M. (Dot-decimal currencies are unaffected — the dot is already decimal.)
- **Sign / paren / ranges on either side.** `(5 €)` → wrapper paren; `-5 €` → sign −1; `5 €-10 €` and `5 €–10 €` → **two positive matches**. The current prefix-only logic assumes the symbol precedes the number, so it is restructured. **Suffix-range sign fix (pass-2 blocker):** the negative-sign lookbehind must additionally exclude a preceding **currency symbol** (and the currency symbols already can't start a fresh match), so a `-`/`–` that follows a *complete* amount (`5 €`↓`-10 €`) is a range separator, not the sign of the second endpoint. Without this, `5 €-10 €` parses as `[5, -10]`. Regression gate: the existing `$5-$10`→[5,10], `-$5`→sign −1, `($5)`→paren tests must still pass, AND a new **ASCII-hyphen** suffix-range test (`5 €-10 €`) must yield two positive matches (the v2 spec's en-dash example masked this bug).

---

## 5. FX table (bundled, approximate, dated)

```js
const FX_AS_OF = "2026-07";           // shown in popup
const FX_TO_USD = {                   // 1 unit ≈ N USD (approximate; verified at build)
  USD:1, EUR:1.08, GBP:1.27, JPY:0.0067, CNY:0.14, CAD:0.73, AUD:0.66,
  INR:0.012, BRL:0.18, CHF:1.10, KRW:0.00073, MXN:0.058, RUB:0.011,
  SEK:0.095, NOK:0.093, DKK:0.145, PLN:0.25, TRY:0.031, ILS:0.27,
  ZAR:0.054, HKD:0.128, SGD:0.74, NZD:0.61, THB:0.028, CZK:0.043,
  HUF:0.0028, BGN:0.55
};
```
Refreshed per release. FX drift is invisible at token scale — **but symbol collisions are not drift.** `¥` defaults to JPY; on Chinese sites it is CNY (≈21× off). `kr` defaults to SEK (NOK/DKK ≈1.5×). These are **stable, documented wrong guesses**, not rounding error — the popup/README say so plainly. Locale-based disambiguation is a fork (§7).

**ISO-code-only currencies (pass-2 note):** several table entries have **no symbol** in the prefix/suffix sets and therefore convert *only* via their ISO code: `ZAR` (`R` is too collision-prone to auto-match), `HUF` (`Ft` dropped = "feet"), `NOK`/`DKK` (share the `kr` glyph, which defaults to SEK), and `CNY` (shares `¥`, which defaults to JPY). This is intended — the README lists which currencies are symbol-reachable vs ISO-only so expectations are honest.

---

## 6. Module changes (bigger than v1 claimed)

- **`convert.js`** — generalize the master regex (prefix symbols, longest-first `$`-variants, suffix symbols, gated ISO codes); **replace the `$`-only guard** (`text.indexOf("$") === -1`) with the `HAS_CURRENCY_HINT` pre-check defined below; **replace the value math** (`parseFloat(numericRaw.replace(/,/g,""))`) with `resolve()`; add `FX_TO_USD`/`FX_AS_OF`/`SEP_CONVENTION`/`ISO_EXCLUDE`/`amountToTokens`; keep `parseDollars` alias, `dollarsToTokens`, `abbreviate`.

  **`HAS_CURRENCY_HINT` — concretely defined (pass-2 blocker).** A single precompiled regex; `.test(text)` gates a node the way `indexOf("$")` did, but for every supported currency. It is `symbols ∪ ¢ ∪ word-boundaried FX-table ISO codes (minus ISO_EXCLUDE) ∪ digit-anchored suffix tokens`. The suffix-token clause is required because `kr`/`zł`/`Kč`/`лв` are neither a symbol nor an ISO code — without it, `5 kr` gates out (found during the build):
  ```js
  const SYMBOLS = "$£€¥₹₩₽₪₺฿¢";                     // includes ¢ (else "50¢" is dropped)
  const HINT_CODES = Object.keys(FX_TO_USD).filter(c => !ISO_EXCLUDE.has(c)); // ~24 specific 3-letter strings
  const HAS_CURRENCY_HINT = new RegExp(
    `[${escaped(SYMBOLS)}]|(?<![A-Za-z])(?:${HINT_CODES.join("|")})(?![A-Za-z])|\\d ?(?:kr|zł|Kč|лв)`
  );
  ```
  This **catches ISO-only text** (`"Salary: 50000 GBP"` → `GBP` matches → node parsed) — the case a symbol-only gate would silently drop and re-create the no-op. It does **not** match arbitrary uppercase triples: it fires only on the ~24 exact codes (bounded), so it is not "any `[A-Z]{3}`". **Perf:** one anchored alternation test per text node — a small constant factor over `indexOf` (linear scan, no backtracking hazard: fixed-string alternation, no nested quantifiers). A gate false-positive (e.g. prose containing "USD") only costs one parser run that finds no number-adjacent match — never a wrong conversion. This same constant is used by the `content.js` walk.
- **`content.js`** — **REQUIRES CHANGES** (v1 was wrong to say "zero"): (1) replace the walk fast-path `v.indexOf("$") === -1` with the same `HAS_CURRENCY_HINT` check — otherwise every non-USD node is dropped before parsing and the feature is a silent no-op, incl. amazon.co.uk; (2) rename span attributes to `data-raw`/`data-currency`/`data-amount`; (3) the Amazon `.a-price` adapter already calls the parser on `.a-offscreen`, so it works for `£`/`€` once (1) lands — verify, don't assume.
- **`popup/*`** — FX note line reading `FX_AS_OF`; no toggle (v1 simplicity).
- **`manifest.json`** — bump `version`.
- **Tests** — extend `convert.test.js` heavily; update the two negative tests (§7); update `transform`/Amazon tests for the renamed attributes + a `£` `.a-offscreen` case.

---

## 7. Test contract (honest version)

The v1 "60 tests pass unchanged" was self-contradictory: `convert.test.js` asserts `CA$5`/`€5`/`£5`/`¥5` → **no match**, which the feature must reverse.

- **Rewrite** exactly two tests to assert the new behavior: `CA$5`→CAD 5, `A$5`→AUD 5, `NZ$5`→NZD 5, `€5`→EUR 5, `£5`→GBP 5, `¥5`→JPY 5.
- **All other USD tests pass untouched** — they are the regression gate for "USD outcomes unchanged," especially: grouped/decimal parsing, `/mo` non-absorption, ranges (`$5-$10`→two positive), sign (`-$5`), paren (`($5)`), the `Series B`/`$5B shares` guard, magnitude suffixes, abbreviation boundary, and the Amazon `.a-price` idempotency/round-trip tests.
- The 07-07 spec §1 "USD only" non-goal line is amended on ship.

---

## 8. Non-goals (this tier)

- Live/dynamic FX. · Long-tail currencies beyond the ~25 set. · Per-page `lang`/locale detection (so `¥`→JPY and `kr`→SEK stay fixed defaults). · Plain-ASCII-space thousands (`1 234`) joined into one number (NBSP is handled; ASCII space is not). · Crypto (`₿`). · Non-Amazon split-node amounts (unchanged limitation).

---

## 9. Risks (updated from pass 1)

1. **Ambiguous-currency separator misfire** — `resolve()`'s ambiguous branch still guesses on the single-separator case; `€1.5` (one decimal) vs `€1.500` (grouping) are handled, but a genuine 3-decimal euro (`€1.250` meaning one-and-a-quarter) reads as 1250. Rare; hover-restore is the valve. Pinned by tests.
2. **Symbol-collision value error** (¥ CNY/JPY ≈21×, kr ≈1.5×) — documented default, not drift; stated in popup/README.
3. **Suffix false positives** — mitigated by dropping `Ft`/`Fr`-suffix and strict adjacency; `kr`/`zł`/`Kč`/`лв` remain, pinned with prose-negative tests (`"6 Ft tall"`, `"TRY IT FREE"`, `"kroner"` must NOT match).
4. **Regex backtracking** — ~25 symbol + variant + ISO alternations with optional magnitude and either-side whitespace. **Hard gate:** a benchmark on a synthetic worst-case page (long digit/whitespace runs, no trailing symbol) must show near-linear time before ship; keep alternations longest-first with no nested quantifier over the same whitespace span.
5. **`$`-variant lookbehind** — admitting `CA$`/`AU$` via explicit prefix alternation must NOT reopen `foo$5`/`MYSQL$5`; the bare-`$` lookbehind is preserved and the range/sign/paren tests are regression gates.
6. **`¢` off-by-100** — `50¢`→0.50 USD pinned by test.
7. **`HAS_CURRENCY_HINT` perf** — one regex test per text node replaces `indexOf('$')`; slightly costlier but bounded; benchmark alongside #4.
8. **USD regression via value-math swap** — `resolve()` replaces the comma-strip; every existing USD numeric test is the gate.

---

## 10. Test plan (TDD, `convert.test.js` first)

- Every prefix symbol / `$`-variant (longest-first: `AU$5`→AUD not `A`+`U$5`) / suffix symbol / gated ISO code → correct `currency` + `value`.
- **USD regression (must stay green):** `$3.999`→3.999, `$0.002`→0.002, `$1.2345`→1.2345, `$1,234.56`→1234.56, plus all existing cases.
- Separators by convention: dot-decimal (`£3.999`→3.999); ambiguous EUR (`€1.234,56`→1234.56, `€19,99`→19.99, `€1.500`→1500, `€1.2345`→1.2345, `€1 234,56`→1234.56).
- False-positive negatives: `"6 Ft tall"`, `"TRY IT FREE"`, `"kroner"`, `"Fr. Smith"`, `"Fr 5 minutes"` (bare `Fr` dropped), `"export 3 CAD drawings"` (CAD excluded), `"runway 2 ILS"` (ILS excluded), `"5 CAT"`, `"$5B shares"` (still guarded) → **no currency match** (or USD-only where applicable).
- `HAS_CURRENCY_HINT`: `"Salary: 50000 GBP"` and `"500000 SEK"` gate-in and convert (ISO-only, no symbol); a plain node like `"the cost was high"` gates out.
- `¢` cents; `¥1,50`→150 (JPY dot-decimal, comma=grouping); CHF apostrophe `CHF 1'000.50`→1000.50 and `1'000.50 CHF`; magnitude with non-USD (`€5B`, `€1.2 million`, and the bias case `€1.234 million`→1.234M not 1.234B).
- Sign/paren/range with suffix symbol: `(5 €)`→paren, `-5 €`→sign −1, **`5 €-10 €` (ASCII hyphen)**→[5,10] both positive, `5 €–10 €` (en-dash)→[5,10].
- FX math: `£1`, `€1`, `¥1000`, `₹100`, `50¢` → expected tokens at bundled rates.
- Amazon adapter: a `£`-denominated `.a-offscreen` converts; renamed attributes.
- Backtracking benchmark gate (§9.4).
