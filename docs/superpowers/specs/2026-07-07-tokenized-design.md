# Tokenized — Design Spec

> **A Chrome extension that rewrites every dollar amount on any web page into its equivalent in AI tokens**, reframing the entire internet in the currency of intelligence — a satirical statement piece engineered to spread.

- **Repo:** `studio-plug-token-dollars`
- **Product (working name):** Tokenized
- **Initiative:** [brianswichkow-c04784](https://mythos.one/me/brianswichkow/c04784)
- **Spec date:** 2026-07-07 · **Build begins:** 2026-07-08
- **Status:** spec approved; refined with an adversarial Codex review; implementation deferred to a separate build agent (TDD)

---

## 1. Objective & Success Criteria

Ship an MV3 Chrome extension that scans the visible text of any page, finds dollar amounts, and replaces each in place with its equivalent AI-token count at a configurable peg. The joke renders continuously — every price on every page becomes content — and the shareable unit is the screenshot of an absurd juxtaposition (`$1B → 667T tokens`).

**Done when:**
1. Loading the unpacked extension in Chrome converts dollar amounts on a normal page (news site, Amazon, a SaaS pricing page, X, a Reddit thread) without breaking layout or page behavior.
2. The popup lets the user turn conversion on/off, pick a rate preset (or enter a custom `$/M`), and toggle abbreviation; changes apply live.
3. The pure conversion module passes a `node --test` suite; a small DOM-transform suite proves idempotency.
4. Repo is published MIT with a README that leads with the "why" and an explicit fork invitation.

**Explicit non-goals (YAGNI — several documented as fork invitations):**
- No network calls / live pricing. Fixed peg presets only.
- No background service-worker logic beyond what storage needs.
- No analytics/telemetry.
- **USD only.** Match `$`-prefixed amounts (and the `US$` / `USD $` / `$5 USD` variants). Do **not** convert non-USD currency prefixes (`CA$`, `A$`, `NZ$`, `€`, `£`, `¥`) — left as a fork.
- **`$`-prefixed only.** Bare ranges/amounts with no `$` (`5–10 dollars`, `five bucks`) are not matched — fork territory.
- **No split-node or superscript cents.** A price rendered across sibling DOM nodes (`<span>$</span><span>4.99</span>`) or with superscript cents (`$4⁹⁹`, `$4<sup>99</sup>`) is text-node-fragmented and out of scope for v1. The regex is text-node-local. (Do not market "every dollar amount" as absolute — it's every dollar amount that lives in a single text node.)

---

## 2. Architecture

**Zero-build, plain-JS MV3 extension.** No bundler, no TS — the *shipped* extension loads unpacked as-is and is maximally forkable. (One test-only devDependency, `linkedom`, is allowed for the DOM idempotency test; it never ships.)

```
studio-plug-token-dollars/
├── manifest.json            # MV3
├── src/
│   ├── convert.js           # PURE logic — parseDollars(), dollarsToTokens(), abbreviate(), formatToken()
│   ├── content.js           # DOM walker + MutationObserver; consumes convert.js + settings
│   ├── content.css          # .tokenized span styling + hover affordance
│   └── popup/
│       ├── popup.html
│       ├── popup.js
│       └── popup.css
├── test/
│   ├── convert.test.js      # node:test, zero-dep — the pure parsing/peg/format contract
│   └── transform.test.js    # node:test + linkedom — DOM walk, skip rules, idempotency, unwrap
├── icons/                   # 16 / 48 / 128 px
├── README.md                # leads with "why"; MIT; "fork this"
├── LICENSE                  # MIT
├── CLAUDE.md
└── docs/superpowers/specs/2026-07-07-tokenized-design.md
```

**Module boundaries**
- `convert.js` — **pure, dependency-free, isolatable.** Knows nothing about the DOM or Chrome APIs. **All lexical interpretation lives here**: parsing returns enough metadata (sign, wrapper, raw) to reconstruct display. UMD tail attaches a single namespace so Node tests import it and the browser sees one global:
  ```js
  (function (root) {
    const api = { parseDollars, dollarsToTokens, abbreviate, formatToken };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.TokenizedConvert = api;
  })(globalThis);
  ```
  **One namespaced global only** (`globalThis.TokenizedConvert`) — never loose `parseDollars`/`abbreviate` globals (collision risk with the extension's own scripts). `content.js` reads `globalThis.TokenizedConvert`.
- `content.js` — owns all DOM interaction: text-node walking, skip rules, span splicing, the `MutationObserver`, and reading/reacting to settings. Calls `TokenizedConvert`; contains **no** parsing math of its own.
- `popup/*` — owns settings UI; writes `chrome.storage.sync`; renders the current peg citation.

**Content-script loading:** manifest lists `src/convert.js` **before** `src/content.js` in `content_scripts.js`; both share the isolated world, so `content.js` finds `globalThis.TokenizedConvert`. No ES-module imports (avoids MV3 module friction and the `web_accessible_resources` exposure a dynamic `import(chrome.runtime.getURL(...))` would require — rejected for forkability/simplicity).

---

## 3. Conversion Core (`convert.js`) — the tested contract

### 3.1 Peg model
Peg is expressed as **`tokensPerDollar`**, derived from a `$/M` price: `tokensPerDollar = 1_000_000 / pricePerMillionUsd`.

| Preset | Price basis | tokensPerDollar | `$1` becomes |
|---|---|---|---|
| Frontier | $15.00 / 1M | 66,667 | ~66.7K tokens |
| **Mid-market (default)** | **$1.50 / 1M** | **666,667** | **~666.7K tokens** |
| Budget | $0.25 / 1M | 4,000,000 | ~4M tokens |
| Custom | user-entered $/M | computed | — |

Default peg **$1.50 / 1M output tokens → $1 ≈ 666,667 tokens** (per the initiative). Rounded to whole tokens.

### 3.2 Functions
- `parseDollars(text) -> Match[]` — find every USD amount in a string. Match shape is explicit so display can be reconstructed:
  ```js
  { start, end, raw, numericRaw, value, sign /* 1 | -1 */, wrapper /* "none" | "paren" */ }
  ```
  Handles:
  - plain: `$4.99`, `$0.75`, `$1,600`
  - grouped thousands, **western and Indian**: `$1,234,567`, `$1,00,000`, `$12,34,567` — strip commas, parse the digit run.
  - **letter magnitude suffixes**, only when *directly attached* to the number and followed by a hard word boundary: `$2.3B`, `$1.2M`, `$500K`, `$4T`. `$5 B` and `$5B` inside `Series B`/`Class B`/`$5B shares` must **not** expand (attachment + boundary rule; add finance false-positive tests).
  - **word magnitude suffixes** (case-insensitive, word-boundary): `$1.2 million`, `$3 billion`, `$4 thousand`, `$2 trillion`.
  - USD spellings: `US$5`, `USD $5`, `$5 USD` → treat as `$5`. Reject `CA$`, `A$`, etc.
  - trailing unit noise it must NOT absorb: `$1,600/mo`, `$20/month` → number is `$1,600` / `$20` only.
  - ranges (both endpoints `$`-prefixed): `$1,000–$5,000`, `$1,000-$5,000`, `$1K–$5K` → **two** independent matches, no double-count.
  - sign/accounting: `-$5` → `sign:-1`; `($5)` → `wrapper:"paren"`. `value` is the magnitude; formatting re-applies sign/paren.
- `dollarsToTokens(usd, tokensPerDollar) -> integer` — `Math.round(usd * tokensPerDollar)`.
- `abbreviate(n) -> string` — `4990000 → "4.99M"`, `1200000000 → "1.2B"`, `667e12 → "667T"`, `750000 → "750K"`; sub-1000 raw. ≤3 sig figs, trailing-zero-trimmed. Pin the boundary (`999999 → "1M"`) with an explicit test.
- `formatToken(match, settings) -> string` — orchestrator: applies peg + abbreviation toggle + sign/wrapper, returns e.g. `"4.99M tokens"`, `"-666.7K tokens"`, `"(4M tokens)"`. Raw mode uses grouped thousands.

### 3.3 Edge cases the test suite must pin
`$0`/`$0.00` → `0 tokens`; the `Series B` / `$5B shares` non-expansion; `US$`/`USD` normalization; western vs Indian grouping; `/mo` non-absorption; ranges → two matches; word suffixes; sign/paren reconstruction; abbreviation boundary; **parser never reads attributes** (only text). DOM idempotency is proven in `transform.test.js`, not here (pure regex can't prove DOM behavior).

---

## 4. Content Script (`content.js`)

**Init (run_at `document_idle`):** run once immediately if `document.body` exists, else on `DOMContentLoaded` (`{ once: true }`), then start observing. Guards against body-absent timing.

**Walk:** `TreeWalker(NodeFilter.SHOW_TEXT)` over `document.body`.

**Skip a text node when** its ancestor chain hits any of:
- structural: `SCRIPT`, `STYLE`, `NOSCRIPT`, `TEXTAREA`, `INPUT`, `SELECT`, `OPTION`, `CODE`, `PRE`, `KBD`, `SAMP`, any `[contenteditable]`
- **code-editor / syntax-highlighter containers** (so `${price}`, `$('...')`, shell `$VAR` in rendered docs aren't converted): elements matching `.hljs`, `[class*="language-"]`, `.token`, `.cm-editor`, `.CodeMirror`, `.monaco-editor`, `.ace_editor`
- any existing `.tokenized` span (double-convert guard)
- nodes with no `$`+digit

**Replace (Trusted-Types safe — never `innerHTML`):** for each `parseDollars()` match, split the text node and insert a span built with DOM APIs:
```js
const span = document.createElement("span");
span.className = "tokenized";
span.dataset.usdRaw = match.raw;        // "$4.99" — original text, for hover-restore AND live re-peg
span.dataset.usdValue = String(match.value); // 4.99 — numeric, for re-peg without re-parsing
span.title = match.raw;                 // hover reveals the original
span.textContent = formatToken(match, settings);
```
`data-usd-raw` (not just the numeric value) is what `unwrapAll()` restores and what live re-peg reads. Never alter `<input>`/`<textarea>` **values**.

**Dynamic pages — `MutationObserver` with a reentrancy guard** (the critical correctness piece: mutating the subtree we observe would otherwise loop forever). Debounce is not enough; use a hard flag plus skip-own-writes:
```js
let internalMutation = false;
const pending = new Set();
let timer = 0;

const observer = new MutationObserver((mutations) => {
  if (internalMutation) return;                      // ignore our own splices
  for (const m of mutations) {
    const el = m.target.nodeType === Node.TEXT_NODE ? m.target.parentElement : m.target;
    if (!el || el.closest?.(".tokenized")) continue; // never reprocess converted content
    if (m.type === "childList")
      for (const n of m.addedNodes) {
        if (n.nodeType === Node.ELEMENT_NODE && !n.closest?.(".tokenized")) pending.add(n);
        else if (n.nodeType === Node.TEXT_NODE && n.parentElement) pending.add(n.parentElement);
      }
    if (m.type === "characterData" && m.target.parentElement) pending.add(m.target.parentElement);
  }
  clearTimeout(timer);
  timer = setTimeout(flush, 200);
});

function withInternalMutation(fn) {
  internalMutation = true;
  try { fn(); } finally { queueMicrotask(() => { internalMutation = false; }); }
}
```
Observe `document.body` with `{ childList: true, subtree: true, characterData: true }`. `flush()` drains `pending` inside `withInternalMutation(...)`.

**Performance guardrails (large SPA / React / virtualized):**
- Per-flush node budget (`MAX_TEXT_NODES_PER_FLUSH = 1000`); overflow re-queues via `requestIdleCallback` (fallback `setTimeout`).
- Treat `.tokenized` as **terminal** on every walk; process only raw sibling text. Never depend on a previous parent identity (virtualized lists recycle nodes).
- The walk is idempotent: re-running never double-converts.

**Settings:** on load, read `chrome.storage.sync`, handling `chrome.runtime.lastError` and falling back to defaults. If disabled, do nothing (and if previously enabled, `unwrapAll()`). Subscribe to `chrome.storage.onChanged`:
- peg/abbreviation change → re-render each `.tokenized` in place from `data-usd-raw` / `data-usd-value` (no re-parse of the page).
- enabled → disabled → `unwrapAll()`: replace each `.tokenized` span with a text node of `data-usd-raw`.
- disabled → enabled → walk and convert.

---

## 5. Popup (`popup/*`)

Reads/writes `chrome.storage.sync`. Controls: **on/off** master toggle · **rate preset** (Frontier / Mid-market default / Budget / Custom) · **custom `$/M`** number input (enabled when Custom) · **abbreviation** toggle · **peg citation** line showing active `$/M` and resulting `$1 ≈ N tokens`.

**Storage discipline** (`storage.sync` has quotas + write-rate limits): store only a tiny settings object; **debounce writes and commit on change/blur, not per keystroke**; validate `customPricePerMillionUsd` locally (positive, finite) before writing.
```js
{ enabled: true, preset: "mid", customPricePerMillionUsd: 1.5, abbreviate: true }
```
Live application: the write triggers `content.js`'s `onChanged` handler in open tabs.

---

## 6. Manifest (MV3) essentials
- `manifest_version: 3`
- `permissions: ["storage"]`. **No `host_permissions`** — a static content script with `matches: ["<all_urls>"]` does not require them (Chrome still shows a broad "read data on all sites" install warning; that's expected, note it in the store listing).
- `content_scripts: [{ matches: ["<all_urls>"], js: ["src/convert.js","src/content.js"], css: ["src/content.css"], run_at: "document_idle" }]`
- `action` → `popup/popup.html`; `icons` 16/48/128.
- First-run defaults written to storage (preset = Mid-market, abbreviation = on, enabled = on).

---

## 7. Testing & Build Order (for the build agent)

**TDD the pure core first.**
- `test/convert.test.js` (`node --test`, **zero deps**) — written before `convert.js`: regex hits/misses, western+Indian grouping, letter + word magnitude suffixes, the `Series B`/`$5B shares` non-expansion, `US$`/`USD` normalization, `/mo` non-absorption, ranges (two matches), sign/paren reconstruction, peg math per preset, abbreviation boundary, raw formatting. Parser must never touch attributes.
- `test/transform.test.js` (`node --test` + **`linkedom`**, test-only devDependency) — DOM walk + skip rules (highlighter containers, inputs, code), span shape (`data-usd-raw`/`data-usd-value`, `textContent` not `innerHTML`), **idempotency** (run transform twice → identical DOM), and `unwrapAll()` round-trips back to the original text.

**Order:**
1. Spec (this doc) → committed.
2. TDD `convert.js` against `convert.test.js` until green.
3. `content.js` + `content.css`; `transform.test.js` for the DOM contract; manual QA on a real page.
4. `popup/*` + storage wiring — verify live re-render + `unwrapAll`.
5. `manifest.json`, `icons/`, `README.md`, `LICENSE`.
6. Load unpacked; QA the five reference pages; capture the screenshot gallery.

**Verification bar:** the extension must be demonstrated converting on a real page (not just green unit tests) before the initiative's end condition is met. Run twice on the same page to prove no double-conversion.

---

## 8. Risks & Guardrails
- **Regex false positives** (dates, code, shell vars, `Series B`, `${...}`) → scoped `$`+digit matching, suffix-attachment rule, highlighter-container skip list, hover-to-restore as the safety valve.
- **Observer feedback loop** → the `internalMutation` reentrancy guard + skip-`.tokenized` (§4). This is the single most likely bug; test it.
- **Trusted-Types / CSP pages** → DOM-API span construction only, never `innerHTML`.
- **storage.sync limits** → debounced, commit-on-change writes; validate custom rate; handle `lastError`.
- **Peg credibility** → rate visible + swappable + cited in popup. The argument *is* engagement.
- **Store review lag** → soft-launch via unpacked/GitHub release while review pends.
- **Layout breakage** from long token strings → abbreviation on by default; `.tokenized` styled to wrap gracefully.
- **Meme half-life** → open-source + forkable + the documented "other units / other currencies / other pegs" fork invitations (Big Macs, gas, minimum-wage hours) extend the tail.
