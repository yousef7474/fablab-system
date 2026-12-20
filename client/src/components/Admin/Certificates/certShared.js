import React, { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import api from '../../../config/api';

// Shared bits of admin «الشهادات» (CertificatesTab and its screens).

export const I = ({ d, children }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d ? <path d={d} /> : children}</svg>
);
export const PRINTER = <I><path d="M6 9V2h12v7" /><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><rect x="6" y="14" width="12" height="8" rx="1" /></I>;
export const EYE = <I><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></I>;
export const PLUS = <I d="M12 5v14M5 12h14" />;
export const TRASH = <I><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /></I>;
export const BACK = <I d="m9 18 6-6-6-6" />;
export const UPLOAD = <I><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m17 8-5-5-5 5" /><path d="M12 3v12" /></I>;
export const COPY = <I><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></I>;
export const PEN = <I><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></I>;

export const errMsg = (err, fallback) => {
  const d = err?.response?.data;
  if (typeof d === 'string') { try { const j = JSON.parse(d); return j.messageAr || j.message || fallback; } catch { return fallback; } }
  if (d instanceof Blob) return fallback;
  return d?.messageAr || d?.message || fallback;
};

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
export const fold = (s) => String(s || '').toLowerCase()
  .replace(/[٠-٩]/g, ch => String(AR_DIGITS.indexOf(ch)))
  .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/[ً-ْ]/g, '').replace(/\s+/g, ' ').trim();
export const dayLabel = (day) => (day ? new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`)) : '');
export const shortDay = (day) => (day ? new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${String(day).slice(0, 10)}T00:00:00Z`)) : '');
export const when = (iso) => (iso ? new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Riyadh' }).format(new Date(iso)) : '');
// 'f' / 'm' from «أنثى» / «ذكر» / female / male / ف / م (female first: "female" contains "male").
export const genderOf = (text) => {
  const t = String(text || '').trim().toLowerCase();
  if (!t) return '';
  if (/أنث|انث|female|^f$|^ف$|طالبة|سيدة|^بنت/.test(t)) return 'f';
  if (/ذكر|male|^m$|^م$|^ولد|طالب$/.test(t)) return 'm';
  return '';
};
export const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// Opens the tab inside the click (popup blockers), then fills it.
export const openRender = async (body) => {
  const w = window.open('', '_blank');
  if (w) w.document.write('<p dir="rtl" style="font-family:sans-serif;padding:24px">جارٍ تجهيز الشهادات للطباعة…</p>');
  try {
    const { data } = await api.post('/certificates/render', { ...body, autoPrint: true }, { responseType: 'text' });
    if (!w) return;
    w.document.open(); w.document.write(data); w.document.close();
  } catch (err) {
    if (w) w.close();
    throw err;
  }
};

// Uploads a design's image / font file (raw bytes).
export const uploadArt = (url, file, method = 'post') => api.request({
  url, method, data: file,
  headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name), 'X-File-Type': file.type || 'application/octet-stream' },
  maxBodyLength: Infinity, maxContentLength: Infinity
});
export const ART_TYPES = 'image/png,image/jpeg,image/webp';
export const checkArtFile = (file) => {
  if (!file) return false;
  if (/pdf/i.test(file.type) || /\.pdf$/i.test(file.name)) { toast.error('ملف PDF غير مدعوم — صدّر التصميم من كانفا بصيغة PNG'); return false; }
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { toast.error('ارفع صورة PNG أو JPG أو WebP'); return false; }
  if (file.size > 15 * 1024 * 1024) { toast.error('حجم الصورة أكبر من 15 ميجابايت'); return false; }
  return true;
};

// An admin-only image (a design's artwork) as an object URL.
const blobCache = new Map();
export const useArt = (url) => {
  const [src, setSrc] = useState(() => (url && blobCache.get(url)) || '');
  useEffect(() => {
    if (!url) { setSrc(''); return undefined; }
    if (blobCache.has(url)) { setSrc(blobCache.get(url)); return undefined; }
    let live = true;
    api.get(url, { responseType: 'blob' }).then(({ data }) => {
      const u = URL.createObjectURL(data);
      blobCache.set(url, u);
      if (live) setSrc(u);
    }).catch(() => { if (live) setSrc(''); });
    return () => { live = false; };
  }, [url]);
  return src;
};

// Loads a design's font in this page (the editor shows its text in it).
const loadedLinks = new Set();
export const googleFont = (name) => {
  if (!name || loadedLinks.has(name)) return;
  loadedLinks.add(name);
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = `https://fonts.googleapis.com/css2?family=${name.replace(/ /g, '+')}:wght@400;500;700&display=swap`;
  document.head.appendChild(l);
};
const loadedFaces = new Map();
export const customFont = async (templateId, fonts, version) => {
  const family = `CertTpl-${templateId.slice(0, 8)}-${version || 0}`;
  if (loadedFaces.has(family)) return family;
  loadedFaces.set(family, true);
  for (const [w, k] of [[500, 'regular'], [700, 'bold']]) {
    const key = fonts?.[k] ? k : (fonts?.regular ? 'regular' : 'bold');
    if (!fonts?.[key]) continue;
    try {
      const { data } = await api.get(`/certificates/templates/${templateId}/fonts/${key}`, { responseType: 'arraybuffer' });
      const face = new FontFace(family, data, { weight: String(w) });
      await face.load();
      document.fonts.add(face);
    } catch { /* falls back below */ }
  }
  return family;
};
// The CSS font stack for a design in this page.
export const fontStack = (tpl, family) => {
  if (!tpl) return 'inherit';
  if (tpl.font === 'custom' && family) return `'${family}', 'Readex Pro', sans-serif`;
  if (tpl.font === 'FabCert') return "'Avenir Next Arabic', 'Readex Pro', sans-serif";
  return `'${tpl.font}', 'Readex Pro', sans-serif`;
};

export const SAMPLE = {
  title: 'شهادة حضور',
  intro: 'يشهد فاب لاب الأحساء بأن',
  name: 'الأستاذة نورة عبدالله الأحمد',
  body: 'حضرت ورشة تصميم الدوائر الإلكترونية التي أقامها فاب لاب الأحساء يوم الثلاثاء الموافق 10 مارس 2027م.\nوتقديرًا لحرصها على التعلّم والمشاركة، يسر فاب لاب الأحساء منحها هذه الشهادة، مع خالص التمنيات بدوام التوفيق.',
  signer1: ['نائب المسؤول التنفيذي للفاب لاب', 'نوف عبدالله البوعبيد'],
  signer2: ['المسؤول التنفيذي للفاب لاب', 'زكي بن إبراهيم اللويم'],
  stamp: 'الختم'
};
