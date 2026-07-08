# studio-plug-token-dollars — Tokenized

A zero-build Manifest V3 Chrome extension that rewrites every dollar amount on a web page into its AI-token equivalent. Satirical statement piece; engineered to spread. Initiative: MythOS memo `brianswichkow-c04784`.

## Source of truth

The design spec is authoritative: `docs/superpowers/specs/2026-07-07-tokenized-design.md`. Read it before building. Build in the order it prescribes.

## Build discipline

- **Zero build.** Plain JS, no bundler, no TypeScript. The extension loads unpacked as-is. Keep it forkable.
- **TDD the core first.** `src/convert.js` is pure and dependency-free; write `test/convert.test.js` (`node --test`) before the implementation. The tests are the contract for parsing, peg math, abbreviation, ranges, suffixes, and double-convert idempotency.
- **Module boundaries.** `convert.js` knows nothing about the DOM or Chrome APIs. `content.js` owns all DOM interaction. `popup/*` owns settings UI. Don't leak parsing math into `content.js`.
- **Verification bar.** Not done until the unpacked extension is demonstrated converting dollar amounts on a real page (news site, Amazon, a SaaS pricing page, X, Reddit) without breaking layout — not just green unit tests.

## Guardrails (correctness-critical)

- Never alter `<input>` / `<textarea>` values or `[contenteditable]` content. Skip `code`/`pre`/`kbd`/`samp`/`script`/`style`.
- Match only `$` immediately preceding a digit. Handle `K`/`M`/`B`/`T` suffixes, decimals, grouped thousands, and ranges without double-converting.
- The `MutationObserver` must not loop on our own DOM writes, and re-walking must be idempotent (never double-convert a `.tokenized` span).
- Hover-to-restore the original dollar amount is the safety valve for regex false positives — keep it.

## Run

```
chrome://extensions → Developer mode → Load unpacked → select repo root
node --test            # convert.js suite
```
