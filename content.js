/**
 * Hey AI — Voice Wake-Word Assistant for ChatGPT & Gemini
 * content.js v3.0  (Clean rewrite — zero legacy bugs)
 *
 * Flow:
 *   STANDBY  →  say "Hey"  →  RECORDING  →  pause speaking  →  text placed in input box  →  STANDBY
 *   User reviews and presses Enter themselves to send.
 *
 * Key design decisions:
 *   • webkitSpeechRecognition is a browser-global singleton — only the visible tab holds it.
 *   • A parallel getUserMedia stream with autoGainControl=true + noiseSuppression=false
 *     keeps the hardware AGC hot so Chrome can hear "Hey" from across the room.
 *   • The speech engine runs in ta-IN (bilingual Tamil+English) by default.
 *     Any Tamil script in the transcript is transliterated to Roman Tanglish on the fly.
 *   • The final text is injected into the editor exactly ONCE when the user stops speaking,
 *     not on every interim syllable (prevents DOM thrashing & ghost words).
 */

(() => {
  'use strict';

  /* ───────── teardown previous instance ───────── */
  try { document.dispatchEvent(new CustomEvent('hey-ai-teardown')); } catch (_) {}

  /* ───────── settings ───────── */
  const STORE = 'hey_ai_v3';
  const DEFAULTS = {
    enabled: true,
    wakeWords: ['hey'],
    silenceMs: 2200,
    lang: 'ta-IN',
    chimes: true
  };
  let S = { ...DEFAULTS };

  function load() {
    try {
      const r = window.localStorage.getItem(STORE);
      if (r) S = { ...DEFAULTS, ...JSON.parse(r) };
    } catch (_) {}
  }
  function save(p) {
    S = { ...S, ...p };
    try { window.localStorage.setItem(STORE, JSON.stringify(S)); } catch (_) {}
  }

  /* ───────── DOM helpers (CSP / TrustedHTML safe — zero innerHTML) ───────── */
  function h(tag, attrs, kids) {
    const n = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'cls')       n.className = v;
        else if (k === 'txt')  n.textContent = v;
        else if (k === 'css' && typeof v === 'object') Object.assign(n.style, v);
        else n.setAttribute(k, v);
      }
    }
    if (kids) {
      for (const c of kids) {
        n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      }
    }
    return n;
  }

  function micSvg() {
    const ns = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(ns, 'svg');
    s.setAttribute('class', 'hey-ai-mic-svg');
    s.setAttribute('width', '15');
    s.setAttribute('height', '15');
    s.setAttribute('viewBox', '0 0 24 24');
    for (const a of ['fill:none', 'stroke:currentColor', 'stroke-width:2.3',
                      'stroke-linecap:round', 'stroke-linejoin:round']) {
      const [k, v] = a.split(':');
      s.setAttribute(k, v);
    }
    const p1 = document.createElementNS(ns, 'path');
    p1.setAttribute('d', 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z');
    const p2 = document.createElementNS(ns, 'path');
    p2.setAttribute('d', 'M19 10v2a7 7 0 0 1-14 0v-2');
    const ln = document.createElementNS(ns, 'line');
    ln.setAttribute('x1', '12'); ln.setAttribute('x2', '12');
    ln.setAttribute('y1', '19'); ln.setAttribute('y2', '22');
    s.append(p1, p2, ln);
    return s;
  }

  /* ═══════════════════════════════════════════════════════════════
     1 · TANGLISH ENGINE  —  Tamil script → readable Roman letters
     ═══════════════════════════════════════════════════════════════ */
  const TAMIL_MAP = {
    'ஹே':'hey','ஹேய்':'hey','ஏய்':'hey','ஏ':'hey','ஹாய்':'hi','ஹலோ':'hello',
    'டேய்':'dei','டே':'dei','ஓய்':'oi','யோ':'yo','ஓகே':'okay',
    'என்ன':'enna','என்னது':'ennadhu','எப்படி':'epdi','எப்போ':'eppo',
    'எங்க':'enga','எங்கே':'enga','எது':'edhu','எதுக்கு':'edhukku',
    'ஏன்':'yen','யார்':'yaaru','யாரு':'yaaru',
    'இருக்கு':'iruku','இருக்கா':'iruka','இருந்தது':'irundhadhu',
    'இல்ல':'illa','இல்லை':'illa',
    'இது':'idhu','இதை':'idha','அது':'adhu','அதை':'adha',
    'இந்த':'intha','அந்த':'antha',
    'பண்ணு':'pannu','பண்ணுங்க':'pannunga','பண்ணனும்':'pannanum',
    'பண்ணலாம்':'pannalam','பண்ண':'panna',
    'சொல்லு':'sollu','சொல்லுங்க':'sollunga','சொன்னா':'sonna',
    'வேணும்':'venum','வேண்டும்':'venum','வேணாம்':'venaam','வேண்டாம்':'venaam',
    'புரியல':'puriyala','புரியவில்லை':'puriyala','புரியுது':'puriyudhu',
    'தெரியல':'theriyala','தெரியும்':'theriyum','தெரியுமா':'theriyuma',
    'நல்லா':'nalla','நல்ல':'nalla','ரொம்ப':'romba','கொஞ்சம்':'konjam',
    'சரி':'seri','ஆமா':'aama','ஆமாம்':'aama',
    'எனக்கு':'enakku','உனக்கு':'unakku','உங்களுக்கு':'ungalukku',
    'நான்':'naan','நீ':'nee','நீங்க':'neenga',
    'அவன்':'avan','அவள்':'aval','அவங்க':'avanga',
    'குடு':'kudu','கொடு':'kudu','குடுங்க':'kudunga',
    'பாரு':'paaru','பாருங்க':'paarunga','பார்க்க':'paarka',
    'எழுது':'eludhu','பத்தி':'pathi','பற்றி':'pathi',
    'ஆகுது':'aagudhu','ஆச்சு':'aachu','ஆகும்':'aagum',
    'வருது':'varudhu','வரும்':'varum','வந்தது':'vandhadhu',
    'போகுது':'pogudhu','போகும்':'pogum','போ':'po','போங்க':'ponga',
    'வா':'vaa','வாங்க':'vaanga',
    'முடியும்':'mudiyum','முடியுமா':'mudiyuma','முடியாது':'mudiyadhu','முடியல':'mudiyala',
    'மச்சான்':'machan','மச்சி':'machi','தம்பி':'thambi','அண்ணா':'anna','அக்கா':'akka',
    'ஒரு':'oru','ரெண்டு':'rendu','மூணு':'moonu','நாலு':'naalu','அஞ்சு':'anju',
    'இப்போ':'ippo','அப்போ':'appo','அப்புறம்':'appuram',
    'மட்டும்':'mattum','கூட':'kooda','தான்':'thaan',
    'ஆனா':'aana','ஆனால்':'aana',
    'வேலை':'velai','செய்':'sei','செய்ய':'seiya','செய்யணும்':'seiyanum',
    // tech words written in Tamil script by ta-IN recogniser
    'ப்ரோ':'bro','சார்':'sir','கோட்':'code','கோடு':'code',
    'பைதான்':'python','ஜாவா':'java','ரியாக்ட்':'react',
    'எரர்':'error','பங்க்ஷன்':'function','டேட்டா':'data',
    'சர்வர்':'server','வெப்சைட்':'website','ஆப்':'app',
    'எக்ஸாம்பிள்':'example','ப்ராஜெக்ட்':'project',
    'ஐடியா':'idea','ஹெல்ப்':'help','பிளீஸ்':'please',
    'தேங்க்ஸ்':'thanks','ஏஐ':'AI','சாட்ஜிபிடி':'ChatGPT','ஜெமினி':'Gemini'
  };

  const T_VOWEL  = {'அ':'a','ஆ':'aa','இ':'i','ஈ':'ee','உ':'u','ஊ':'oo','எ':'e','ஏ':'ae','ஐ':'ai','ஒ':'o','ஓ':'o','ஔ':'au','ஃ':'ak'};
  const T_CONS   = {'க':'k','ங':'ng','ச':'s','ஞ':'nj','ட':'d','ண':'n','த':'th','ந':'n','ப':'p','ம':'m','ய':'y','ர':'r','ல':'l','வ':'v','ழ':'zh','ள':'l','ற':'r','ன':'n','ஜ':'j','ஷ':'sh','ஸ':'s','ஹ':'h'};
  const T_MATRA  = {'\u0BBE':'aa','\u0BBF':'i','\u0BC0':'ee','\u0BC1':'u','\u0BC2':'oo','\u0BC6':'e','\u0BC7':'e','\u0BC8':'ai','\u0BCA':'o','\u0BCB':'o','\u0BCC':'au'};
  const VIRAMA   = '\u0BCD';

  function tamilToRoman(word) {
    if (TAMIL_MAP[word]) return TAMIL_MAP[word];
    let out = '';
    const c = Array.from(word);
    for (let i = 0; i < c.length; i++) {
      const ch = c[i], nx = c[i+1], pv = c[i-1], pv2 = c[i-2];
      if (T_VOWEL[ch])  { out += T_VOWEL[ch]; continue; }
      if (T_CONS[ch]) {
        let b = T_CONS[ch];
        if (ch==='க' && pv===VIRAMA && (pv2==='ங'||pv2==='ன'||pv2==='ண')) b='g';
        else if (ch==='த' && pv===VIRAMA && pv2==='ந') b='dh';
        else if (ch==='த' && i>0 && pv!==VIRAMA) b='dh';
        else if (ch==='ப' && pv===VIRAMA && pv2==='ம') b='b';
        else if (ch==='ச' && pv===VIRAMA && (pv2==='ச'||pv2==='ஞ')) b='ch';
        else if (ch==='ட' && (i===0||(pv===VIRAMA&&pv2==='ட'))) b='t';
        else if (ch==='ற' && pv===VIRAMA && pv2==='ற') { if(out.endsWith('r')) out=out.slice(0,-1)+'t'; b='r'; }
        else if (ch==='ற' && pv===VIRAMA && pv2==='ன') b='dr';
        if      (nx===VIRAMA)     { out+=b; i++; }
        else if (nx&&T_MATRA[nx]) { out+=b+T_MATRA[nx]; i++; }
        else                       out+=b+'a';
        continue;
      }
      if (T_MATRA[ch]) { out+=T_MATRA[ch]; continue; }
      if (ch!==VIRAMA) out+=ch;
    }
    return out;
  }

  function tanglish(text) {
    if (!text) return '';
    let r = text;
    if (/[\u0B80-\u0BFF]/.test(r)) {
      r = r.replace(/[\u0B80-\u0BFF]+/g, m => tamilToRoman(m));
    }
    return r.replace(/\s+/g, ' ').trim();
  }

  /* ═══════════════════════════════════════════════════════════════
     2 · CHIME ENGINE  (Web Audio oscillator — zero overlap)
     ═══════════════════════════════════════════════════════════════ */
  let _actx = null;
  let _chimeNodes = [];
  function actx() {
    if (!_actx) { const A = window.AudioContext||window.webkitAudioContext; if(A) _actx=new A(); }
    if (_actx && _actx.state==='suspended') _actx.resume().catch(()=>{});
    return _actx;
  }
  function stopChimes() {
    for (const o of _chimeNodes) { try { o.stop(); o.disconnect(); } catch(_){} }
    _chimeNodes = [];
  }
  function tone(freq, ms, delay, type, vol) {
    if (!S.chimes) return;
    try {
      const ctx = actx(); if(!ctx) return;
      const t0 = ctx.currentTime+delay/1000, dur = ms/1000;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type=type; o.frequency.setValueAtTime(freq,t0);
      g.gain.setValueAtTime(0.001,t0);
      g.gain.exponentialRampToValueAtTime(vol,t0+0.02);
      g.gain.exponentialRampToValueAtTime(0.001,t0+dur);
      o.connect(g); g.connect(ctx.destination);
      o.onended = () => { _chimeNodes = _chimeNodes.filter(x => x !== o); };
      _chimeNodes.push(o);
      o.start(t0); o.stop(t0+dur+0.02);
    } catch(_){}
  }
  function chimeWake()  { stopChimes(); tone(587,100,0,'sine',0.20); tone(880,150,90,'sine',0.22); }
  function chimeDone()  { stopChimes(); tone(523,80,0,'triangle',0.15); tone(784,120,75,'sine',0.18); }
  function chimeCancel(){ stopChimes(); tone(440,90,0,'sine',0.15); tone(330,140,85,'sine',0.15); }

  /* ═══════════════════════════════════════════════════════════════
     3 · FAR-FIELD MIC GAIN BOOSTER
         Keeps an AudioContext consumer connected to getUserMedia
         so Chrome's hardware AGC stays hot and noiseSuppression
         stays OFF — without this, distant voices are gated out.
     ═══════════════════════════════════════════════════════════════ */
  let _mic = null, _micCtx = null, _micPoll = null, _micLock = null;
  async function micBoostStart() {
    if (_mic) return;
    if (_micLock) return _micLock;
    _micLock = (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false, noiseSuppression: false,
            autoGainControl: true, channelCount: 1,
            googEchoCancellation: false, googAutoGainControl: true,
            googAutoGainControl2: true, googNoiseSuppression: false,
            googHighpassFilter: true
          }
        });
        _mic = stream;
        const A = window.AudioContext||window.webkitAudioContext;
        if (A) {
          _micCtx = new A();
          if (_micCtx.state === 'suspended') await _micCtx.resume().catch(()=>{});
          const src = _micCtx.createMediaStreamSource(_mic);
          const amp = _micCtx.createGain(); amp.gain.value = 3.5;
          const ana = _micCtx.createAnalyser(); ana.fftSize = 256;
          src.connect(amp); amp.connect(ana);
          const buf = new Uint8Array(ana.frequencyBinCount);
          _micPoll = setInterval(() => {
            if (_micCtx?.state==='suspended') _micCtx.resume().catch(()=>{});
            ana.getByteFrequencyData(buf);
          }, 500);
        }
      } catch(_) { micBoostStop(); }
      finally { _micLock = null; }
    })();
    return _micLock;
  }
  function micBoostStop() {
    clearInterval(_micPoll); _micPoll=null;
    try { _mic?.getTracks().forEach(t=>t.stop()); } catch(_){}
    try { _micCtx?.close().catch(()=>{}); } catch(_){}
    _mic=null; _micCtx=null;
  }

  /* ═══════════════════════════════════════════════════════════════
     4 · PLATFORM ADAPTER  —  ChatGPT & Gemini editor injection
     ═══════════════════════════════════════════════════════════════ */
  const PA = {
    get isChatGPT() { return /chatgpt\.com|openai\.com/.test(location.hostname); },
    get isGemini()  { return location.hostname.includes('gemini.google.com'); },
    get name()      { return this.isChatGPT?'ChatGPT':this.isGemini?'Gemini':'AI'; },

    editor() {
      if (this.isChatGPT) return (
        document.querySelector('#prompt-textarea') ||
        document.querySelector('div.ProseMirror[contenteditable="true"]') ||
        document.querySelector('form textarea')
      );
      if (this.isGemini) return (
        document.querySelector('rich-textarea div.ql-editor[contenteditable="true"]') ||
        document.querySelector('div.ql-editor[contenteditable="true"]') ||
        document.querySelector('rich-textarea [contenteditable="true"]') ||
        document.querySelector('div[contenteditable="true"][role="textbox"]')
      );
      return document.querySelector('[contenteditable="true"],textarea');
    },

    caretEnd(ed) {
      if (!ed) return;
      try {
        ed.focus();
        if (ed.tagName==='TEXTAREA'||ed.tagName==='INPUT') {
          const l=(ed.value||'').length; ed.setSelectionRange(l,l); return;
        }
        const s=window.getSelection(); if(!s) return;
        const r=document.createRange(); r.selectNodeContents(ed); r.collapse(false);
        s.removeAllRanges(); s.addRange(r);
      } catch(_){}
    },

    // Single-shot text placement — no duplicate InputEvent glitch
    place(text) {
      const ed = this.editor();
      if (!ed) return false;
      ed.focus();

      if (ed.tagName==='TEXTAREA'||ed.tagName==='INPUT') {
        const proto = ed.tagName==='TEXTAREA'
          ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const set = Object.getOwnPropertyDescriptor(proto,'value')?.set;
        if (set) set.call(ed,text); else ed.value=text;
        ed.dispatchEvent(new Event('input',{bubbles:true}));
        ed.dispatchEvent(new Event('change',{bubbles:true}));
        this.caretEnd(ed);
        return true;
      }

      // ContentEditable (ProseMirror / Quill)
      try {
        ed.focus();
        const sel = window.getSelection();
        if (sel) {
          const rng = document.createRange();
          rng.selectNodeContents(ed); sel.removeAllRanges(); sel.addRange(rng);
        } else {
          document.execCommand('selectAll', false, null);
        }
        const ok = text === ''
          ? document.execCommand('delete', false, null)
          : document.execCommand('insertText', false, text);
        if (ok) {
          if (text) ed.classList.remove('ql-blank');
          this.caretEnd(ed);
          return true;
        }
      } catch(_){}

      // Last-resort fallback
      try {
        let p = ed.querySelector('p');
        if (!p) { p=document.createElement('p'); ed.appendChild(p); }
        p.textContent=text;
        if(text){ p.classList.remove('placeholder'); ed.classList.remove('ql-blank'); }
        ed.dispatchEvent(new InputEvent('input',{bubbles:true,composed:true,cancelable:true,inputType:'insertText',data:text}));
        this.caretEnd(ed);
      } catch(_){ return false; }
      return true;
    },

    clear() { const ed=this.editor(); if(ed) this.place(''); },

    triggerStop() {
      if(window.speechSynthesis) window.speechSynthesis.cancel();
      const b=document.querySelector('button[data-testid="stop-button"]')||document.querySelector('button[aria-label*="Stop" i]');
      if(b){ b.click(); return true; } return false;
    }
  };

  /* ═══════════════════════════════════════════════════════════════
     5 · HUD  —  Floating glassmorphic pill + transcript preview
     ═══════════════════════════════════════════════════════════════ */
  class Hud {
    constructor(cbs) {
      this.cbs = cbs;
      this.els = {};
      this._mount();
    }

    _mount() {
      // Neutralise stale HUDs from previous loads
      document.querySelectorAll('#hey-ai-hud').forEach(old => {
        old.removeAttribute('id');
        old.style.cssText='display:none!important;pointer-events:none!important;visibility:hidden!important';
        while(old.firstChild) old.removeChild(old.firstChild);
      });

      const transcript = h('div', {cls:'hey-ai-transcript-text placeholder', id:'hey-ai-txt',
        txt:'Speak in English or Tanglish…'});
      const timer = h('div', {cls:'hey-ai-timer-bar', id:'hey-ai-timer'});
      const btnCancel = h('button', {type:'button', cls:'hey-ai-btn hey-ai-btn-cancel', txt:'Cancel'});
      const btnDone   = h('button', {type:'button', cls:'hey-ai-btn hey-ai-btn-done', txt:'Put in Box ✓'});

      const box = h('div', {cls:'hey-ai-transcript-box'}, [
        h('div', {cls:'hey-ai-transcript-header'}, [
          h('span', {txt:'🎙️ Tanglish + English'}),
          h('span', {txt:'Press Enter ↵ to send'})
        ]),
        transcript,
        h('div', {cls:'hey-ai-timer-track'}, [timer]),
        h('div', {cls:'hey-ai-actions'}, [btnCancel, btnDone])
      ]);

      const icon = h('div', {cls:'hey-ai-icon-wrap', id:'hey-ai-icon'}, [
        micSvg(),
        h('div', {cls:'hey-ai-wave'}, [h('span'),h('span'),h('span')])
      ]);
      const status = h('div', {cls:'hey-ai-status-text', id:'hey-ai-status'});
      const langBtn = h('button', {type:'button', cls:'hey-ai-lang-btn', id:'hey-ai-lang',
        title:'Switch Tanglish ↔ English-only'});
      const muteBtn = h('button', {type:'button', cls:'hey-ai-mute-btn', id:'hey-ai-mute',
        title:'Toggle voice wake ON/OFF', txt:'⚡'});
      const drag = h('div', {cls:'hey-ai-drag-handle', title:'Drag to move', txt:'⋮⋮'});
      const pill = h('div', {cls:'hey-ai-pill', id:'hey-ai-pill',
        title:'Say "Hey" from anywhere or click here'}, [icon, status, langBtn, muteBtn, drag]);
      const root = h('div', {id:'hey-ai-hud', 'data-state':'standby'}, [box, pill]);

      (document.body||document.documentElement).appendChild(root);

      Object.assign(this.els, {root, transcript, timer, btnCancel, btnDone, icon, status, langBtn, muteBtn, pill, drag});
      this._setStandbyLabel();
      this._syncLang();

      pill.addEventListener('click', e => {
        if (e.target.closest('#hey-ai-mute,#hey-ai-lang,.hey-ai-drag-handle')) return;
        this.cbs.onPill();
      });
      langBtn.addEventListener('click', e => { e.stopPropagation(); this.cbs.onLang(); });
      muteBtn.addEventListener('click', e => { e.stopPropagation(); this.cbs.onMute(); });
      btnCancel.addEventListener('click', e => { e.stopPropagation(); this.cbs.onCancel(); });
      btnDone.addEventListener('click', e => { e.stopPropagation(); this.cbs.onDone(); });
      this._initDrag();
    }

    ensure() {
      if (this.els.root && !document.contains(this.els.root) && document.body)
        document.body.appendChild(this.els.root);
    }

    _setStandbyLabel(msg) {
      const el = this.els.status; if(!el) return;
      while(el.firstChild) el.removeChild(el.firstChild);
      if (msg) { el.textContent=msg; return; }
      el.appendChild(document.createTextNode('🟢 Say '));
      el.appendChild(h('span', {cls:'hey-ai-wake-hl', txt:'"Hey"'}));
      el.appendChild(document.createTextNode(' or click'));
    }

    _syncLang() {
      const b = this.els.langBtn; if(!b) return;
      const t = S.lang==='ta-IN';
      b.textContent = t ? 'TANGLISH' : 'ENG-ONLY';
      b.classList.toggle('eng', !t);
    }

    state(s, msg) {
      if (!this.els.root) return;
      this.els.root.setAttribute('data-state', s);
      this._syncLang();
      const st = this.els.status, mu = this.els.muteBtn;
      if (s==='standby')   { this._setStandbyLabel(msg); mu.style.color='#10b981'; this.timer(0); }
      else if (s==='recording') { st.textContent=msg||'🎙️ Speak now…'; mu.style.color='#ef4444'; }
      else if (s==='placed')    { st.textContent=msg||'✅ In box — Enter ↵'; this.timer(100); }
      else if (s==='muted')     { st.textContent=msg||'Voice Off (click to enable)'; mu.style.color='#64748b'; }
      else if (s==='error')     { st.textContent=msg||'👆 Click to allow Mic'; mu.style.color='#f59e0b'; }
    }

    transcript(t) {
      const el = this.els.transcript; if(!el) return;
      if (t?.trim()) { el.textContent=t; el.classList.remove('placeholder'); }
      else { el.textContent='Speak in English or Tanglish…'; el.classList.add('placeholder'); }
    }

    timer(pct) {
      if (this.els.timer) this.els.timer.style.width = `${Math.max(0,Math.min(100,pct))}%`;
    }

    _initDrag() {
      const c=this.els.root, d=this.els.drag;
      let dr=false, sx, sy, oR, oB;
      d.addEventListener('mousedown', e=>{
        dr=true; sx=e.clientX; sy=e.clientY;
        const r=c.getBoundingClientRect();
        oR=innerWidth-r.right; oB=innerHeight-r.bottom; e.preventDefault();
      });
      addEventListener('mousemove', e=>{
        if(!dr) return;
        c.style.right  = Math.max(10,Math.min(innerWidth-180,  oR+(sx-e.clientX)))+'px';
        c.style.bottom = Math.max(10,Math.min(innerHeight-80, oB+(sy-e.clientY)))+'px';
      });
      addEventListener('mouseup', ()=>{ dr=false; });
    }

    destroy() {
      if (this.els.root) {
        this.els.root.removeAttribute('id');
        this.els.root.style.display='none';
        this.els.root.remove();
        this.els.root=null;
      }
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     6 · VOICE CONTROLLER  —  state machine (standby → recording → placed → standby)
     ═══════════════════════════════════════════════════════════════ */
  class Voice {
    constructor() {
      this.dead = false;
      this.mode = 'standby';        // standby | recording | placed | muted | error
      this.rec  = null;
      this.running = false;
      this.starting = false;
      this.selfAbort = false;
      this.otherTab = false;
      this.t0 = 0;
      this.restartTmr = null;
      this.hbInterval = null;

      this.minIdx = 0;
      this.stripWake = true;
      this.best = new Map();
      this.chunks = [];
      this.sessionText = '';
      this.prompt = '';
      this.lastChange = 0;
      this.lastFinal = false;
      this.silenceInt = null;
      this.idleTmr = null;

      this.hud = new Hud({
        onPill:   () => this.pillClick(),
        onLang:   () => this.toggleLang(),
        onMute:   () => this.toggleMute(),
        onCancel: () => this.cancel(),
        onDone:   () => this.placeInBox()
      });

      this._teardown = () => this.destroy();
      document.addEventListener('hey-ai-teardown', this._teardown);

      this._buildRec();
      this._bindVisibility();
      this._heartbeat();
    }

    /* ── wake word list (tight phonetics for "Hey" — avoids ambient noise false positives) ── */
    _wake() {
      const ws = new Set((S.wakeWords||['hey']).map(w=>w.trim().toLowerCase()).filter(Boolean));
      if (ws.has('hey')) {
        for (const v of ['hey chatgpt','hey gemini','hey there','hey bro','hey machi','hey machan','hey ai',
          'hey','hay','hae','hei','ey','ae','aye'])
          ws.add(v);
      }
      return [...ws].sort((a,b)=>b.length-a.length);
    }

    _isHeyish(text) {
      if (!text) return false;
      const c = text.toLowerCase().replace(/[.,!?;:-]+/g,'').trim();
      return /^(?:hey|hay|hae|hei|ey|ae|aye)$/.test(c);
    }

    _stripWake(text) {
      if (!text) return '';
      let c = tanglish(text);
      const ws = this._wake();
      // Strip everything up to and including the first wake word
      for (const w of ws) {
        const re = new RegExp(`^.*?\\b${w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}\\b[\\s,.:;!?-]*`,'i');
        if (re.test(c)) { c=c.replace(re,'').trim(); break; }
      }
      // Strip any additional repeated wake words
      for (let p=0;p<4;p++) {
        let hit=false;
        for (const w of ws) {
          const re = new RegExp(`^[\\s,.:;!?-]*\\b${w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}\\b[\\s,.:;!?-]*`,'i');
          if (re.test(c)) { c=c.replace(re,'').trim(); hit=true; break; }
        }
        if (!hit) break;
      }
      if (this._isHeyish(c)) return '';
      return c.trim();
    }

    /* ── SpeechRecognition ── */
    _buildRec() {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) { this._setState('error','Speech API unsupported'); return; }
      const r = new SR();
      r.continuous=true; r.interimResults=true; r.maxAlternatives=5;
      r.lang = S.lang||'ta-IN';

      r.onstart = () => {
        this.starting=false; this.selfAbort=false; this.otherTab=false; this.t0=Date.now();
        if (this.dead) return;
        this.running=true; this.minIdx=0; this.best.clear();
        if (!_mic) micBoostStart().catch(()=>{});
        if (this.mode!=='recording' && this.mode!=='placed' && S.enabled) this._setState('standby');
      };

      r.onresult = e => { if (!this.dead) this._onResult(e); };

      r.onerror = e => {
        this.starting=false; if(this.dead) return;
        if (e.error==='not-allowed'||e.error==='service-not-allowed') {
          this.running=false; this._setState('error','⚠️ Click here to allow Mic');
        } else if (e.error==='aborted') {
          this.running=false;
          if (!this.selfAbort && (!document.hasFocus()||document.visibilityState!=='visible')) this.otherTab=true;
          this.selfAbort=false;
        } else if (e.error==='audio-capture') {
          this.running=false; this._setState('error','⚠️ No Mic detected');
        }
      };

      r.onend = () => {
        this.starting=false; this.running=false;
        const dur = Date.now()-this.t0;
        if (this.dead) return;
        if (this.mode==='recording') {
          if (this.sessionText.trim()) { this.chunks.push(this.sessionText.trim()); this.sessionText=''; }
          this.minIdx=0; this.best.clear(); this.stripWake=false;
        }
        if (S.enabled && this.mode!=='muted' && this.mode!=='error' && this._vis() && !this.otherTab) {
          clearTimeout(this.restartTmr);
          this.restartTmr = setTimeout(()=>this.start(), dur<400?250:15);
        }
      };

      this.rec = r;
    }

    _vis() { return document.visibilityState==='visible'; }

    _bindVisibility() {
      this._onVis = () => {
        if (this.dead) return;
        if (this._vis()) { this.otherTab=false; if(S.enabled&&this.mode!=='muted'){ this._setState('standby'); this.start(); } }
        else this.stop();
      };
      this._onFocus = () => {
        if(this.dead) return; this.otherTab=false;
        if(S.enabled&&this.mode!=='muted'&&!this.running) this.start();
      };
      this._onClick = e => {
        if(this.dead) return;
        if(e.target?.closest?.('#hey-ai-hud')) return;
        this.otherTab=false;
        if(S.enabled&&this.mode!=='muted'){ if(!_mic) micBoostStart().catch(()=>{}); if(!this.running) this.start(); }
      };
      this._onKey = e => { if(e.altKey&&e.code==='Space'){ e.preventDefault(); this.pillClick(); } };
      this._onSettings = () => { this.reloadSettings(); };

      document.addEventListener('visibilitychange', this._onVis);
      addEventListener('focus', this._onFocus);
      document.addEventListener('click', this._onClick, {passive:true});
      addEventListener('keydown', this._onKey);
      addEventListener('hey-ai-settings-updated', this._onSettings);
    }

    _abortRec() {
      if (this.rec && this.running) {
        this.selfAbort = true;
        try { this.rec.abort(); } catch(_) {}
        this.running = false;
      }
    }

    reloadSettings() {
      if (this.dead) return;
      const prevLang = S.lang;
      const prevEnabled = S.enabled;
      load();
      this.hud._syncLang();
      if (!S.enabled) {
        this.stop();
        this._setState('muted');
        return;
      }
      if (!prevEnabled && S.enabled) {
        this.otherTab = false;
        this._setState('standby');
        this.reqMic().catch(() => {});
        return;
      }
      if (prevLang !== S.lang) {
        this._abortRec();
        if (!this.running && this._vis()) this.start();
      }
    }

    _heartbeat() {
      this.hbInterval = setInterval(() => {
        if(this.dead) return;
        this.hud.ensure();
        if (!this._vis()) { if(this.running||_mic) this.stop(); return; }
        if (S.enabled && this.mode!=='muted' && this.mode!=='error' && !this.otherTab && !this.running && !this.starting)
          this.start();
      }, 1500);
    }

    async reqMic() {
      if(this.dead) return;
      this.otherTab=false;
      try {
        await micBoostStart();
        if(this.mode==='error'&&S.enabled) this._setState('standby');
        this.start();
      } catch(_) { this._setState('error','⚠️ Allow Mic in browser URL bar'); }
    }

    start() {
      if(this.dead||!this._vis()) return;
      if(!_mic) micBoostStart().catch(()=>{});
      if(!this.rec||this.running||this.starting) return;
      try { this.starting=true; this.rec.lang=S.lang||'ta-IN'; this.rec.start(); }
      catch(_){ this.starting=false; }
    }

    stop() {
      clearTimeout(this.restartTmr); this._clearTimers(); this.starting=false;
      micBoostStop();
      this._abortRec();
    }

    _setState(s, msg) { if(!this.dead){ this.mode=s; this.hud.state(s,msg); } }

    /* ── speech result handler ── */
    _onResult(ev) {
      const res = ev.results;
      if (!res||!res.length) return;

      // STANDBY — listen for "Hey" (check top 3 alternatives to prevent random noise false triggers)
      if (this.mode==='standby') {
        const ws = this._wake();
        for (let i = Math.max(ev.resultIndex, this.minIdx); i<res.length; i++) {
          let hit = false;
          const alts = Math.min(res[i].length, 3);
          for (let a=0; a<alts; a++) {
            const raw = (res[i][a]?.transcript||'').trim();
            if (!raw) continue;
            const t = tanglish(raw);
            if (this._isHeyish(t)) { hit=true; break; }
            for (const w of ws) {
              if (new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}\\b`,'i').test(t)) { hit=true; break; }
            }
            if (hit) break;
          }
          if (hit) { this.minIdx=i; this.stripWake=true; this._enterRec(); break; }
          else if (res[i].isFinal) this.minIdx=i+1;
        }
      }

      // RECORDING — capture speech
      if (this.mode==='recording') {
        const ws = this._wake();
        for (let i=this.minIdx; i<res.length; i++) {
          let raw = '';
          // On the wake chunk, pick the alternative that contains the wake word
          if (i===this.minIdx && this.stripWake) {
            for (let a=0;a<res[i].length;a++) {
              const c = tanglish(res[i][a]?.transcript||'');
              if (!c) continue;
              const hasW = this._isHeyish(c) || ws.some(w=>new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}\\b`,'i').test(c));
              if (hasW) { raw=c; break; }
            }
          }
          if (!raw) {
            for (let a=0;a<res[i].length;a++) {
              const c=tanglish(res[i][a]?.transcript||'');
              if(c){ raw=c; break; }
            }
          }

          let cleaned = raw;
          if (i===this.minIdx && this.stripWake) cleaned = this._stripWake(raw);

          if (cleaned.length>0) this.best.set(i, cleaned);
          else if (raw.length>0) this.best.delete(i);
        }

        const parts=[];
        for (let i=this.minIdx;i<res.length;i++) { const c=this.best.get(i); if(c) parts.push(c); }
        this.sessionText = parts.join(' ').trim();
        const full = [...this.chunks, this.sessionText].filter(Boolean).join(' ').trim();
        this.lastFinal = !!(res[res.length-1]?.isFinal);

        if (full !== this.prompt) {
          this.prompt = full;
          if (full) this.lastChange = Date.now();
          this.hud.transcript(full);
        }

        // Voice commands
        const norm = this.prompt.toLowerCase().replace(/[.!?]+$/,'').trim();
        if (['cancel','clear','never mind','nevermind','venaam'].includes(norm)) { PA.clear(); this.cancel(); return; }
        if (['stop','stop generating'].includes(norm)) { PA.triggerStop(); this.cancel(); return; }

        if (this.prompt.length>0) { clearTimeout(this.idleTmr); this._silenceLoop(); }
      }
    }

    _enterRec() {
      this._clearTimers(); this.best.clear(); this.chunks=[]; this.sessionText=''; this.prompt='';
      this.lastChange=Date.now(); this.lastFinal=false;
      chimeWake(); this.hud.transcript(''); this._setState('recording','🎙️ Speak now…');
      this.idleTmr = setTimeout(()=>{ if(this.mode==='recording'&&!this.prompt.trim()) this.cancel(); }, 12000);
    }

    _silenceLoop() {
      if (this.silenceInt) return;
      const base = Math.max(800, Number(S.silenceMs)||2200);
      const interimHold = Math.min(1400, Math.round(base * 0.65));
      let silStart = Date.now();
      this.silenceInt = setInterval(()=>{
        if(this.dead){ clearInterval(this.silenceInt); return; }
        if(this.mode!=='recording'||!this.prompt.trim()){ clearInterval(this.silenceInt); this.silenceInt=null; this.hud.timer(0); return; }
        const dt = Date.now()-this.lastChange;
        if (dt<400 || (!this.lastFinal&&dt<interimHold)) { silStart=Date.now(); this.hud.timer(10); return; }
        const q = Date.now()-silStart;
        this.hud.timer(Math.min(100, q/base*100));
        if (q>=base) { clearInterval(this.silenceInt); this.silenceInt=null; this.placeInBox(); }
      }, 60);
    }

    placeInBox() {
      if(this.mode!=='recording') return;
      this._clearTimers();
      const txt = this.prompt.trim();
      if (!txt) { this.cancel(); return; }
      PA.place(txt);
      chimeDone();
      this._setState('placed','✅ In box — Enter ↵');
      setTimeout(()=>{
        this._returnStandby();
        const ed=PA.editor(); if(ed) PA.caretEnd(ed);
      }, 1200);
    }

    cancel() { this._clearTimers(); chimeCancel(); this._returnStandby(); }

    _returnStandby() {
      this._clearTimers(); this.best.clear(); this.chunks=[]; this.sessionText=''; this.prompt='';
      this.minIdx=0; this.best.clear();
      this._abortRec();
      if(S.enabled) this._setState('standby'); else this._setState('muted');
    }

    _clearTimers() {
      clearInterval(this.silenceInt); this.silenceInt=null;
      clearTimeout(this.idleTmr); this.hud.timer(0);
    }

    pillClick() {
      if(this.dead) return; this.otherTab=false;
      if(this.mode==='error') { save({enabled:true}); this.reqMic().catch(()=>{}); return; }
      if(this.mode==='muted') { save({enabled:true}); this._setState('standby'); this.reqMic().catch(()=>{}); return; }
      if(this.mode==='standby') {
        if(!this.running) this.reqMic().catch(()=>{});
        this.stripWake=false; this._enterRec();
      } else if(this.mode==='recording') this.placeInBox();
    }

    toggleLang() {
      save({lang: S.lang==='ta-IN'?'en-IN':'ta-IN'});
      this.hud._syncLang();
      if(this.rec&&this.running) this._abortRec();
      else if(S.enabled&&this.mode!=='muted') this.start();
    }

    toggleMute() {
      if(this.dead) return; this.otherTab=false;
      save({enabled:!S.enabled});
      if(S.enabled){ this._setState('standby'); this.reqMic().catch(()=>{}); }
      else { this.stop(); this._setState('muted'); }
    }

    destroy() {
      if(this.dead) return; this.dead=true;
      clearInterval(this.hbInterval);
      document.removeEventListener('hey-ai-teardown', this._teardown);
      document.removeEventListener('visibilitychange', this._onVis);
      removeEventListener('focus', this._onFocus);
      document.removeEventListener('click', this._onClick);
      removeEventListener('keydown', this._onKey);
      removeEventListener('hey-ai-settings-updated', this._onSettings);
      stopChimes(); micBoostStop(); this.stop(); this.hud.destroy();
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     7 · BOOT
     ═══════════════════════════════════════════════════════════════ */
  load();
  const vc = new Voice();
  if (S.enabled) { vc._setState('standby'); if(vc._vis()) vc.start(); }
  else vc._setState('muted');
})();
