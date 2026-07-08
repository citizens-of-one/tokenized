"use strict";

/**
 * Tokenized — popup settings UI.
 * Reads/writes chrome.storage.sync; renders the live peg citation.
 * All peg math is borrowed from TokenizedConvert — no duplicated logic.
 * See spec §5.
 */
(function () {
  const Convert = globalThis.TokenizedConvert;
  const DEFAULTS = Convert.DEFAULTS;

  const el = {
    controls: document.getElementById("controls"),
    enabled: document.getElementById("enabled"),
    abbreviate: document.getElementById("abbreviate"),
    custom: document.getElementById("custom"),
    presets: Array.from(document.querySelectorAll('input[name="preset"]')),
    citeRate: document.getElementById("citeRate"),
    citePeg: document.getElementById("citePeg"),
    citeFx: document.getElementById("citeFx"),
  };

  let settings = { ...DEFAULTS };
  let writeTimer = 0;

  function currentPricePerMillion(s) {
    return s.preset === "custom" ? Number(s.customPricePerMillionUsd) : Convert.PRESETS[s.preset];
  }

  function validCustom(v) {
    const n = Number(v);
    return Number.isFinite(n) && n > 0;
  }

  function render() {
    el.enabled.checked = settings.enabled;
    el.abbreviate.checked = settings.abbreviate;
    el.custom.value = settings.customPricePerMillionUsd;
    for (const r of el.presets) r.checked = r.value === settings.preset;
    el.custom.disabled = settings.preset !== "custom";
    el.controls.classList.toggle("disabled", !settings.enabled);
    renderCitation();
  }

  function renderCitation() {
    const price = currentPricePerMillion(settings);
    const perDollar = Convert.tokensPerDollarFor(settings);
    const priceStr = Number.isFinite(price)
      ? `$${price % 1 === 0 ? price : price.toFixed(2)} / 1M tokens`
      : "—";
    el.citeRate.textContent = priceStr;
    if (Number.isFinite(perDollar)) {
      const tokens = Convert.dollarsToTokens(1, perDollar);
      el.citePeg.textContent = `$1 ≈ ${tokens.toLocaleString("en-US")} tokens`;
    } else {
      el.citePeg.textContent = "$1 ≈ — tokens";
    }
    el.citeFx.textContent = `Non-USD converted at approximate rates · as of ${Convert.FX_AS_OF}`;
  }

  // Debounced, validated commit — never per keystroke (storage.sync quotas).
  function commit() {
    clearTimeout(writeTimer);
    writeTimer = setTimeout(() => {
      const toWrite = { ...settings };
      if (!validCustom(toWrite.customPricePerMillionUsd)) {
        toWrite.customPricePerMillionUsd = DEFAULTS.customPricePerMillionUsd;
      }
      try {
        chrome.storage.sync.set(toWrite, () => void chrome.runtime.lastError);
      } catch (e) {
        /* no-op: popup still reflects local state */
      }
    }, 150);
  }

  function onChange() {
    settings.enabled = el.enabled.checked;
    settings.abbreviate = el.abbreviate.checked;
    const chosen = el.presets.find((r) => r.checked);
    if (chosen) settings.preset = chosen.value;
    if (validCustom(el.custom.value)) settings.customPricePerMillionUsd = Number(el.custom.value);
    render();
    commit();
  }

  function wire() {
    el.enabled.addEventListener("change", onChange);
    el.abbreviate.addEventListener("change", onChange);
    for (const r of el.presets) r.addEventListener("change", onChange);
    // custom rate: re-render live, but commit on change/blur, not each keystroke
    el.custom.addEventListener("input", () => {
      if (validCustom(el.custom.value)) {
        settings.customPricePerMillionUsd = Number(el.custom.value);
        renderCitation();
      }
    });
    el.custom.addEventListener("change", onChange);
    el.custom.addEventListener("blur", onChange);
  }

  function load() {
    try {
      chrome.storage.sync.get(DEFAULTS, (stored) => {
        settings = chrome.runtime.lastError ? { ...DEFAULTS } : { ...DEFAULTS, ...stored };
        render();
      });
    } catch (e) {
      settings = { ...DEFAULTS };
      render();
    }
  }

  wire();
  load();
})();
