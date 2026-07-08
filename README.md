# Tokenized

**See the whole internet priced in AI tokens.**

Tokenized is a Chrome extension that rewrites every dollar amount on any web page into its equivalent in AI tokens. A `$4.99` latte becomes `~3.3M tokens`. Rent becomes a billion. A `$1B` acquisition becomes `~667 trillion tokens`.

It's a joke. It's also a statement piece. AI's unit of account is the token, and the token is quietly becoming the way we price intelligence, attention, and work. Tokenized makes that invisible currency visceral by pricing your entire browsing session in it.

## Why

Everything is being repriced in tokens. We just can't see it yet. Tokenized is a lens: turn it on, scroll, and watch the absurdity render itself on every page. The tenth number you scroll past is the punchline.

## How it works

A content script scans the visible text of the page, finds dollar amounts (`$4.99`, `$1,600/mo`, `$2.3B`, `$1,000–$5,000`), converts each to a token count at a configurable peg, and replaces it in place. A `MutationObserver` keeps infinite-scroll feeds and single-page apps converted as you go. Hover any converted figure to reveal the original dollar amount.

**Default peg:** `$1.50 per 1M output tokens → $1 ≈ 666,667 tokens` — a defensible mid-market rate. The popup lets you swap it (frontier, budget, or a custom `$/M` you enter). The rate is visible and cited, because the argument about the "right" rate *is* the engagement.

## Install (development)

Not yet on the Chrome Web Store. To run the unpacked build:

1. Clone this repo.
2. Open `chrome://extensions`, enable **Developer mode**.
3. Click **Load unpacked** and select the repo folder.
4. Click any dollar amount's new token value to hover-restore the original; open the popup to change the rate.

## Fork this

Tokenized is MIT-licensed and built to be forked. The meme outlives its launch week when other people remix it. Some directions worth taking:

- **Other units.** Big Macs. Gallons of gas. Hours of minimum-wage labor. Barrels of oil.
- **Other token pegs.** Pin it to a specific model's live pricing, or to your own API bill.
- **Other currencies.** €, £, ¥ → tokens.
- **Firefox / Safari ports.** The core `convert.js` is pure and portable.

Open a PR or ship your own. That's the point.

## Design

The full design spec lives in [`docs/superpowers/specs/2026-07-07-tokenized-design.md`](docs/superpowers/specs/2026-07-07-tokenized-design.md).

## License

[MIT](LICENSE).
