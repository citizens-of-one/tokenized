# Tokenized

**See the whole internet priced in AI tokens.**

Tokenized is a Chrome extension that rewrites every dollar amount on any web page into its equivalent in AI tokens. A `$4.99` latte becomes `~3.3M tokens`. Rent becomes a billion. A `$1B` acquisition becomes `~667 trillion tokens`.

It's a joke. It's also a statement piece. The token is quietly becoming the unit we price intelligence, attention, and work in — and nobody voted on the exchange rate. Tokenized makes that invisible currency visceral by pricing your entire browsing session in it. Turn it on, scroll, and the tenth absurd number you pass is the punchline.

## Why

Everything is being repriced in tokens. We just can't see it yet. Tokenized is a lens: a piece of commentary on the tokenized economy that you install, forget about, and then can't unsee. The gag renders continuously — every price on every page becomes content — and the funniest juxtapositions (a coffee, rent, a salary, a nine-figure acquisition) are meant to be screenshotted.

## How it works

A content script scans the visible text of the page, finds currency amounts (`$4.99`, `$1,600/mo`, `$2.3B`, `$1,000–$5,000`, plus `£ € ¥ ₹` and ~25 other currencies), converts each to a token count at a configurable peg, and replaces it in place. A `MutationObserver` keeps infinite-scroll feeds and single-page apps converted as you go. Hover any converted figure to reveal the original amount — the safety valve for any regex false positive.

Non-USD currencies are normalized to dollars through a bundled static FX table before pegging, so a `€20` price and a `$22` price land on comparable token counts. Split-node price widgets (Amazon's `.a-price`, Amazon Brand Store storefronts) are adapted so they convert cleanly instead of mangling.

The extension makes **no network calls**, holds **no keys**, and collects **nothing**. Everything runs locally in your browser. See the [privacy policy](https://mythos.one/me/citizensofone/32acb4).

## The peg

**Default:** `$1.50 per 1M output tokens → $1 ≈ 666,667 tokens` — a defensible mid-market rate.

The popup lets you swap it: **Frontier**, **Mid-market**, **Budget**, or a **custom `$/M`** you type in. The rate is always visible and cited, because the argument about the "right" rate *is* the engagement. Toggle abbreviation (`13.3M` vs. `13,333,333`) to taste.

| You see | Tokenized shows (default peg) |
|---|---|
| `$4.99` latte | `~3.3M tokens` |
| `$20/month` subscription | `~13.3M tokens` |
| `$1,600` rent | `~1.07B tokens` |
| `$100,000` salary | `~66.7B tokens` |
| `$1B` acquisition | `~667 trillion tokens` |

## Install

The Chrome Web Store listing is **in review**. Until it's live, run the unpacked build — it loads as-is, zero build step:

1. Clone this repo (or download the ZIP and unzip it).
2. Open `chrome://extensions` and enable **Developer mode** (top-right).
3. Click **Load unpacked** and select the repo folder.
4. Open any page with prices. Hover a converted figure to restore the original; open the popup to change the rate.

## Fork this

Tokenized's **code is MIT-licensed and built to be forked.** Text-replacement gags burn fast; the meme outlives its launch week when other people remix it. Some directions worth taking:

- **Other units.** Big Macs. Gallons of gas. Hours of minimum-wage labor. Barrels of oil. Streaming subscriptions.
- **Other token pegs.** Pin it to a specific model's live pricing, or to your own monthly API bill.
- **More currencies and storefronts.** The FX table and the split-node price adapters are the obvious extension points.
- **Firefox / Safari ports.** The core `convert.js` is pure, dependency-free, and portable.

Open a PR or ship your own. That's the point.

## Develop

```
node --test            # run the convert-core + DOM test suite
```

`src/convert.js` is a pure, DOM-free module (parsing, peg math, abbreviation, ranges, currency handling). `src/content.js` owns all DOM interaction and the `MutationObserver`. `src/popup/*` owns the settings UI. Keep the parsing math out of `content.js`. The full design spec lives in [`docs/superpowers/specs/2026-07-07-tokenized-design.md`](docs/superpowers/specs/2026-07-07-tokenized-design.md).

## License & trademark

- **Code:** [MIT](LICENSE). Copyright © 2026 Cooperating Citizens of One Inc.
- **Bundled font:** Archivo is licensed under the SIL Open Font License 1.1 — see [`src/popup/fonts/OFL.txt`](src/popup/fonts/OFL.txt). Its terms govern the font files, not the rest of the code.
- **Name & logo:** the **"Tokenized" name and the split-globe logo are *not* covered by the MIT license.** They're reserved marks of Cooperating Citizens of One Inc. Fork the code freely, but ship your fork under **your own name and mark** — don't call it "Tokenized" or reuse the logo. (You're welcome, of course, to say your project is *a fork of* Tokenized.)

A One Inc studio project. [inc.one](https://inc.one)
