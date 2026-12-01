# 🎙️ Hey AI — Voice Assistant for ChatGPT & Gemini

A lightweight, Manifest V3 Chrome extension that lets you wake **ChatGPT** and **Gemini** hands-free by saying **"Hey"**, dictate prompts in **English or Tanglish** (Tamil + English), and review the transcript in the input box before pressing **Enter** to send.

## ✨ Features

- **Strict `"Hey"` Wake-Word Detection** — Listens in standby for `"Hey"` (and close phonetic matches) without triggering on random ambient noise. Customizable wake words supported in settings.
- **Far-Field Microphone Boost** — Uses Web Audio (`GainNode` + active `AnalyserNode` with `autoGainControl` enabled and `noiseSuppression` disabled) so Chrome hears your wake word from across the room.
- **Native Tanglish Support (`ta-IN`)** — Recognizes bilingual Tamil + English speech and automatically transliterates Tamil script into readable Roman Tanglish. Switch between **TANGLISH** and **ENG-ONLY** in one click on the HUD.
- **Review Before Sending** — Inserts your finished prompt cleanly into the ChatGPT or Gemini editor after a configurable silence pause (`0.8s`–`4.0s`, default `2.2s`). Nothing is auto-sent — press **Enter** when ready.
- **Voice Commands** — Say `"Cancel"` / `"Venaam"` / `"Clear"` to abort & clear the box, or `"Stop"` to stop an active AI response.
- **Draggable Glassmorphic HUD** — Compact floating pill showing standby, recording waveform, live transcript preview, silence countdown bar, and mute/language toggles (`Alt + Space` keyboard shortcut included).
- **Clean Architecture (v3.0)** — Zero `innerHTML` usage (TrustedHTML/CSP-safe for Gemini), zero `chrome.storage` calls inside content scripts, single-visible-tab mic ownership, and non-overlapping Web Audio chimes.

## 🌐 Supported Sites

- `https://chatgpt.com/*`
- `https://chat.openai.com/*`
- `https://gemini.google.com/*`

## 📦 Installation (Load Unpacked)

1. Clone or download this repository.
2. Open `chrome://extensions/` in Google Chrome.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `hey-ai` folder.
5. Open ChatGPT or Gemini, click once on the page if Chrome prompts for microphone permission, and say **"Hey"**.

## 🎛️ Settings & Controls

Click the **Hey AI** extension icon in the Chrome toolbar to configure (changes sync live to the active tab):

| Setting | Default | Description |
| :--- | :--- | :--- |
| **Language** | `ta-IN` (Tamil + Tanglish) | Also supports `en-IN`, `en-US`, `en-GB`, and `hi-IN` |
| **Silence Pause** | `2.2s` | Wait time (`0.8s`–`4.0s`) after speaking before placing text in the box |
| **Wake Word** | `hey` | Comma-separated wake word(s) |
| **Audio Chimes** | On | Short Web Audio feedback tones for wake, placed, and cancel |

### Shortcuts & Voice Commands
- **`Alt + Space`** — Toggle recording from the keyboard
- **`"Hey"`** — Wake from standby
- **`"Cancel"` / `"Venaam"`** — Abort dictation and clear the input box
- **`"Stop"`** — Stop AI response generation

## 📁 Project Structure

```text
hey-ai/
├── manifest.json   # Manifest V3 config (activeTab + scripting permissions)
├── background.js   # Auto-refreshes open ChatGPT/Gemini tabs on install/reload
├── content.js      # Wake detector, far-field mic boost, Tanglish engine & HUD
├── styles.css      # Floating pill HUD and transcript preview styles
├── popup.html      # Extension settings popup UI
├── popup.css       # Popup dark glassmorphic styles
├── popup.js        # Live localStorage settings sync via chrome.scripting
└── icons/          # Extension icons (16x16, 48x48, 128x128)
```
