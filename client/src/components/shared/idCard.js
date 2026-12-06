// Shared FABLAB ID card ("Design C · Brand Split").
//
// Every printable ID card in the system goes through this file so they all
// look the same: a colored top in the card type's color (curved bottom edge,
// faint ring pattern), logos in the two top corners so the lanyard slot in
// the middle stays clear, a round photo on the curve, the name, a role pill,
// and a large QR code with the details beside it.
//
// Card: 72 × 102 mm, printed 4 per A4 page with light cut lines.

import React from 'react';
import QRCode from 'react-qr-code';
import { renderToStaticMarkup } from 'react-dom/server';

// One color per card type. White text on each passes WCAG AA (≥ 4.5:1).
export const ID_CARD_TYPES = {
  beneficiary:      { ar: 'مستفيد',        en: 'Beneficiary',       color: '#D71F26' },
  volunteer:        { ar: 'متطوع',         en: 'Volunteer',         color: '#15803D' },
  workspace:        { ar: 'مساحة عمل',     en: 'Workspace',         color: '#2C4A7C' },
  workshop:         { ar: 'طالب ورشة',     en: 'Workshop',          color: '#6D28D9' },
  education:        { ar: 'طالب',          en: 'Student',           color: '#6D28D9' },
  summer:           { ar: 'الفاب لاب الصيفي', en: 'Summer FabLab',  color: '#6D28D9' },
  intern:           { ar: 'متدرب',         en: 'Intern',            color: '#0F766E' },
  staff:            { ar: 'فريق العمل',    en: 'Staff',             color: '#334155' },
  worker:           { ar: 'موظف',          en: 'Worker',            color: '#334155' },
  trainerAssistant: { ar: 'مساعد مدرب',    en: 'Trainer Assistant', color: '#334155' },
  mawhiba:          { ar: 'موهبة',         en: 'Mawhiba',           color: '#B45309' },
  elite:            { ar: 'النخبة',        en: 'Elite',             color: '#9D174D' },
};

const esc = (v) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// QR as inline SVG, rendered locally (no external service). No quiet zone in
// the SVG itself: the card's white QR box supplies it.
export function qrSvgMarkup(value) {
  if (!value) return '';
  return renderToStaticMarkup(
    React.createElement(QRCode, { value: String(value), size: 256, level: 'M', bgColor: '#ffffff', fgColor: '#0f172a' })
  );
}

const RINGS_TOP = `<svg class="idc-rings-top" viewBox="0 0 360 176" preserveAspectRatio="none" aria-hidden="true"><g fill="none" stroke="#ffffff" stroke-opacity="0.14" stroke-width="10"><circle cx="-10" cy="150" r="70"/><circle cx="-10" cy="150" r="110"/><circle cx="372" cy="-6" r="56"/><circle cx="372" cy="-6" r="92"/></g></svg>`;
const ringsBottom = (color) => `<svg class="idc-rings-bottom" viewBox="0 0 360 334" preserveAspectRatio="none" aria-hidden="true"><g fill="none" stroke="${color}" stroke-opacity="0.09" stroke-width="10"><circle cx="384" cy="96" r="52"/><circle cx="384" cy="96" r="88"/><circle cx="-16" cy="364" r="34"/><circle cx="-16" cy="364" r="62"/></g></svg>`;
const PERSON = `<svg viewBox="0 0 86 100" aria-hidden="true"><circle cx="43" cy="38" r="20" fill="#cbd5e1"/><path d="M6 100c0-22 17-36 37-36s37 14 37 36z" fill="#cbd5e1"/></svg>`;

export const ID_CARD_CSS = `
  .idc { width: 72mm; height: 102mm; position: relative; overflow: hidden; background: #fff; color: #0f172a;
         font-family: 'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, Arial, sans-serif; display: flex; flex-direction: column;
         box-sizing: border-box; outline: 0.2mm dashed #94a3b8; break-inside: avoid; page-break-inside: avoid; }
  .idc * { box-sizing: border-box; }
  .idc-top { height: 35.2mm; flex-shrink: 0; position: relative; overflow: hidden; display: flex; flex-direction: column;
             align-items: center; padding: 2.8mm 4mm 0; border-radius: 0 0 50% 50% / 0 0 7.2mm 7.2mm; }
  .idc-rings-top { position: absolute; inset: 0; width: 100%; height: 100%; }
  .idc-logos { position: relative; width: 100%; display: flex; align-items: flex-start; justify-content: space-between; }
  .idc-logo { background: #fff; border-radius: 2mm; display: flex; align-items: center; }
  .idc-logo.fab { padding: 1.2mm 2mm; } .idc-logo.fab img { height: 8mm; width: auto; display: block; }
  .idc-logo.fnd { padding: 1.8mm 2mm; } .idc-logo.fnd img { height: 6.8mm; width: auto; display: block; }
  .idc-slot { width: 13.2mm; height: 3.2mm; margin-top: 0.4mm; border-radius: 1.6mm; border: 0.3mm dashed rgba(255,255,255,0.6); }
  .idc-title { position: relative; color: #fff; font-size: 10.6pt; font-weight: 700; margin-top: 2mm; line-height: 1.25; text-align: center; }
  .idc-sub { position: relative; color: rgba(255,255,255,0.85); font-size: 5pt; font-weight: 600; letter-spacing: 0.6mm; margin-top: 0.3mm; direction: ltr; }
  .idc-rings-bottom { position: absolute; top: 35.2mm; left: 0; width: 72mm; height: 66.8mm; }
  .idc-photo { position: absolute; top: 24.4mm; left: 50%; transform: translateX(-50%); width: 22mm; height: 22mm; border-radius: 50%;
               background: #f1f5f9; border: 0.8mm solid #fff; overflow: hidden; display: flex; align-items: flex-end; justify-content: center;
               box-shadow: 0 0.8mm 2.8mm rgba(15,23,42,0.18); z-index: 2; }
  .idc-photo > img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: cover; display: block; }
  .idc-photo > svg { position: absolute; bottom: 0; left: 50%; transform: translateX(-50%); width: 17mm; height: 17.6mm; display: block; }
  .idc-body { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; align-items: center; padding: 12.4mm 4mm 2.6mm; }
  .idc-name { font-size: 14pt; font-weight: 700; line-height: 1.2; text-align: center; max-width: 100%;
              display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .idc-name.long { font-size: 12pt; } .idc-name.xlong { font-size: 10.5pt; }
  .idc-role { color: #fff; font-size: 8.5pt; font-weight: 700; padding: 0.5mm 4mm; border-radius: 999px; margin-top: 1.1mm; white-space: nowrap; }
  .idc-row { flex: 1; min-height: 0; width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 2.4mm; margin-top: 1.4mm; }
  .idc-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1.1mm; }
  .idc-f { display: flex; flex-direction: column; min-width: 0; }
  .idc-l { font-size: 6.2pt; color: #64748b; line-height: 1.3; }
  .idc-v { font-size: 8.2pt; font-weight: 600; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .idc-v.wrap { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .idc-v.ltr { direction: ltr; unicode-bidi: isolate; text-align: start; }
  [dir="rtl"] .idc-v.ltr { text-align: right; }
  .idc-v.id { font-family: 'IBM Plex Mono', Consolas, 'Courier New', monospace; font-size: 10.6pt; }
  .idc-info.dense { gap: 0.6mm; } .idc-info.dense .idc-l { font-size: 5.6pt; } .idc-info.dense .idc-v { font-size: 7.4pt; } .idc-info.dense .idc-v.id { font-size: 9.4pt; }
  .idc-qr { width: 35.2mm; height: 35.2mm; flex-shrink: 0; background: #fff; padding: 2mm; border-radius: 1.2mm; display: flex; }
  .idc-qr svg, .idc-qr img { width: 100%; height: 100%; display: block; image-rendering: pixelated; }
  .idc-qr.img { padding: 1.4mm; }
  /* Cards without a QR code: details in a centered two-column grid. */
  .idc-row.noqr { align-items: flex-start; margin-top: 4mm; }
  .idc-row.noqr .idc-info { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 3mm 4mm; }
  .idc-row.noqr .idc-f { align-items: center; text-align: center; padding-bottom: 1.6mm; border-bottom: 0.2mm solid #e2e8f0; }
  .idc-row.noqr .idc-l { font-size: 6.8pt; }
  .idc-row.noqr .idc-v { font-size: 9.4pt; max-width: 100%; }
  .idc-row.noqr .idc-v.ltr, [dir="rtl"] .idc-row.noqr .idc-v.ltr { text-align: center; }
  .idc-row.noqr .idc-v.id { font-size: 11pt; }
  .idc-row.noqr .idc-f.full { grid-column: 1 / -1; }
`;

/**
 * Build one card.
 * @param {object} o
 * @param {string} o.type          key of ID_CARD_TYPES
 * @param {string} [o.roleAr]      override role label (Arabic)
 * @param {string} [o.roleEn]      override role label (English)
 * @param {string} o.name
 * @param {string} [o.photo]       image URL / data URL
 * @param {string} [o.memberId]    shown first in the info column, in the card color
 * @param {string} [o.memberIdLabel]
 * @param {Array<{label:string,value:any,ltr?:boolean,wrap?:boolean}>} [o.rows]  extra details (max 4 incl. member ID fit comfortably)
 * @param {string} [o.qrValue]     value to encode locally
 * @param {string} [o.qrSrc]       or: a ready QR image (data URL from the server)
 * @param {boolean} [o.isRTL=true]
 */
export function buildIdCard(o) {
  const isRTL = o.isRTL !== false;
  const t = ID_CARD_TYPES[o.type] || ID_CARD_TYPES.beneficiary;
  const color = o.color || t.color;
  const roleAr = o.roleAr || t.ar;
  const roleEn = o.roleEn || t.en;
  const name = (o.name || '').trim() || (isRTL ? 'غير متوفر' : 'N/A');
  const nameCls = name.length > 32 ? 'xlong' : name.length > 22 ? 'long' : '';

  const fields = [];
  if (o.memberId) fields.push({ label: o.memberIdLabel || (isRTL ? 'رقم العضوية' : 'Member ID'), value: o.memberId, ltr: true, id: true });
  (o.rows || []).forEach(r => { if (r && r.value !== undefined && r.value !== null && String(r.value).trim() !== '') fields.push(r); });
  const hasQr = !!(o.qrSrc || o.qrValue);
  let shown = fields.slice(0, hasQr ? 5 : 6);
  const dense = hasQr && shown.length > 4;
  // No QR: two-column grid. With an odd count, one field (the one marked
  // `full`, else the last) spans both columns on the last row.
  let spanning = null;
  if (!hasQr && shown.length % 2 === 1) {
    spanning = shown.find(f => f.full) || shown[shown.length - 1];
    shown = [...shown.filter(f => f !== spanning), spanning];
  }

  const info = shown.map(f => {
    const cls = ['idc-v', f.ltr ? 'ltr' : '', f.wrap ? 'wrap' : '', f.id ? 'id' : ''].filter(Boolean).join(' ');
    const style = f.id ? ` style="color:${color}"` : '';
    const full = f === spanning;
    return `<div class="idc-f${full ? ' full' : ''}"><span class="idc-l">${esc(f.label)}</span><span class="${cls}"${style}>${esc(f.value)}</span></div>`;
  }).join('');

  let qr = '';
  if (o.qrSrc) qr = `<div class="idc-qr img"><img src="${esc(o.qrSrc)}" alt="QR"></div>`;
  else if (o.qrValue) qr = `<div class="idc-qr">${qrSvgMarkup(o.qrValue)}</div>`;

  const photo = o.photo
    ? `<img src="${esc(o.photo)}" alt="" onerror="this.remove()">`
    : '';

  return `
  <div class="idc" dir="${isRTL ? 'rtl' : 'ltr'}">
    <div class="idc-top" style="background:${color}">
      ${RINGS_TOP}
      <div class="idc-logos">
        <div class="idc-logo fab"><img src="/fablab.png" alt="FABLAB Al-Ahsa"></div>
        <div class="idc-slot" aria-hidden="true"></div>
        <div class="idc-logo fnd"><img src="/found.png" alt="Abdulmonem Al-Rashed Humanitarian Foundation"></div>
      </div>
      <div class="idc-title">بطاقة عضوية فاب لاب الأحساء</div>
      <div class="idc-sub">FABLAB AL-AHSA MEMBER CARD</div>
    </div>
    ${ringsBottom(color)}
    <div class="idc-photo">${PERSON}${photo}</div>
    <div class="idc-body">
      <div class="idc-name ${nameCls}">${esc(name)}</div>
      <div class="idc-role" style="background:${color}">${esc(roleAr)} · ${esc(roleEn)}</div>
      <div class="idc-row${hasQr ? '' : ' noqr'}">
        <div class="idc-info${dense ? ' dense' : ''}">${info}</div>
        ${qr}
      </div>
    </div>
  </div>`;
}

/**
 * Open a print window with the given cards, 4 per A4 page.
 * @param {string[]} cards  outputs of buildIdCard
 * @param {object} [opts]
 * @param {string} [opts.title]
 * @param {boolean} [opts.isRTL=true]
 * @param {Window} [opts.win]  an already-opened window (open it before any await so pop-up blockers allow it)
 */
export function printIdCards(cards, opts = {}) {
  const isRTL = opts.isRTL !== false;
  const list = (cards || []).filter(Boolean);
  const win = opts.win || window.open('', '_blank');
  if (!win) return null;
  const pages = [];
  for (let i = 0; i < list.length; i += 4) pages.push(`<div class="idc-page">${list.slice(i, i + 4).join('')}</div>`);
  const note = isRTL
    ? `مقاس البطاقة 72×102 ملم — قصّ على الخط المتقطع، والإطار المتقطع أعلى البطاقة هو مكان ثقب الحامل (${list.length} بطاقة)`
    : `Card size 72×102 mm — cut along the dashed line; the dashed slot at the top marks the lanyard hole (${list.length} card${list.length === 1 ? '' : 's'})`;
  const html = `<!DOCTYPE html>
<html dir="${isRTL ? 'rtl' : 'ltr'}" lang="${isRTL ? 'ar' : 'en'}">
<head>
<meta charset="UTF-8">
<title>${esc(opts.title || (isRTL ? 'بطاقات التعريف' : 'ID Cards'))}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet">
<style>
  @page { size: A4 portrait; margin: 10mm 8mm; }
  * { margin: 0; padding: 0; }
  html, body { background: #f1f5f9; font-family: 'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, Arial, sans-serif;
               -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { padding: 6mm 0; }
  .idc-note { font-size: 12px; color: #475569; background: #fff; border: 1px dashed #cbd5e1; border-radius: 8px;
              padding: 8px 14px; margin: 0 auto 6mm; text-align: center; max-width: 150mm; }
  .idc-page { display: grid; grid-template-columns: 72mm 72mm; grid-auto-rows: 102mm; gap: 6mm; justify-content: center; align-content: start; }
  .idc-page + .idc-page { break-before: page; page-break-before: always; margin-top: 6mm; }
  ${ID_CARD_CSS}
  @media print {
    html, body { background: #fff; }
    body { padding: 0; }
    .idc-note { display: none; }
    .idc-page + .idc-page { margin-top: 0; }
  }
</style>
</head>
<body>
<div class="idc-note">${esc(note)}</div>
${pages.join('\n')}
<script>
  (function () {
    var printed = false;
    function go() { if (printed) return; printed = true; setTimeout(function () { window.focus(); window.print(); }, 150); }
    function imagesReady() {
      var imgs = Array.prototype.slice.call(document.images);
      return Promise.all(imgs.map(function (im) {
        return im.complete ? null : new Promise(function (r) { im.onload = im.onerror = r; });
      }));
    }
    var fonts = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
    Promise.all([fonts, imagesReady()]).then(go, go);
    setTimeout(go, 4000);
  })();
</script>
</body>
</html>`;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return win;
}
