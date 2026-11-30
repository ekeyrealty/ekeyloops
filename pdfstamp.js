/* eKeyLoops PDF stamping: writes field values, signatures, whiteout and
   strikethroughs onto a PDF, and can add a signing certificate page.
   Shared by the team app (download / print) and the signing function. */
(function (root) {
  'use strict';
  // Standard PDF fonts only cover Latin-1; swap anything else for a close character.
  function clean(s) {
    return String(s == null ? '' : s)
      .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
      .replace(/[–—]/g, '-').replace(/…/g, '...')
      .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
  }
  function dataUrlBytes(u) {
    const b64 = String(u).split(',')[1] || '';
    if (typeof atob === 'function') {
      const bin = atob(b64); const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return Uint8Array.from(Buffer.from(b64, 'base64'));
  }
  // Fraction box (top-left origin, as shown on screen) to PDF points (bottom-left origin), honouring page rotation.
  function boxOn(page, f) {
    const { width: W, height: H } = page.getSize();
    const rot = ((page.getRotation().angle % 360) + 360) % 360;
    const vw = rot % 180 ? H : W, vh = rot % 180 ? W : H; // size as viewed
    const x = f.x * vw, y = f.y * vh, w = f.w * vw, h = f.h * vh; // viewed coords, top-left origin
    // map viewed (top-left) to unrotated PDF user space
    if (rot === 0) return { x, y: H - y - h, w, h, rot };
    if (rot === 90) return { x: y, y: x, w: h, h: w, rot };
    if (rot === 180) return { x: W - x - w, y: y, w, h, rot };
    return { x: W - y - h, y: H - x - w, w: h, h: w, rot }; // 270
  }
  async function stamp(PDFLib, bytes, fields, opts) {
    opts = opts || {};
    const { PDFDocument, StandardFonts, rgb, degrees } = PDFLib;
    const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const form = (() => { try { return pdf.getForm(); } catch (e) { return null; } })();
    // flatten any interactive form so typed values stay put
    // dropForm: the form's own values were imported as fields, so clear them and draw ours instead
    if (form && opts.dropForm) {
      for (const fld of form.getFields()) { try { if (fld.setText) fld.setText(''); else if (fld.uncheck) fld.uncheck(); else if (fld.clear) fld.clear(); } catch (e) { /* keep going */ } }
    }
    if (form && opts.flattenForm !== false) { try { form.flatten(); } catch (e) { /* ignore broken forms */ } }
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const ink = rgb(0.08, 0.12, 0.35);
    const images = {};
    const img = async (u) => { if (!u) return null; if (images[u]) return images[u]; const b = dataUrlBytes(u); images[u] = /^data:image\/jpe?g/i.test(u) ? await pdf.embedJpg(b) : await pdf.embedPng(b); return images[u]; };
    const pages = pdf.getPages();
    // fields on page -1 go on an added signature page (used when a signer has no placed fields)
    if ((fields || []).some((f) => f.page === -1)) {
      const last = pages[pages.length - 1]; const lr = last ? ((last.getRotation().angle % 360) + 360) % 360 : 0;
      const sz = last ? last.getSize() : { width: 612, height: 792 }; const W = lr % 180 ? sz.height : sz.width, H = lr % 180 ? sz.width : sz.height;
      const sp = pdf.addPage([W, H]); const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
      sp.drawRectangle({ x: 0, y: H - 6, width: W, height: 6, color: rgb(0.957, 0.482, 0.125) });
      sp.drawText('Signature page', { x: W * 0.08, y: H * 0.9, size: 16, font: bold, color: rgb(0.15, 0.15, 0.15) });
      if (opts.sigPageTitle) sp.drawText(clean(opts.sigPageTitle).slice(0, 90), { x: W * 0.08, y: H * 0.9 - 18, size: 10, font, color: rgb(0.4, 0.4, 0.4) });
      const y1 = H * (1 - 0.30) - 2; sp.drawLine({ start: { x: W * 0.1, y: y1 }, end: { x: W * 0.55, y: y1 }, thickness: 0.8, color: rgb(0.5, 0.5, 0.5) });
      sp.drawLine({ start: { x: W * 0.6, y: y1 }, end: { x: W * 0.9, y: y1 }, thickness: 0.8, color: rgb(0.5, 0.5, 0.5) });
      sp.drawText('Signature', { x: W * 0.1, y: H * (1 - 0.30) - 9, size: 7, font, color: rgb(0.45, 0.45, 0.45) });
      sp.drawText('Date', { x: W * 0.6, y: H * (1 - 0.30) - 9, size: 7, font, color: rgb(0.45, 0.45, 0.45) });
      pages.push(sp); fields = fields.map((f) => f.page === -1 ? Object.assign({}, f, { page: pages.length - 1 }) : f);
    }
    for (const f of fields || []) {
      const page = pages[f.page || 0]; if (!page) continue;
      const b = boxOn(page, f); const rot = b.rot;
      const turned = (rot % 180) !== 0; // box is drawn rotated with the page
      const bw = turned ? b.h : b.w, bh = turned ? b.w : b.h;
      const v = f.value;
      if (f.type === 'white') { page.drawRectangle({ x: b.x, y: b.y, width: b.w, height: b.h, color: rgb(1, 1, 1) }); continue; }
      if (f.type === 'strike') { const midY = b.y + b.h / 2, midX = b.x + b.w / 2; if (turned) page.drawLine({ start: { x: midX, y: b.y }, end: { x: midX, y: b.y + b.h }, thickness: 1.4, color: rgb(0.8, 0.1, 0.1) }); else page.drawLine({ start: { x: b.x, y: midY }, end: { x: b.x + b.w, y: midY }, thickness: 1.4, color: rgb(0.8, 0.1, 0.1) }); continue; }
      if (f.type === 'check') { if (v) { const s = Math.min(b.w, b.h); const x0 = b.x + (b.w - s) / 2, y0 = b.y + (b.h - s) / 2; page.drawLine({ start: { x: x0 + s * .18, y: y0 + s * .5 }, end: { x: x0 + s * .42, y: y0 + s * .22 }, thickness: Math.max(1.2, s * .12), color: ink }); page.drawLine({ start: { x: x0 + s * .42, y: y0 + s * .22 }, end: { x: x0 + s * .85, y: y0 + s * .82 }, thickness: Math.max(1.2, s * .12), color: ink }); } continue; }
      if (f.type === 'radio') { if (v) { const s = Math.min(b.w, b.h); page.drawCircle({ x: b.x + b.w / 2, y: b.y + b.h / 2, size: s * .3, color: ink }); } continue; }
      if (f.type === 'sig' || f.type === 'init') {
        const u = typeof v === 'string' && v.indexOf('data:image') === 0 ? v : null;
        if (u) { const im = await img(u); const sc = Math.min(bw / im.width, bh / im.height); const w = im.width * sc, h = im.height * sc;
          if (!turned) page.drawImage(im, { x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, width: w, height: h });
          else page.drawImage(im, { x: b.x + (b.w + h) / 2, y: b.y + (b.h - w) / 2, width: w, height: h, rotate: degrees(rot) });
        } else if (v) { drawText(page, font, clean(v), b, bw, bh, turned, rot, ink, degrees, PDFLib); }
        continue;
      }
      if (v === undefined || v === null || v === '' || v === true || v === false) continue;
      drawText(page, font, clean(v), b, bw, bh, turned, rot, rgb(0.05, 0.05, 0.05), degrees, PDFLib);
    }
    if (opts.certificate) await addCertificate(PDFLib, pdf, font, opts.certificate);
    return pdf.save();
  }
  function drawText(page, font, text, b, bw, bh, turned, rot, color, degrees) {
    let size = Math.max(5, Math.min(12, bh * 0.68));
    while (size > 5 && font.widthOfTextAtSize(text, size) > bw - 2) size -= 0.5;
    let t = text; while (t.length > 1 && font.widthOfTextAtSize(t, size) > bw - 2) t = t.slice(0, -1);
    const pad = (bh - size) / 2 + size * 0.22;
    if (!turned && rot === 0) page.drawText(t, { x: b.x + 1.5, y: b.y + pad, size, font, color });
    else if (rot === 180) page.drawText(t, { x: b.x + b.w - 1.5, y: b.y + b.h - pad, size, font, color, rotate: degrees(180) });
    else if (rot === 90) page.drawText(t, { x: b.x + b.w - pad, y: b.y + 1.5, size, font, color, rotate: degrees(90) });
    else page.drawText(t, { x: b.x + pad, y: b.y + b.h - 1.5, size, font, color, rotate: degrees(270) });
  }
  async function addCertificate(PDFLib, pdf, font, c) {
    const { rgb, StandardFonts } = PDFLib;
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    let page = pdf.addPage([612, 792]); let y = 740;
    const orange = rgb(0.957, 0.482, 0.125), grey = rgb(0.4, 0.4, 0.4), dark = rgb(0.15, 0.15, 0.15);
    const line = (txt, o) => { o = o || {}; const f = o.bold ? bold : font; const size = o.size || 9.5;
      const words = clean(txt).split(' '); let cur = '';
      const flush = () => { if (y < 60) { page = pdf.addPage([612, 792]); y = 740; } page.drawText(cur, { x: o.x || 54, y, size, font: f, color: o.color || dark }); y -= size + 4; cur = ''; };
      for (const w of words) { const tryS = cur ? cur + ' ' + w : w; if (f.widthOfTextAtSize(tryS, size) > (o.max || 504)) { flush(); cur = w; } else cur = tryS; }
      if (cur) flush(); };
    page.drawRectangle({ x: 0, y: 762, width: 612, height: 30, color: orange });
    page.drawText('eKeyLoops  |  Signing certificate', { x: 54, y: 772, size: 12, font: bold, color: rgb(1, 1, 1) });
    line(c.title || 'Document', { bold: true, size: 14 }); y -= 2;
    line('Loop: ' + (c.loop || ''), { color: grey });
    line('Document ID: ' + (c.docId || '') + '   Completed: ' + (c.completed || ''), { color: grey });
    if (c.originalHash) line('SHA-256 of the document when first sent for signing: ' + c.originalHash, { color: grey, size: 8 });
    y -= 8;
    line('Signers', { bold: true, size: 11 });
    for (const s of c.signers || []) {
      line(s.name + (s.email ? ' <' + s.email + '>' : ''), { bold: true });
      line('Signed ' + (s.signedAt || '') + ' from IP ' + (s.ip || 'unknown') + '. Agreed to sign electronically ' + (s.consentAt || '') + '.', { x: 66, max: 492 });
      if (s.device) line('Device: ' + s.device, { x: 66, max: 492, color: grey, size: 8 });
      y -= 4;
    }
    y -= 6; line('Audit trail', { bold: true, size: 11 });
    for (const e of c.events || []) line(e, { size: 8.5, x: 66, max: 492 });
    y -= 8;
    line('Each signer agreed to use electronic records and signatures before signing. Signatures were applied by eKeyLoops for eKey Real Estate. Times are shown in UTC.', { color: grey, size: 8 });
  }
  const api = { stamp, clean, boxOn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EkeyStamp = api;
})(typeof self !== 'undefined' ? self : this);
