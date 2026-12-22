(function () {
  'use strict';

  var DEFAULT_TARGET = '__SCHEMAV_DEFAULT_URL__';
  var STORAGE_KEY = 'schemavCaptureTarget';
  var targetInput = document.getElementById('target-input');
  var captureButton = document.getElementById('capture-button');
  var captureLabel = document.getElementById('capture-label');
  var spinner = document.getElementById('spinner');
  var statusNode = document.getElementById('status');
  var openAppLink = document.getElementById('open-app-link');

  function setStatus(message, tone) {
    statusNode.textContent = message;
    if (tone) statusNode.setAttribute('data-tone', tone);
    else statusNode.removeAttribute('data-tone');
  }

  function defaultTarget() {
    return DEFAULT_TARGET.indexOf('__SCHEMAV') === 0 ? 'http://localhost:3000' : DEFAULT_TARGET;
  }

  function validateTarget(value) {
    var raw = String(value || '').trim();
    if (!raw) throw new Error('Enter an http:// or https:// SchemAV address.');
    var base;
    try {
      base = SchemavCapture.normalizeBase(raw);
    } catch (error) {
      throw new Error('Enter an http:// or https:// SchemAV address.');
    }
    if (!/^https?:\/\//i.test(base)) {
      throw new Error('Enter an http:// or https:// SchemAV address.');
    }
    return base;
  }

  function normalizeForDisplay(value) {
    try {
      return validateTarget(value);
    } catch (error) {
      return defaultTarget();
    }
  }

  async function loadSettings() {
    var stored = {};
    try {
      stored = await chrome.storage.local.get(STORAGE_KEY);
    } catch (error) {
      stored = {};
    }
    var target = stored && typeof stored[STORAGE_KEY] === 'string' ? stored[STORAGE_KEY] : defaultTarget();
    targetInput.value = target;
    openAppLink.href = normalizeForDisplay(target);
  }

  async function saveTarget(target) {
    try {
      var payload = {};
      payload[STORAGE_KEY] = target;
      await chrome.storage.local.set(payload);
    } catch (error) {
      // Storage can be unavailable in private windows; capture still works.
    }
  }

  async function captureActivePage() {
    var target;
    try {
      target = validateTarget(targetInput.value);
    } catch (error) {
      setStatus(error.message || 'Enter a valid SchemAV address.', 'error');
      targetInput.focus();
      return;
    }
    targetInput.value = target;
    openAppLink.href = target;
    await saveTarget(target);

    captureButton.disabled = true;
    spinner.hidden = false;
    captureLabel.textContent = 'Reading page...';
    setStatus('Reading the visible product page in your browser...');

    try {
      var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      var tab = tabs && tabs[0];
      if (!tab || typeof tab.id !== 'number') {
        throw new Error('No active browser tab was found.');
      }
      if (!/^https?:\/\//i.test(tab.url || '')) {
        throw new Error('Open a normal http:// or https:// product page first.');
      }
      if (/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i.test(tab.url || '')) {
        throw new Error('Browser extension stores do not allow page capture. Open the product page instead.');
      }

      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['capture-runtime.js'],
      });
      var results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: function () {
          return globalThis.SchemavCapture && typeof globalThis.SchemavCapture.extractPagePayload === 'function'
            ? globalThis.SchemavCapture.extractPagePayload()
            : null;
        },
      });
      var payload = results && results[0] ? results[0].result : null;
      if (!payload || typeof payload !== 'object') {
        throw new Error('Could not read this page. Try reloading the page and capture again.');
      }
      payload.source = 'extension';
      var cleaned = SchemavCapture.sanitizePayload(payload);
      if (!cleaned) {
        throw new Error('No readable product text was found on this page. Wait for the specs to load, then try again.');
      }
      var captureUrl = await SchemavCapture.buildUrl(target, cleaned);
      await chrome.tabs.create({ url: captureUrl });
      setStatus(
        'Captured ' +
          cleaned.text.length.toLocaleString() +
          ' characters from "' +
          (cleaned.title || 'product page') +
          '". SchemAV opened in a new tab with a local draft ready.',
        'success'
      );
    } catch (error) {
      var message = error && error.message ? error.message : 'Could not capture this page.';
      if (/Cannot access|Missing host permission|must request permission/i.test(message)) {
        message = 'This browser page does not allow capture. Open the product page and try again.';
      }
      setStatus(message, 'error');
    } finally {
      captureButton.disabled = false;
      spinner.hidden = true;
      captureLabel.textContent = 'Capture this page';
    }
  }

  targetInput.addEventListener('change', function () {
    try {
      var target = validateTarget(targetInput.value);
      targetInput.value = target;
      openAppLink.href = target;
      saveTarget(target);
    } catch (error) {
      setStatus(error.message || 'Enter a valid SchemAV address.', 'error');
    }
  });

  captureButton.addEventListener('click', function () {
    void captureActivePage();
  });

  void loadSettings();
})();
