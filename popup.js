/**
 * Hey AI — Popup Settings Controller
 *
 * The content script uses window.localStorage (key "hey_ai_v3") to avoid
 * "Extension context invalidated" errors.  This popup runs in the extension
 * context, so it uses chrome.scripting.executeScript to read/write that
 * localStorage entry on the active ChatGPT / Gemini tab.
 */
(() => {
  'use strict';

  const STORE   = 'hey_ai_v3';
  const DEFAULTS = {
    enabled: true,
    wakeWords: ['hey'],
    silenceMs: 2200,
    lang: 'ta-IN',
    chimes: true
  };

  const HOSTS = ['chatgpt.com', 'chat.openai.com', 'gemini.google.com'];

  /* ── DOM refs ── */
  const $master  = document.getElementById('masterSwitch');
  const $lang    = document.getElementById('langSelect');
  const $silence = document.getElementById('silenceRange');
  const $silVal  = document.getElementById('silenceVal');
  const $wake    = document.getElementById('wakeInput');
  const $chimes  = document.getElementById('chimesSwitch');
  const $status  = document.getElementById('statusBar');
  const $stTxt   = $status?.querySelector('.status-text');

  let tabId = null;
  let settings = { ...DEFAULTS };

  /* ── Helpers ── */
  function fmt(ms) { return (ms / 1000).toFixed(1) + 's'; }

  function statusUI(on) {
    if (!$status || !$stTxt) return;
    if (on) {
      $status.classList.remove('off');
      $stTxt.textContent = 'Listening for "Hey"…';
    } else {
      $status.classList.add('off');
      $stTxt.textContent = 'Voice wake disabled';
    }
  }

  function applyUI(s) {
    $master.checked  = s.enabled;
    $lang.value      = s.lang || 'ta-IN';
    $silence.value   = s.silenceMs || 2200;
    $silVal.textContent = fmt(s.silenceMs || 2200);
    $wake.value      = (s.wakeWords || ['hey']).join(', ');
    $chimes.checked  = s.chimes !== false;
    statusUI(s.enabled);
  }

  /* ── Read/write localStorage on the active tab via chrome.scripting ── */
  async function findTab() {
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const t = tabs?.[0];
      if (t?.url && HOSTS.some(h => t.url.includes(h))) {
        tabId = t.id;
        return true;
      }
    } catch (_) {}
    tabId = null;
    return false;
  }

  async function readTab() {
    if (!tabId) return null;
    try {
      const res = await chrome.scripting.executeScript({
        target: { tabId },
        func: (key) => {
          try { return JSON.parse(window.localStorage.getItem(key)); }
          catch (_) { return null; }
        },
        args: [STORE]
      });
      return res?.[0]?.result || null;
    } catch (_) { return null; }
  }

  async function writeTab(data) {
    if (!tabId) return;
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        func: (key, val) => {
          try {
            window.localStorage.setItem(key, JSON.stringify(val));
            window.dispatchEvent(new CustomEvent('hey-ai-settings-updated'));
          } catch (_) {}
        },
        args: [STORE, data]
      });
    } catch (_) {}
  }

  async function save(patch) {
    settings = { ...settings, ...patch };
    await writeTab(settings);
  }

  /* ── Event listeners ── */
  $master.addEventListener('change', async () => {
    await save({ enabled: $master.checked });
    statusUI($master.checked);
  });

  $lang.addEventListener('change', async () => {
    await save({ lang: $lang.value });
  });

  $silence.addEventListener('input', () => {
    $silVal.textContent = fmt(Number($silence.value));
  });
  $silence.addEventListener('change', async () => {
    await save({ silenceMs: Number($silence.value) });
  });

  $wake.addEventListener('change', async () => {
    const words = $wake.value.split(',').map(w => w.trim().toLowerCase()).filter(Boolean);
    await save({ wakeWords: words.length ? words : ['hey'] });
  });

  $chimes.addEventListener('change', async () => {
    await save({ chimes: $chimes.checked });
  });

  /* ── Init ── */
  async function init() {
    const hasTab = await findTab();
    if (hasTab) {
      const stored = await readTab();
      if (stored) settings = { ...DEFAULTS, ...stored };
      applyUI(settings);
    } else {
      applyUI(settings);
      if ($status && $stTxt) {
        $status.classList.add('off');
        $stTxt.textContent = 'Open ChatGPT or Gemini to edit live';
      }
    }
  }

  init();
})();
