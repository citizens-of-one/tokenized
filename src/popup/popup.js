"use strict";

/**
 * Tokenized — popup settings UI.
 * Reads/writes chrome.storage.sync; renders the live peg summary.
 * All peg math is borrowed from TokenizedConvert — no duplicated logic.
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
    el.controls.classList.toggle("disabled", !settings.enabled);
    renderCitation();
  }

  function renderCitation() {
    const price = currentPricePerMillion(settings);
    el.citeRate.textContent = Number.isFinite(price) ? `$${price.toFixed(2)} / 1M tokens` : "— / 1M tokens";

    const perDollar = Convert.tokensPerDollarFor(settings);
    if (Number.isFinite(price) && price > 0 && Number.isFinite(perDollar)) {
      const tokens = Convert.dollarsToTokens(1, perDollar);
      const body = settings.abbreviate ? Convert.abbreviate(tokens) : tokens.toLocaleString("en-US");
      el.citePeg.textContent = `$1 = ${body} tokens`;
    } else {
      el.citePeg.textContent = "$1 = ∞ tokens";
    }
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

  function selectCustom() {
    const customRadio = el.presets.find((r) => r.value === "custom");
    if (customRadio) customRadio.checked = true;
    settings.preset = "custom";
  }

  function wire() {
    el.enabled.addEventListener("change", onChange);
    el.abbreviate.addEventListener("change", onChange);
    for (const r of el.presets) r.addEventListener("change", onChange);

    // Typing in (or focusing) the custom field switches to the custom preset.
    el.custom.addEventListener("focus", () => {
      selectCustom();
      render();
      commit();
    });
    el.custom.addEventListener("input", () => {
      selectCustom();
      if (validCustom(el.custom.value)) settings.customPricePerMillionUsd = Number(el.custom.value);
      el.controls.classList.toggle("disabled", !settings.enabled);
      for (const r of el.presets) r.checked = r.value === settings.preset;
      renderCitation();
      commit();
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
