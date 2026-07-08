"use strict";

/**
 * Tokenized — content script.
 *
 * Owns ALL DOM interaction: text-node walking, skip rules, Trusted-Types-safe
 * span splicing, the reentrancy-guarded MutationObserver, and settings wiring.
 * Contains NO parsing math of its own — it calls TokenizedConvert.
 * See docs/superpowers/specs/2026-07-07-tokenized-design.md §4.
 *
 * The pure transform functions (convertRoot / unwrapAll / rePeg) are exported
 * for the linkedom test; the Chrome-API bootstrap runs only in the browser.
 */
(function (root) {
  const inNode = typeof module !== "undefined" && module.exports;
  const Convert = inNode ? require("./convert.js") : root.TokenizedConvert;

  const TEXT_NODE = 3;
  const SHOW_TEXT = typeof NodeFilter !== "undefined" ? NodeFilter.SHOW_TEXT : 0x4;
  const MAX_TEXT_NODES_PER_FLUSH = 1000;

  // A text node is skipped when its parent chain hits any of these. `closest`
  // walks the ancestor chain, so this catches nested cases in one check.
  const SKIP_SELECTOR = [
    "script",
    "style",
    "noscript",
    "textarea",
    "input",
    "select",
    "option",
    "code",
    "pre",
    "kbd",
    "samp",
    '[contenteditable]:not([contenteditable="false"])',
    // syntax-highlighter / code-editor containers.
    // Match `language-*` only as a real class TOKEN (Prism), never as a
    // substring — otherwise wrapper classes like Wikipedia's
    // "vector-feature-language-in-header-enabled" would skip the whole page.
    ".hljs",
    '[class^="language-"]',
    '[class*=" language-"]',
    ".token",
    ".cm-editor",
    ".CodeMirror",
    ".monaco-editor",
    ".ace_editor",
    // Amazon's screen-reader price copy — the .a-price adapter owns this widget
    // and keeps the real dollar amount here for accessibility.
    ".a-offscreen",
    // our own output — the double-convert guard
    ".tokenized",
  ].join(",");

  function docOf(node) {
    return node.ownerDocument || node;
  }

  // --- pure transform (browser + test) ---------------------------------

  /** Collect visible text nodes under `root` that contain a currency marker and aren't skipped. */
  function collectTargets(root) {
    const doc = docOf(root);
    const walker = doc.createTreeWalker(root, SHOW_TEXT);
    const targets = [];
    let node;
    while ((node = walker.nextNode())) {
      const v = node.nodeValue;
      if (!v || !Convert.HAS_CURRENCY_HINT.test(v)) continue;
      const parent = node.parentElement || node.parentNode;
      if (!parent || (parent.closest && parent.closest(SKIP_SELECTOR))) continue;
      targets.push(node);
      if (targets.length >= MAX_TEXT_NODES_PER_FLUSH) break;
    }
    return targets;
  }

  /** Splice one text node into text + .tokenized span fragments. Returns true if changed. */
  function convertTextNode(node, settings, doc) {
    const text = node.nodeValue;
    const matches = Convert.parseDollars(text);
    if (!matches.length) return false;

    const frag = doc.createDocumentFragment();
    let last = 0;
    for (const m of matches) {
      if (m.start > last) frag.appendChild(doc.createTextNode(text.slice(last, m.start)));
      const span = doc.createElement("span");
      span.className = "tokenized";
      span.setAttribute("data-raw", m.raw); // original text — hover-restore + re-peg
      span.setAttribute("data-currency", m.currency || "USD");
      span.setAttribute("data-amount", String(m.value)); // source-currency amount
      span.setAttribute("title", m.raw); // hover reveals the original
      span.textContent = Convert.formatToken(m, settings); // never innerHTML
      frag.appendChild(span);
      last = m.end;
    }
    if (last < text.length) frag.appendChild(doc.createTextNode(text.slice(last)));
    node.parentNode.replaceChild(frag, node);
    return true;
  }

  /**
   * Amazon renders its primary price in a `.a-price` widget: the human-visible
   * amount is fragmented across `.a-price-whole` + `.a-price-fraction` sibling
   * nodes (so the text-node-local walk can't match it), while a complete copy
   * lives in a visually-hidden `.a-offscreen` child. Read the full amount from
   * `.a-offscreen` and render tokens into the visible `[aria-hidden]` part,
   * leaving `.a-offscreen` as the real dollars for screen readers.
   */
  function convertAmazonPrices(root, settings) {
    if (!root.querySelectorAll) return 0;
    const doc = docOf(root);
    let converted = 0;
    // include root itself if it is an .a-price (observer hands us added subtrees)
    const widgets = [];
    if (root.matches && root.matches(".a-price")) widgets.push(root);
    for (const w of root.querySelectorAll(".a-price")) widgets.push(w);

    for (const price of widgets) {
      const vis = price.querySelector('[aria-hidden="true"]');
      if (!vis || vis.querySelector(".tokenized")) continue; // no target, or already done
      // Prefer the clean .a-offscreen copy, but fall back to the visible
      // fragments' concatenated text — some widgets ship an empty .a-offscreen.
      const offscreen = price.querySelector(".a-offscreen");
      const amountText = (offscreen && offscreen.textContent.trim()) || vis.textContent;
      const m = Convert.parseDollars(amountText)[0];
      if (!m) continue;

      const span = doc.createElement("span");
      span.className = "tokenized";
      span.setAttribute("data-raw", m.raw);
      span.setAttribute("data-currency", m.currency || "USD");
      span.setAttribute("data-amount", String(m.value));
      span.setAttribute("title", m.raw);
      span.textContent = Convert.formatToken(m, settings);
      while (vis.firstChild) vis.removeChild(vis.firstChild);
      vis.appendChild(span);
      converted++;
    }
    return converted;
  }

  /**
   * Amazon Brand Store ("stores/…") tiles render prices with a CSS-module
   * "Price" component: sibling spans `Price__currency` / `Price__whole` /
   * `Price__decimalSeparator` / `Price__fractional`, and NO `.a-offscreen`
   * copy. The text-node walk sees a lone "$" and a lone "74" (never adjacent
   * in one node), and the `.a-price` adapter doesn't match — so we read the
   * wrapper's concatenated `textContent` ("$74.00") and render tokens there.
   * The hashed suffix (`__QSapR`) is build-specific; the `Price__currency`
   * base is the stable hook.
   */
  function convertSplitPrices(root, settings) {
    if (!root.querySelectorAll) return 0;
    const doc = docOf(root);
    let converted = 0;
    const currencyEls = [];
    if (root.matches && root.matches('[class*="Price__currency"]')) currencyEls.push(root);
    for (const el of root.querySelectorAll('[class*="Price__currency"]')) currencyEls.push(el);

    for (const cur of currencyEls) {
      const wrapper = cur.parentElement;
      if (!wrapper || wrapper.querySelector(".tokenized")) continue; // gone or already done
      if (wrapper.closest && wrapper.closest(SKIP_SELECTOR)) continue;
      const m = Convert.parseDollars(wrapper.textContent)[0];
      if (!m) continue;

      const span = doc.createElement("span");
      span.className = "tokenized";
      span.setAttribute("data-raw", m.raw);
      span.setAttribute("data-currency", m.currency || "USD");
      span.setAttribute("data-amount", String(m.value));
      span.setAttribute("title", m.raw);
      span.textContent = Convert.formatToken(m, settings);
      while (wrapper.firstChild) wrapper.removeChild(wrapper.firstChild);
      wrapper.appendChild(span);
      converted++;
    }
    return converted;
  }

  /** Walk `root`, converting every eligible dollar amount. Returns count converted. */
  function convertRoot(root, settings) {
    if (!root) return 0;
    const doc = docOf(root);
    let converted = 0;
    for (const node of collectTargets(root)) {
      if (convertTextNode(node, settings, doc)) converted++;
    }
    converted += convertAmazonPrices(root, settings);
    converted += convertSplitPrices(root, settings);
    return converted;
  }

  /** Re-render existing spans in place from data-raw (peg / abbreviation change). */
  function rePeg(root, settings) {
    for (const span of root.querySelectorAll(".tokenized")) {
      const raw = span.getAttribute("data-raw");
      if (raw == null) continue;
      const m = Convert.parseDollars(raw)[0];
      if (m) span.textContent = Convert.formatToken(m, settings);
    }
  }

  /** Replace every .tokenized span with a text node of its original text. */
  function unwrapAll(root) {
    const doc = docOf(root);
    for (const span of root.querySelectorAll(".tokenized")) {
      const raw = span.getAttribute("data-raw");
      const textNode = doc.createTextNode(raw != null ? raw : span.textContent);
      span.parentNode.replaceChild(textNode, span);
    }
  }

  const api = { convertRoot, convertTextNode, convertAmazonPrices, convertSplitPrices, rePeg, unwrapAll, collectTargets, SKIP_SELECTOR };

  if (inNode) {
    module.exports = api;
    return;
  }
  root.TokenizedContent = api;

  // --- browser bootstrap (Chrome content script) -----------------------
  // Everything below touches chrome.* / document and never runs under Node.

  let settings = { ...Convert.DEFAULTS };
  let internalMutation = false;
  let observer = null;
  const pending = new Set();
  let flushTimer = 0;

  function withInternalMutation(fn) {
    internalMutation = true;
    try {
      fn();
    } finally {
      queueMicrotask(() => {
        internalMutation = false;
      });
    }
  }

  const scheduleIdle =
    typeof requestIdleCallback === "function"
      ? (cb) => requestIdleCallback(cb)
      : (cb) => setTimeout(cb, 0);

  function convertPage() {
    withInternalMutation(() => convertRoot(document.body, settings));
  }

  function flush() {
    if (!settings.enabled) {
      pending.clear();
      return;
    }
    const roots = [...pending];
    pending.clear();
    withInternalMutation(() => {
      let budget = MAX_TEXT_NODES_PER_FLUSH;
      const overflow = [];
      for (const el of roots) {
        if (!el.isConnected) continue;
        if (el.closest && el.closest(".tokenized")) continue;
        const before = budget;
        budget -= convertRoot(el, settings);
        if (budget <= 0 && before > 0) {
          overflow.push(...roots.slice(roots.indexOf(el) + 1));
          break;
        }
      }
      if (overflow.length) {
        for (const el of overflow) pending.add(el);
        scheduleIdle(flush);
      }
    });
  }

  function startObserver() {
    if (observer) return;
    observer = new MutationObserver((mutations) => {
      if (internalMutation) return; // ignore our own splices
      for (const m of mutations) {
        const el =
          m.target.nodeType === TEXT_NODE ? m.target.parentElement : m.target;
        if (!el || (el.closest && el.closest(".tokenized"))) continue;
        if (m.type === "childList") {
          for (const n of m.addedNodes) {
            if (n.nodeType === 1 && !(n.closest && n.closest(".tokenized"))) pending.add(n);
            else if (n.nodeType === TEXT_NODE && n.parentElement) pending.add(n.parentElement);
          }
        }
        if (m.type === "characterData" && m.target.parentElement) {
          pending.add(m.target.parentElement);
        }
      }
      clearTimeout(flushTimer);
      flushTimer = setTimeout(flush, 200);
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  function applyEnabled(wasEnabled) {
    if (settings.enabled) {
      convertPage();
      startObserver();
    } else if (wasEnabled) {
      withInternalMutation(() => unwrapAll(document.body));
    }
  }

  function loadSettings(cb) {
    try {
      chrome.storage.sync.get(Convert.DEFAULTS, (stored) => {
        if (chrome.runtime.lastError) {
          settings = { ...Convert.DEFAULTS };
        } else {
          settings = { ...Convert.DEFAULTS, ...stored };
        }
        cb();
      });
    } catch (e) {
      settings = { ...Convert.DEFAULTS };
      cb();
    }
  }

  function watchSettings() {
    if (!chrome.storage || !chrome.storage.onChanged) return;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "sync") return;
      const wasEnabled = settings.enabled;
      for (const [k, { newValue }] of Object.entries(changes)) settings[k] = newValue;
      if (settings.enabled !== wasEnabled) {
        applyEnabled(wasEnabled);
      } else if (settings.enabled) {
        // peg / abbreviation change → re-render in place, no re-walk
        withInternalMutation(() => rePeg(document.body, settings));
      }
    });
  }

  function init() {
    loadSettings(() => {
      if (settings.enabled) {
        convertPage();
        startObserver();
      }
      watchSettings();
    });
  }

  function boot() {
    if (document.body) init();
    else document.addEventListener("DOMContentLoaded", init, { once: true });
  }

  if (typeof chrome !== "undefined" && chrome.storage) {
    boot();
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
