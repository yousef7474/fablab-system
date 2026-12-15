const fs = require('fs');
const path = require('path');
const { answerText } = require('./fabForms');

// Certificates for a FabLab form's people (admin «نماذج فاب لاب» →
// «الشهادات»): the FabLab Al-Ahsa certificate designed in Canva, A4
// landscape, one page per person, with the person's name and the form's
// details. The design's artwork (side decoration, logo, faded emblem,
// separator, signature) is client/public/certificates/fablab-certificate-bg.jpg;
// the text is laid over it at the design's own positions and sizes (the
// Canva page is 1491 × 1055 px).
//
// The design's typeface is Avenir Next Arabic (a licensed Monotype font).
// It is used when the licensed files are in server/assets/fonts
// (AvenirNextArabic-Medium / -Bold, .woff2 / .woff / .ttf / .otf) or
// installed on the printing computer; otherwise Readex Pro, the closest
// free match, takes its place.

const W = 1491;
const H = 1055;
const A4_W_PX = (297 * 96) / 25.4; // 297mm in CSS px
const SCALE = A4_W_PX / W;

const INTRO = 'يشهد فاب لاب الأحساء بأن';
// Body text: {…} is replaced from the form (see TOKENS / a question's
// label), [masculine/feminine] by the person's gender.
const KINDS = {
  visit: {
    label: 'شهادة زيارة',
    title: 'شهادة زيارة',
    body: 'قد [قام/قامت] بزيارة فاب لاب الأحساء ضمن {اسم النموذج}، وذلك يوم {يوم الفعالية} الموافق {تاريخ الفعالية}، حيث [اطّلع/اطّلعت] خلال الزيارة على مرافق الفاب لاب وإمكاناته التقنية، وأبرز برامجه ومبادراته ومجالات عمله.\n\nوتقديرًا [لزيارته/لزيارتها]، يسر فاب لاب الأحساء [منحه/منحها] هذه الشهادة، مع خالص الشكر والتقدير.'
  },
  thanks: {
    label: 'شهادة شكر وتقدير',
    title: 'شهادة شكر وتقدير',
    body: 'تقديرًا [لمشاركته/لمشاركتها] القيّمة في {اسم النموذج}، وما [أثرى/أثرت] به اللقاء من خبرات وتجارب ورؤى ملهمة، أسهمت في تحقيق أهدافه وإثراء الحوار مع الحضور.'
  },
  attendance: {
    label: 'شهادة حضور',
    title: 'شهادة حضور',
    body: '[حضر/حضرت] {اسم النموذج} الذي أقامه فاب لاب الأحساء يوم {يوم الفعالية} الموافق {تاريخ الفعالية}.\n\nوتقديرًا [لحرصه/لحرصها] على التعلّم والمشاركة، يسر فاب لاب الأحساء [منحه/منحها] هذه الشهادة، مع خالص التمنيات بدوام التوفيق.'
  },
  participation: {
    label: 'شهادة مشاركة',
    title: 'شهادة مشاركة',
    body: 'تقديرًا [لمشاركته/لمشاركتها] الفاعلة في {اسم النموذج} الذي أقامه فاب لاب الأحساء يوم {يوم الفعالية} الموافق {تاريخ الفعالية}، وما [قدّمه/قدّمته] من جهد وإسهام مميز.\n\nيسر فاب لاب الأحساء [منحه/منحها] هذه الشهادة، مع خالص الشكر والتقدير.'
  }
};
const DEFAULT_SIGNERS = [
  // On the right, above the signature in the artwork.
  { title: 'نائب المسؤول التنفيذي للفاب لاب', name: 'نوف عبدالله البوعبيد' },
  { title: 'المسؤول التنفيذي للفاب لاب', name: 'زكي بن إبراهيم اللويم' }
];
const TOKENS = ['اسم النموذج', 'تاريخ الفعالية', 'يوم الفعالية', 'أيام الحضور', 'الاسم'];

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v, max) => String(v == null ? '' : v).replace(/\r/g, '').trim().slice(0, max);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const guessKind = (title) => {
  const t = String(title || '');
  if (/زيار/.test(t)) return 'visit';
  if (/شكر|تكريم|ضيف/.test(t)) return 'thanks';
  if (/مشارك|مسابق|هاكاثون/.test(t)) return 'participation';
  return 'attendance';
};

// A question that holds the gender: one labelled so, or whose options
// are male / female.
const guessGenderField = (fields) => (fields || []).find(f => /الجنس|النوع|gender/i.test(f.label || ''))
  || (fields || []).find(f => ['radio', 'dropdown'].includes(f.type) && (f.options || []).some(o => /أنث|انث|female/i.test(o)));

/** A form's certificate settings, cleaned; defaults for a form without any. */
function normalizeCertificate(input, form) {
  const c = input && typeof input === 'object' ? input : {};
  const fields = Array.isArray(form?.fields) ? form.fields : [];
  const ids = new Set(fields.map(f => f.id));
  const kind = (KINDS[c.kind] || c.kind === 'custom') ? c.kind : guessKind(form?.title);
  const base = KINDS[kind] || KINDS.attendance;
  const field = (id) => (ids.has(id) ? id : '');
  const signers = Array.isArray(c.signers) ? c.signers : DEFAULT_SIGNERS;
  const g = guessGenderField(fields);
  return {
    kind,
    title: str(c.title, 60) || base.title,
    intro: c.intro == null ? INTRO : str(c.intro, 120),
    body: str(c.body, 1500) || base.body,
    nameFieldId: field(c.nameFieldId),
    honorific: ['none', 'gender', 'field'].includes(c.honorific) ? c.honorific : 'gender',
    honorificM: c.honorificM == null ? 'الأستاذ' : str(c.honorificM, 30),
    honorificF: c.honorificF == null ? 'الأستاذة' : str(c.honorificF, 30),
    honorificFieldId: field(c.honorificFieldId),
    genderFieldId: c.genderFieldId == null ? (g ? g.id : '') : field(c.genderFieldId),
    defaultGender: c.defaultGender === 'f' ? 'f' : 'm',
    date: DAY_RE.test(String(c.date || '')) ? c.date : '',
    signers: [0, 1].map(i => ({
      title: str(signers[i]?.title, 80) || (Array.isArray(c.signers) ? '' : DEFAULT_SIGNERS[i].title),
      name: str(signers[i]?.name, 80) || (Array.isArray(c.signers) ? '' : DEFAULT_SIGNERS[i].name)
    })),
    stamp: c.stamp == null ? 'الختم' : str(c.stamp, 30),
    saved: !!(input && typeof input === 'object')
  };
}

// 'f' / 'm' from an answer such as «أنثى» / «ذكر» (female before male:
// "female" contains "male").
const genderOf = (text) => {
  const t = String(text || '');
  if (/أنث|انث|female|بنات|طالبة|سيدة|امرأة|نساء/i.test(t)) return 'f';
  if (/ذكر|male|بنين|طالب|رجل|رجال/i.test(t)) return 'm';
  return '';
};

const AR_DATE = new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const AR_WEEKDAY = new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long', timeZone: 'UTC' });
const asDate = (day) => new Date(`${day}T00:00:00Z`);
const fmtDay = (day) => (DAY_RE.test(day || '') ? `${AR_DATE.format(asDate(day)).replace(/\s*م$/, '')}م` : '');
const weekday = (day) => (DAY_RE.test(day || '') ? AR_WEEKDAY.format(asDate(day)) : '');
const daysText = (n) => (!n ? '' : n === 1 ? 'يومًا واحدًا' : n === 2 ? 'يومين' : n <= 10 ? `${n} أيام` : `${n} يومًا`);

/**
 * One person's printed lines: { name, gender, body }.
 * person: { answers, fieldsSnapshot, respondentName, attended: [days] }
 * override: { name, gender } typed by the admin at print time.
 */
function personLines(cert, form, person, override = {}, eventDay = '') {
  const fields = [...(form.fields || [])];
  (person.fieldsSnapshot || []).forEach(f => { if (!fields.some(x => x.id === f.id)) fields.push(f); });
  const byId = new Map(fields.map(f => [f.id, f]));
  const ans = (id) => (id && byId.has(id) ? answerText(byId.get(id), person.answers?.[id]).trim() : '');

  const gender = ['m', 'f'].includes(override.gender) ? override.gender
    : genderOf(ans(cert.genderFieldId)) || cert.defaultGender;
  const plain = ans(cert.nameFieldId) || String(person.respondentName || '').trim();
  let title = '';
  if (cert.honorific === 'gender') title = gender === 'f' ? cert.honorificF : cert.honorificM;
  else if (cert.honorific === 'field') title = ans(cert.honorificFieldId);
  const withTitle = title && plain && !plain.startsWith(title) ? `${title} ${plain}` : plain;
  const name = str(override.name, 120) || withTitle;

  const day = cert.date || eventDay;
  const values = {
    'اسم النموذج': form.title || '',
    'النموذج': form.title || '',
    'تاريخ الفعالية': fmtDay(day),
    'يوم الفعالية': weekday(day),
    'أيام الحضور': daysText((person.attended || []).length),
    'الاسم': plain
  };
  const byLabel = new Map(fields.filter(f => f.label).map(f => [String(f.label).trim(), f]));
  const body = String(cert.body || '')
    .replace(/\[([^[\]/]*)\/([^[\]]*)\]/g, (m, a, b) => (gender === 'f' ? b : a))
    .replace(/\{([^{}]{1,120})\}/g, (m, key) => {
      const k = key.trim();
      if (Object.prototype.hasOwnProperty.call(values, k)) return values[k];
      const f = byLabel.get(k);
      return f ? answerText(f, person.answers?.[f.id]) : m;
    });
  return { name, gender, body };
}

// ── assets ──
let bgCache;
const background = () => {
  if (bgCache !== undefined) return bgCache;
  try {
    const file = path.join(__dirname, '..', '..', 'client', 'public', 'certificates', 'fablab-certificate-bg.jpg');
    bgCache = `data:image/jpeg;base64,${fs.readFileSync(file).toString('base64')}`;
  } catch { bgCache = null; }
  return bgCache;
};
let fontCache;
const FONT_DIR = path.join(__dirname, '..', 'assets', 'fonts');
const FONT_MIME = { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' };
const FONT_FMT = { woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype' };
// The licensed Avenir Next Arabic files, when the FabLab adds them.
const licensedFonts = () => {
  if (fontCache !== undefined) return fontCache;
  fontCache = {};
  try {
    const files = fs.readdirSync(FONT_DIR);
    for (const [weight, re] of [[500, /avenir.?next.?arabic.*(medium|regular)/i], [700, /avenir.?next.?arabic.*(demi|bold)/i]]) {
      const pick = ['woff2', 'woff', 'ttf', 'otf'].map(ext => files.find(f => re.test(f) && f.toLowerCase().endsWith(`.${ext}`))).find(Boolean);
      if (pick) {
        const ext = pick.split('.').pop().toLowerCase();
        fontCache[weight] = `url(data:${FONT_MIME[ext]};base64,${fs.readFileSync(path.join(FONT_DIR, pick)).toString('base64')}) format('${FONT_FMT[ext]}')`;
      }
    }
  } catch { /* no fonts folder */ }
  return fontCache;
};
const hasLicensedFont = () => Object.keys(licensedFonts()).length > 0;

const fontFaces = () => {
  const lic = licensedFonts();
  const face = (weight, names) => `@font-face{font-family:'FabCert';font-weight:${weight};font-style:normal;font-display:block;src:${[...names.map(n => `local('${n}')`), lic[weight]].filter(Boolean).join(',')}}`;
  return face(500, ['Avenir Next Arabic Medium', 'AvenirNextArabic-Medium', 'Avenir Next Arabic'])
    + face(700, ['Avenir Next Arabic Bold', 'AvenirNextArabic-Bold']);
};

/**
 * The printable document: one A4-landscape page per person.
 * people: [{ name, body }] (from personLines).
 */
// embed — the live preview inside the admin page: no margins, fits its frame.
function renderCertificates({ cert, people, autoPrint = false, embed = false, docTitle = 'الشهادات' }) {
  const bg = background();
  // Each signatory line stays on one line, as in the design.
  const sigBlock = (s) => [s.title, s.name].filter(Boolean).map(x => `<div class="fit-line">${esc(x)}</div>`).join('');
  const pages = people.map(p => `
<section class="cert">
  <div class="cv">
    ${bg ? `<img class="bg" src="${bg}" alt="">` : ''}
    <div class="t fit-line">${esc(cert.title)}</div>
    ${cert.intro ? `<div class="i">${esc(cert.intro)}</div>` : ''}
    <div class="n fit-line">${esc(p.name) || '&nbsp;'}</div>
    <div class="b fit-box"><div class="bt">${esc(p.body).replace(/\n/g, '<br>')}</div></div>
    <div class="s s1">${sigBlock(cert.signers[0])}</div>
    ${cert.stamp ? `<div class="stamp">${esc(cert.stamp)}</div>` : ''}
    <div class="s s2">${sigBlock(cert.signers[1])}</div>
  </div>
</section>`).join('');
  // When the art reuses one data URL per page the document stays one image
  // in memory: browsers share decoded data URLs.
  return `<!DOCTYPE html>
<html dir="rtl" lang="ar"${embed ? ' class="embed"' : ''}><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(docTitle)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Readex+Pro:wght@500;700&display=block" rel="stylesheet">
<style>
${fontFaces()}
@page { size: A4 landscape; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: 'FabCert', 'Readex Pro', 'Segoe UI', Tahoma, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.cert { position: relative; width: 297mm; height: 210mm; overflow: hidden; background: #fff; break-after: page; page-break-after: always; }
.cert:last-child { break-after: auto; page-break-after: auto; }
.cv { position: absolute; top: 0; right: 0; width: ${W}px; height: ${H}px; transform: scale(${SCALE.toFixed(6)}); transform-origin: top right; }
.bg { position: absolute; inset: 0; width: ${W}px; height: ${H}px; display: block; }
.cv > div { position: absolute; text-align: center; color: #373941; font-weight: 500; }
/* Positions and sizes from the Canva design (px on the 1491 × 1055 page). */
.t { top: 166.5px; left: 438.8px; width: 749.4px; height: 82px; font-size: 80px; line-height: 1; font-weight: 700 !important; color: #092859 !important; white-space: nowrap; }
.i { top: 309px; left: 458.8px; width: 709.4px; font-size: 38.86px; line-height: 1.5; }
.n { top: 398.5px; left: 330px; width: 966px; height: 64px; font-size: 53.33px; line-height: 1.2; font-weight: 700 !important; color: #fa136e !important; white-space: nowrap; }
.b { top: 492px; left: 158.5px; width: 1298.4px; height: 306px; display: flex; flex-direction: column; justify-content: center; overflow: hidden; }
.bt { font-size: 38.86px; line-height: 1.5; }
.s { font-size: 31.38px; line-height: 1.5; }
.s > div { white-space: nowrap; overflow: hidden; }
.s1 { top: 840.2px; left: 1008.6px; width: 448.2px; }
.s2 { top: 842.2px; left: 228px; width: 385.7px; }
.stamp { top: 843.2px; left: 610.7px; width: 421.3px; font-size: 22.04px; line-height: 1.5; }
@media screen {
  html { background: #e8eaf0; }
  body { padding: 18px 0; }
  .sheet { zoom: var(--z, 1); }
  .cert { margin: 0 auto 18px; box-shadow: 0 10px 30px rgba(15, 23, 42, .18); border-radius: 4px; }
}
@media screen { .embed, .embed body { background: #fff; padding: 0; overflow: hidden; } .embed .cert { margin: 0; box-shadow: none; border-radius: 0; } }
@media print { .sheet { zoom: 1 !important; } }
</style></head><body>
<main class="sheet">${pages}</main>
<script>
(function () {
  var embed = document.documentElement.classList.contains('embed');
  var fitScreen = function () { document.documentElement.style.setProperty('--z', embed ? window.innerWidth / ${A4_W_PX.toFixed(2)} : Math.min(1, (window.innerWidth - 24) / ${A4_W_PX.toFixed(2)})); };
  fitScreen(); window.addEventListener('resize', fitScreen);
  // Long names / titles / texts shrink to fit their place in the design.
  var shrink = function (el, min, fits) { var s = parseFloat(getComputedStyle(el).fontSize); var n = 0; while (!fits() && s > min && n++ < 80) { s -= 1; el.style.fontSize = s + 'px'; } };
  var fit = function () {
    document.querySelectorAll('.fit-line').forEach(function (el) { shrink(el, 24, function () { return el.scrollWidth <= el.clientWidth + 1; }); });
    document.querySelectorAll('.fit-box').forEach(function (box) { var t = box.firstElementChild; shrink(t, 22, function () { return t.offsetHeight <= box.clientHeight + 1; }); });
  };
  var imgs = Array.prototype.map.call(document.images, function (im) { return im.complete ? Promise.resolve() : new Promise(function (r) { im.onload = im.onerror = r; }); });
  var fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  Promise.all([fonts].concat(imgs)).then(function () {
    fit();
    document.documentElement.setAttribute('data-ready', '1');
    ${autoPrint ? "setTimeout(function () { window.focus(); window.print(); }, 250);" : ''}
  });
})();
</script>
</body></html>`;
}

module.exports = { KINDS, TOKENS, DEFAULT_SIGNERS, normalizeCertificate, personLines, renderCertificates, genderOf, fmtDay, hasLicensedFont };
