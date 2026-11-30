/* eKeyLoops client signing page. No account needed: the token in the link is the key. */
(function () {
  'use strict';
  const CFG = window.EKEY_CONFIG || {};
  const API = (CFG.supabaseUrl || '') + '/functions/v1/esign';
  const token = (new URLSearchParams(location.hash.slice(1)).get('t') || new URLSearchParams(location.search).get('t') || '').trim();
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const main = $('#main'), barEl = $('#bar'), sheetEl = $('#sheet');
  const S = { data: null, consent: false, started: false, sig: null, ini: null, values: {}, applied: {}, pages: {}, cur: null, busy: false, err: '' };
  const today = () => new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  async function api(body) {
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: CFG.supabaseAnonKey || '' }, body: JSON.stringify(Object.assign({ token }, body)) });
    let j = {}; try { j = await r.json(); } catch (e) { /* empty */ }
    if (!r.ok) throw new Error(j.error || 'Something went wrong. Please try again.');
    return j;
  }
  function stateScreen(kind, icon, title, text, extra) {
    barEl.innerHTML = '';
    main.innerHTML = '<div class="card state ' + kind + '"><div class="ic" aria-hidden="true">' + icon + '</div><h1>' + esc(title) + '</h1><p class="muted">' + text + '</p>' + (extra || '') + '</div>';
  }
  const dlList = (docs) => docs && docs.length ? '<div class="dl">' + docs.map((d) => '<a class="btn" href="' + esc(d.url) + '" target="_blank" rel="noopener" download>Download ' + esc(d.name) + '</a>').join('') + '<span class="small muted">Download links work for one hour. Ask your agent any time for another copy.</span></div>' : '';

  async function start() {
    if (!token || !CFG.supabaseUrl) return stateScreen('err', '!', 'This link is incomplete', 'Please open the full signing link from your agent\'s message.');
    try { S.data = await api({ action: 'open' }); } catch (e) { return stateScreen('err', '!', 'We couldn\'t open this link', esc(e.message)); }
    const d = S.data;
    if (d.state === 'waiting') return stateScreen('', '⏳', 'Not your turn yet', esc(d.sender.name) + ' will send this link again when the people signing before you are done.');
    if (d.state === 'declined') return stateScreen('err', '✕', 'You declined to sign', 'Your agent has been told. Contact ' + esc(d.sender.name) + ' if this was a mistake.');
    if (d.state === 'signed') return stateScreen('ok', '✓', 'You already signed', 'Thank you. Here is your copy.', dlList(d.docs));
    if (!d.docs.length) return stateScreen('err', '!', 'Nothing to sign', 'These documents are no longer available. Contact ' + esc(d.sender.name) + '.');
    d.docs.forEach((doc) => doc.fields.forEach((f) => { if (f.mine) { if (f.type === 'text' || f.type === 'name') S.values[f.id] = f.value || ''; if (f.type === 'check' || f.type === 'radio') S.values[f.id] = !!f.value; } }));
    intro();
  }

  function intro() {
    const d = S.data;
    main.innerHTML = '<div class="card"><p class="small muted" style="margin:0 0 4px">' + esc(d.loop.name) + '</p><h1>Hi ' + esc(d.signer.name.split(' ')[0]) + ', ' + esc(d.sender.name) + ' sent you ' + d.docs.length + ' document' + (d.docs.length > 1 ? 's' : '') + ' to sign</h1>' +
      '<ul class="docs-list">' + d.docs.map((x) => '<li>📄 <span>' + esc(x.name) + '</span><span class="small muted" style="margin-left:auto">' + x.fields.filter((f) => f.mine).length + ' to fill</span></li>').join('') + '</ul>' +
      '<label class="consent"><input type="checkbox" id="consent"' + (S.consent ? ' checked' : '') + '><span class="small">' + esc(d.consent) + '</span></label>' +
      '<div class="row" style="justify-content:space-between;align-items:center"><button class="btn link" id="decline">Decline to sign</button><button class="btn primary" id="go"' + (S.consent ? '' : ' disabled') + '>Review and sign</button></div></div>';
    $('#consent').onchange = (e) => { S.consent = e.target.checked; $('#go').disabled = !S.consent; };
    $('#go').onclick = () => { S.started = true; renderDocs(); };
    $('#decline').onclick = declineSheet;
  }

  async function loadPages(doc) {
    if (S.pages[doc.id]) return S.pages[doc.id];
    if (!window.pdfjsLib) { await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/pdf.min.js'; s.onload = res; s.onerror = () => rej(new Error('Could not load the PDF viewer.')); document.head.appendChild(s); }); window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js'; }
    const pdf = await window.pdfjsLib.getDocument({ url: doc.url }).promise; const out = [];
    const scale = Math.min(2, Math.max(1.3, (window.devicePixelRatio || 1) * 1.1));
    for (let i = 1; i <= pdf.numPages; i++) { const pg = await pdf.getPage(i); const vp = pg.getViewport({ scale }); const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height); const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); await pg.render({ canvasContext: ctx, viewport: vp }).promise; out.push({ url: c.toDataURL('image/jpeg', 0.88), w: c.width, h: c.height }); }
    S.pages[doc.id] = out; return out;
  }
  const mineFields = () => S.data.docs.flatMap((d) => d.fields.filter((f) => f.mine).slice().sort((a, b) => (a.page === -1 ? 1e4 : a.page || 0) - (b.page === -1 ? 1e4 : b.page || 0) || a.y - b.y || a.x - b.x).map((f) => ({ d, f })));
  function isDone(f) {
    if (f.type === 'sig') return !!S.applied[f.id];
    if (f.type === 'init') return !!S.applied[f.id];
    if (f.type === 'date') return true;
    if (f.type === 'text' || f.type === 'name') return !!String(S.values[f.id] || '').trim() || f.required === false;
    return true; // checkboxes are optional choices
  }
  const required = () => mineFields().filter((x) => x.f.required !== false && ['sig', 'init', 'text', 'name'].includes(x.f.type));
  function fieldHTML(f) {
    const pos = 'left:' + f.x * 100 + '%;top:' + f.y * 100 + '%;width:' + f.w * 100 + '%;height:' + f.h * 100 + '%';
    if (!f.mine) {
      if (f.type === 'white') return '<div class="fld white" style="' + pos + '"></div>';
      if (f.type === 'strike') return '<div class="fld strike" style="' + pos + '"></div>';
      if (f.type === 'check' || f.type === 'radio') return f.value ? '<div class="fld ro chk" style="' + pos + ';justify-content:center">' + (f.type === 'check' ? '✓' : '●') + '</div>' : '';
      return '<div class="fld ro" style="' + pos + '">' + esc(f.value) + '</div>';
    }
    const done = isDone(f), cur = S.cur === f.id;
    const cls = 'fld mine' + (done && (f.type !== 'check' && f.type !== 'radio') ? ' done' : '') + (cur ? ' cur' : '');
    let inner = '';
    if (f.type === 'sig') inner = S.applied[f.id] && S.sig ? '<img src="' + S.sig + '" alt="Your signature">' : '<span class="lbl">✍ Sign</span>';
    else if (f.type === 'init') inner = S.applied[f.id] && S.ini ? '<img src="' + S.ini + '" alt="Your initials">' : '<span class="lbl">Initial</span>';
    else if (f.type === 'date') inner = '<span>' + esc(today()) + '</span>';
    else if (f.type === 'text' || f.type === 'name') return '<div class="' + cls + '" data-f="' + f.id + '" style="' + pos + '"><input type="text" data-v="' + f.id + '" value="' + esc(S.values[f.id] || '') + '" aria-label="' + (f.type === 'name' ? 'Your name' : 'Text') + '" placeholder="' + (f.type === 'name' ? 'Name' : 'Type here') + '"></div>';
    else if (f.type === 'check') inner = S.values[f.id] ? '✓' : '';
    else if (f.type === 'radio') inner = S.values[f.id] ? '●' : '';
    return '<button type="button" class="' + cls + (f.type === 'check' || f.type === 'radio' ? ' chk' : '') + '" data-f="' + f.id + '" style="' + pos + '" aria-label="' + ({ sig: 'Sign here', init: 'Initial here', date: 'Date', check: 'Checkbox', radio: 'Option' }[f.type] || 'Field') + '">' + inner + '</button>';
  }
  async function renderDocs() {
    const d = S.data;
    main.innerHTML = '<div class="card" style="padding:14px 16px"><b>' + esc(d.loop.name) + '</b><p class="small muted" style="margin:2px 0 0">Tap each orange box. Your signature is added where you tap.</p></div>' +
      d.docs.map((doc, i) => '<div class="doc-h"><span>📄</span><b>' + esc(doc.name) + '</b><span class="n small muted">' + (i + 1) + ' of ' + d.docs.length + '</span></div><div id="doc-' + esc(doc.id) + '"><div class="spin" aria-label="Loading"></div></div>').join('');
    renderBar();
    for (const doc of d.docs) {
      const host = $('#doc-' + CSS.escape(doc.id));
      try { const pages = await loadPages(doc); host.innerHTML = pages.map((p, i) => '<div class="page" data-page="' + i + '" style="aspect-ratio:' + (p.w / p.h).toFixed(4) + '"><img src="' + p.url + '" alt="Page ' + (i + 1) + '" draggable="false">' + doc.fields.filter((f) => (f.page || 0) === i).map(fieldHTML).join('') + '</div>').join('') + (doc.fields.some((f) => f.page === -1) ? '<div class="page sigpage" data-page="-1" style="aspect-ratio:' + (pages.length ? (pages[pages.length - 1].w / pages[pages.length - 1].h).toFixed(4) : '0.7727') + '"><div class="sp-h"><b>Signature page</b><span>Added to the end of ' + esc(doc.name) + '</span></div><div class="sp-l" style="left:10%;top:30%;width:45%">Signature</div><div class="sp-l" style="left:60%;top:30%;width:30%">Date</div>' + doc.fields.filter((f) => f.page === -1).map(fieldHTML).join('') + '</div>' : ''); }
      catch (e) { host.innerHTML = '<div class="card"><p class="err-line">This document could not be shown. Refresh the page to try again.</p></div>'; }
    }
    bindPage();
  }
  function refreshFields() {
    S.data.docs.forEach((doc) => doc.fields.forEach((f) => { if (!f.mine) return; const el = document.querySelector('[data-f="' + CSS.escape(f.id) + '"]'); if (!el || f.type === 'text' || f.type === 'name') { if (el) el.classList.toggle('done', isDone(f)); if (el) el.classList.toggle('cur', S.cur === f.id); return; } const tmp = document.createElement('div'); tmp.innerHTML = fieldHTML(f); el.replaceWith(tmp.firstChild); }));
    bindPage(); renderBar();
  }
  function bindPage() {
    main.querySelectorAll('button.fld.mine').forEach((b) => { b.onclick = () => tapField(b.dataset.f); });
    main.querySelectorAll('input[data-v]').forEach((inp) => { inp.oninput = () => { S.values[inp.dataset.v] = inp.value; const box = inp.closest('.fld'); const f = findField(inp.dataset.v); if (box && f) box.classList.toggle('done', isDone(f)); renderBar(); }; inp.onfocus = () => { S.cur = inp.dataset.v; }; });
  }
  const findField = (id) => { for (const d of S.data.docs) { const f = d.fields.find((x) => x.id === id); if (f) return f; } return null; };
  function tapField(id) {
    const f = findField(id); if (!f) return; S.cur = id;
    if (f.type === 'check' || f.type === 'radio') { S.values[id] = !S.values[id]; return refreshFields(); }
    if (f.type === 'sig') { if (S.sig && !S.applied[id]) { S.applied[id] = true; return refreshFields(); } return adopt('sig', id); }
    if (f.type === 'init') { if (S.ini && !S.applied[id]) { S.applied[id] = true; return refreshFields(); } return adopt('init', id); }
    refreshFields();
  }
  function renderBar() {
    const req = required(); const done = req.filter((x) => isDone(x.f)).length; const all = done === req.length;
    barEl.innerHTML = '<div class="bar"><div class="in"><div class="prog"><b class="small">' + (all ? 'All set. Ready to finish.' : done + ' of ' + req.length + ' required done') + '</b><div class="track"><i style="width:' + (req.length ? done / req.length * 100 : 100) + '%"></i></div></div>' +
      (all ? '<button class="btn primary" id="finish"' + (S.busy ? ' disabled' : '') + '>' + (S.busy ? 'Signing…' : 'Finish') + '</button>' : '<button class="btn primary" id="next">Next</button>') + '</div>' + (S.err ? '<p class="err-line small" style="max-width:880px;margin:6px auto 0">' + esc(S.err) + '</p>' : '') + '</div>';
    const n = $('#next'); if (n) n.onclick = gotoNext;
    const fb = $('#finish'); if (fb) fb.onclick = finish;
  }
  function gotoNext() {
    const nx = required().find((x) => !isDone(x.f)); if (!nx) return renderBar();
    S.cur = nx.f.id; refreshFields();
    const el = document.querySelector('[data-f="' + CSS.escape(nx.f.id) + '"]');
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); const inp = el.querySelector('input'); setTimeout(() => (inp || el).focus({ preventScroll: true }), 350); }
  }

  /* adopt a signature: draw it, or type it in a handwriting font */
  function adopt(kind, fieldId) {
    const isSig = kind === 'sig'; let mode = 'type';
    const name = S.data.signer.name; const initials = name.split(/\s+/).filter(Boolean).map((p) => p[0].toUpperCase()).join('').slice(0, 3);
    let text = isSig ? name : initials;
    const draw = () => {
      sheetEl.innerHTML = '<div class="sheet-bg" id="sbg"><div class="sheet" role="dialog" aria-modal="true" aria-label="' + (isSig ? 'Adopt your signature' : 'Adopt your initials') + '"><h2>' + (isSig ? 'Adopt your signature' : 'Adopt your initials') + '</h2>' +
        '<div class="tabs" role="tablist"><button role="tab" data-m="type" class="' + (mode === 'type' ? 'on' : '') + '">Type</button><button role="tab" data-m="draw" class="' + (mode === 'draw' ? 'on' : '') + '">Draw</button></div>' +
        (mode === 'type' ? '<input type="text" id="tname" value="' + esc(text) + '" aria-label="' + (isSig ? 'Full name' : 'Initials') + '"><div class="typed" id="tprev">' + esc(text) + '</div>' : '<canvas class="pad" id="pad" aria-label="Draw here"></canvas><div class="row" style="justify-content:space-between;margin-top:6px"><span class="small muted">Draw with your finger or mouse</span><button class="btn link" id="clr">Clear</button></div>') +
        '<p class="small muted">By selecting Adopt and sign, you agree this is your legal ' + (isSig ? 'signature' : 'initials') + '.</p><div class="row"><button class="btn" id="cancel">Cancel</button><button class="btn primary" id="adopt">Adopt and sign</button></div></div></div>';
      sheetEl.querySelectorAll('[data-m]').forEach((b) => { b.onclick = () => { mode = b.dataset.m; draw(); }; });
      $('#cancel').onclick = close; $('#sbg').onclick = (e) => { if (e.target.id === 'sbg') close(); };
      if (mode === 'type') { const t = $('#tname'); t.oninput = () => { text = t.value; $('#tprev').textContent = text; }; setTimeout(() => t.focus(), 50); }
      else pad();
      $('#adopt').onclick = async () => {
        let url;
        if (mode === 'type') { if (!text.trim()) return; url = await typedPng(text.trim(), isSig); }
        else { const c = $('#pad'); if (!c._inked) return; url = trimCanvas(c); }
        if (isSig) S.sig = url; else S.ini = url; S.applied[fieldId] = true; close(); refreshFields();
      };
    };
    const close = () => { sheetEl.innerHTML = ''; };
    function pad() {
      const c = $('#pad'); const r = c.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1; c.width = r.width * dpr; c.height = r.height * dpr;
      const ctx = c.getContext('2d'); ctx.scale(dpr, dpr); ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#1a2b5a';
      let down = false, last = null;
      const pt = (e) => { const b = c.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
      c.onpointerdown = (e) => { down = true; last = pt(e); c.setPointerCapture(e.pointerId); e.preventDefault(); };
      c.onpointermove = (e) => { if (!down) return; const p = pt(e); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.quadraticCurveTo(last.x, last.y, p.x, p.y); ctx.stroke(); last = p; c._inked = true; };
      c.onpointerup = c.onpointercancel = () => { down = false; };
      $('#clr').onclick = () => { ctx.clearRect(0, 0, c.width, c.height); c._inked = false; };
    }
    draw();
  }
  async function typedPng(text, big) {
    try { await document.fonts.load('600 64px "Dancing Script"'); } catch (e) { /* fall back */ }
    const c = document.createElement('canvas'); const ctx = c.getContext('2d'); const size = big ? 64 : 56;
    ctx.font = '600 ' + size + 'px "Dancing Script", "Caveat", cursive'; const w = Math.ceil(ctx.measureText(text).width) + 24;
    c.width = Math.max(60, w); c.height = Math.round(size * 1.5); ctx.font = '600 ' + size + 'px "Dancing Script", "Caveat", cursive'; ctx.fillStyle = '#1a2b5a'; ctx.textBaseline = 'middle'; ctx.fillText(text, 12, c.height / 2);
    return c.toDataURL('image/png');
  }
  function trimCanvas(c) {
    const ctx = c.getContext('2d'); const { width: w, height: h } = c; const d = ctx.getImageData(0, 0, w, h).data; let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
    if (x1 <= x0) return c.toDataURL('image/png');
    const pad = 8; const o = document.createElement('canvas'); o.width = x1 - x0 + pad * 2; o.height = y1 - y0 + pad * 2;
    o.getContext('2d').drawImage(c, x0 - pad, y0 - pad, o.width, o.height, 0, 0, o.width, o.height);
    // keep the upload small
    if (o.width > 900) { const s = 900 / o.width; const z = document.createElement('canvas'); z.width = 900; z.height = Math.round(o.height * s); z.getContext('2d').drawImage(o, 0, 0, z.width, z.height); return z.toDataURL('image/png'); }
    return o.toDataURL('image/png');
  }

  async function finish() {
    if (S.busy) return; S.busy = true; S.err = ''; renderBar();
    try {
      const values = {}; mineFields().forEach(({ f }) => { if (f.id in S.values) values[f.id] = S.values[f.id]; });
      const res = await api({ action: 'submit', consent: S.consent === true, signature: S.sig, initials: S.ini, values, localDate: today() });
      S.busy = false; window.scrollTo(0, 0);
      stateScreen('ok', '✓', 'All signed. Thank you!', esc(S.data.sender.name) + ' has been notified. Download your copy below.', dlList(res.docs));
    } catch (e) { S.busy = false; S.err = e.message; renderBar(); }
  }
  function declineSheet() {
    sheetEl.innerHTML = '<div class="sheet-bg" id="sbg"><div class="sheet" role="dialog" aria-modal="true" aria-label="Decline to sign"><h2>Decline to sign?</h2><p class="small muted">Your agent will be told. You can add a reason.</p><textarea id="reason" rows="3" placeholder="Reason (optional)"></textarea><div class="row"><button class="btn" id="cancel">Go back</button><button class="btn primary" id="dec">Decline</button></div><p class="err-line small" id="derr"></p></div></div>';
    $('#cancel').onclick = () => { sheetEl.innerHTML = ''; };
    $('#dec').onclick = async () => { try { await api({ action: 'decline', reason: $('#reason').value }); sheetEl.innerHTML = ''; stateScreen('err', '✕', 'You declined to sign', 'Your agent has been told.'); } catch (e) { $('#derr').textContent = e.message; } };
  }
  start();
})();
