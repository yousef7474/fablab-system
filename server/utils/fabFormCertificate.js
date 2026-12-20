const fs = require('fs');
const path = require('path');
const { answerText } = require('./fabForms');

// Certificates (admin «الشهادات», and a FabLab form's «الشهادات»): A4,
// one page per person, with the person's name and the event's details,
// laid over a certificate design («تصميم»):
//
//   - the built-in FabLab Al-Ahsa design from Canva (BUILTIN below): its
//     artwork (side decoration, logo, faded emblem, separator, signature)
//     is client/public/certificates/fablab-certificate-bg.jpg and the text
//     sits at the design's own positions and sizes (the Canva page is
//     1491 × 1055 px);
//   - designs the admin adds (CertificateTemplate): a background image and
//     where each text goes on it, in the image's own pixels.
//
// Every position is computed at the printed page's size (not drawn large
// and scaled down): Chrome splits pages by the unscaled layout, so a
// scaled-down page lost whatever sat below the page height on every page
// but the last (the signatures, with «طباعة الكل»).
//
// The built-in design's typeface is Avenir Next Arabic (a licensed Monotype
// font). It is used when the licensed files are in server/assets/fonts
// (AvenirNextArabic-Medium / -Bold, .woff2 / .woff / .ttf / .otf) or
// installed on the printing computer; otherwise Readex Pro, the closest
// free match, takes its place. An added design picks a font from FONTS or
// carries its own font files.

const PX_PER_MM = 96 / 25.4;
const PAGE_MM = { landscape: [297, 210], portrait: [210, 297] };

// The pieces of text on a certificate, in the order the editor lists them.
const FIELDS = {
  title: { label: 'عنوان الشهادة', fit: 'line' },
  intro: { label: 'سطر التمهيد', fit: 'line' },
  name: { label: 'اسم المستفيد', fit: 'line' },
  body: { label: 'نص الشهادة', fit: 'box' },
  signer1: { label: 'الموقّع الأول (يمين)', fit: 'lines' },
  signer2: { label: 'الموقّع الثاني (يسار)', fit: 'lines' },
  stamp: { label: 'الختم', fit: 'line' }
};
// Free fonts offered for added designs (Google Fonts), with the weights asked for.
const FONTS = {
  'Readex Pro': '500;700',
  Tajawal: '500;700',
  Cairo: '500;700',
  Almarai: '400;700',
  'IBM Plex Sans Arabic': '500;700',
  'Noto Kufi Arabic': '500;700',
  'Noto Naskh Arabic': '500;700',
  Amiri: '400;700',
  'El Messiri': '500;700',
  Changa: '500;700'
};

// The FabLab Al-Ahsa certificate from Canva (px on the 1491 × 1055 page).
const BUILTIN = {
  templateId: 'fablab',
  name: 'شهادة فاب لاب الأحساء (التصميم الأساسي)',
  builtIn: true,
  orientation: 'landscape',
  width: 1491,
  height: 1055,
  font: 'FabCert',
  layout: {
    title: { x: 438.8, y: 166.5, w: 749.4, h: 82, size: 80, lh: 1, weight: 700, color: '#092859' },
    intro: { x: 458.8, y: 309, w: 709.4, h: 58.3, size: 38.86, lh: 1.5, weight: 500, color: '#373941' },
    name: { x: 330, y: 398.5, w: 966, h: 64, size: 53.33, lh: 1.2, weight: 700, color: '#fa136e' },
    body: { x: 158.5, y: 492, w: 1298.4, h: 306, size: 38.86, lh: 1.5, weight: 500, color: '#373941' },
    signer1: { x: 1008.6, y: 840.2, w: 448.2, h: 94.1, size: 31.38, lh: 1.5, weight: 500, color: '#373941' },
    signer2: { x: 228, y: 842.2, w: 385.7, h: 94.1, size: 31.38, lh: 1.5, weight: 500, color: '#373941' },
    stamp: { x: 610.7, y: 843.2, w: 421.3, h: 33.1, size: 22.04, lh: 1.5, weight: 500, color: '#373941' }
  }
};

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
  completion: {
    label: 'شهادة إتمام',
    title: 'شهادة إتمام',
    body: '[أتمّ/أتمّت] بنجاح {اسم النموذج} الذي أقامه فاب لاب الأحساء يوم {يوم الفعالية} الموافق {تاريخ الفعالية}.\n\nوتقديرًا [لجهده/لجهدها] [وحرصه/وحرصها]، يسر فاب لاب الأحساء [منحه/منحها] هذه الشهادة، مع خالص التمنيات بدوام التوفيق.'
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
// A certificate batch (any workshop, meeting or event) names the event,
// not a form.
const EVENT_TOKENS = ['اسم الفعالية', 'تاريخ الفعالية', 'يوم الفعالية', 'الاسم'];
const asEvent = (text) => String(text || '').replace(/\{اسم النموذج\}/g, '{اسم الفعالية}');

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

/**
 * Certificate settings, cleaned; defaults when there are none.
 * form: the FabLab form (its questions), or null for a certificate batch —
 * then opts.event { title } and the event wording.
 */
function normalizeCertificate(input, form, opts = {}) {
  const c = input && typeof input === 'object' ? input : {};
  const fields = Array.isArray(form?.fields) ? form.fields : [];
  const ids = new Set(fields.map(f => f.id));
  const kind = (KINDS[c.kind] || c.kind === 'custom') ? c.kind : guessKind(opts.event ? opts.event.title : form?.title);
  const base = KINDS[kind] || KINDS.attendance;
  const baseBody = opts.event ? asEvent(base.body) : base.body;
  const field = (id) => (ids.has(id) ? id : '');
  const signers = Array.isArray(c.signers) ? c.signers : DEFAULT_SIGNERS;
  const g = guessGenderField(fields);
  return {
    kind,
    title: str(c.title, 60) || base.title,
    intro: c.intro == null ? INTRO : str(c.intro, 120),
    body: str(c.body, 1500) || baseBody,
    templateId: str(c.templateId, 64) || BUILTIN.templateId,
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
    'اسم الفعالية': form.title || '',
    'تاريخ الفعالية': fmtDay(day),
    'يوم الفعالية': weekday(day),
    'أيام الحضور': daysText((person.attended || []).length),
    'الاسم': plain
  };
  const byLabel = new Map(fields.filter(f => f.label).map(f => [String(f.label).trim(), f]));
  const body = fillBody(cert.body, gender, values, (k) => {
    const f = byLabel.get(k);
    return f ? answerText(f, person.answers?.[f.id]) : null;
  });
  return { name, gender, body };
}

// [masculine/feminine] by gender, then {token} from values (or more()).
function fillBody(text, gender, values, more = () => null) {
  return String(text || '')
    .replace(/\[([^[\]/]*)\/([^[\]]*)\]/g, (m, a, b) => (gender === 'f' ? b : a))
    .replace(/\{([^{}]{1,120})\}/g, (m, key) => {
      const k = key.trim();
      if (Object.prototype.hasOwnProperty.call(values, k)) return values[k];
      const v = more(k);
      return v == null ? m : v;
    });
}

/**
 * One person of a certificate batch: { name, gender, body }.
 * event: { title, day }; person: { name, gender } as typed or imported.
 */
function eventPersonLines(cert, event, person) {
  const gender = ['m', 'f'].includes(person.gender) ? person.gender : cert.defaultGender;
  const plain = str(person.name, 120);
  const title = cert.honorific === 'gender' ? (gender === 'f' ? cert.honorificF : cert.honorificM) : '';
  const name = title && plain && !plain.startsWith(title) ? `${title} ${plain}` : plain;
  const day = cert.date || event.day || '';
  const values = {
    'اسم الفعالية': event.title || '',
    'اسم النموذج': event.title || '',
    'النموذج': event.title || '',
    'تاريخ الفعالية': fmtDay(day),
    'يوم الفعالية': weekday(day),
    'أيام الحضور': '',
    'الاسم': plain
  };
  return { name, gender, body: fillBody(cert.body, gender, values) };
}

// ── assets ──
let bgCache;
const builtinArt = () => {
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

const fabCertFaces = () => {
  const lic = licensedFonts();
  const face = (weight, names) => `@font-face{font-family:'FabCert';font-weight:${weight};font-style:normal;font-display:block;src:${[...names.map(n => `local('${n}')`), lic[weight]].filter(Boolean).join(',')}}`;
  return face(500, ['Avenir Next Arabic Medium', 'AvenirNextArabic-Medium', 'Avenir Next Arabic'])
    + face(700, ['Avenir Next Arabic Bold', 'AvenirNextArabic-Bold']);
};

const fontUrl = (f) => (f && f.data && FONT_MIME[f.ext] ? `url(data:${FONT_MIME[f.ext]};base64,${f.data}) format('${FONT_FMT[f.ext]}')` : '');

// The font stack of a design and what loads it.
// tpl.font: 'FabCert' | a FONTS name | 'custom' (tpl.fonts { regular, bold }: { ext, data(base64) }).
function fontSetup(tpl) {
  const font = tpl.font || 'FabCert';
  if (font === 'custom' && tpl.fonts && (tpl.fonts.regular || tpl.fonts.bold)) {
    const reg = fontUrl(tpl.fonts.regular) || fontUrl(tpl.fonts.bold);
    const bold = fontUrl(tpl.fonts.bold) || reg;
    return {
      css: `@font-face{font-family:'CertFont';font-weight:500;font-style:normal;font-display:block;src:${reg}}@font-face{font-family:'CertFont';font-weight:700;font-style:normal;font-display:block;src:${bold}}`,
      link: FONTS['Readex Pro'] ? 'Readex+Pro:wght@500;700' : '',
      stack: "'CertFont', 'Readex Pro', 'Segoe UI', Tahoma, sans-serif"
    };
  }
  if (FONTS[font]) {
    return {
      css: '',
      link: `${font.replace(/ /g, '+')}:wght@${FONTS[font]}`,
      stack: `'${font}', 'Segoe UI', Tahoma, sans-serif`
    };
  }
  return { css: fabCertFaces(), link: 'Readex+Pro:wght@500;700', stack: "'FabCert', 'Readex Pro', 'Segoe UI', Tahoma, sans-serif" };
}

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const COLOR_RE = /^#[0-9a-f]{3,8}$/i;

// A design's layout entry, cleaned (positions in the design's pixels).
function cleanBox(b, d) {
  const o = b && typeof b === 'object' ? b : {};
  const base = d || { x: 0, y: 0, w: 100, h: 40, size: 24, lh: 1.5, weight: 500, color: '#373941' };
  return {
    x: num(o.x, base.x), y: num(o.y, base.y), w: Math.max(4, num(o.w, base.w)), h: Math.max(4, num(o.h, base.h)),
    size: Math.min(400, Math.max(4, num(o.size, base.size))),
    lh: Math.min(3, Math.max(0.8, num(o.lh, base.lh || 1.5))),
    weight: num(o.weight, base.weight) >= 600 ? 700 : 500,
    color: COLOR_RE.test(String(o.color || '')) ? o.color : base.color,
    align: ['right', 'left', 'center'].includes(o.align) ? o.align : (base.align || 'center'),
    hidden: !!o.hidden
  };
}

// A default layout for a new design of w × h: a centred column, with the
// built-in design's type sizes (relative to the page's short side) and
// the two signatories at the bottom corners.
function defaultLayout(w, h, orientation) {
  const land = orientation !== 'portrait';
  const m = Math.min(w, h) / BUILTIN.height; // the built-in sizes are on its 1055 px short side
  const L = BUILTIN.layout;
  const size = (k) => L[k].size * m;
  const box = (k, bw, y, bh, extra = {}) => cleanBox({ ...L[k], x: (w - bw) / 2, y, w: bw, h: bh, size: size(k), align: 'center', ...extra });
  const out = {};
  let y = h * (land ? 0.15 : 0.13);
  out.title = box('title', w * 0.62, y, size('title') * 1.05); y += out.title.h + h * (land ? 0.06 : 0.05);
  out.intro = box('intro', w * 0.6, y, size('intro') * 1.5); y += out.intro.h + h * 0.02;
  out.name = box('name', w * 0.72, y, size('name') * 1.2); y += out.name.h + h * 0.025;
  const sigH = size('signer1') * 1.5 * 2 + 6 * m;
  const sigY = h * (land ? 0.8 : 0.83);
  out.body = box('body', w * 0.8, y, Math.max(size('body') * 3, sigY - y - h * 0.04));
  const sw = w * (land ? 0.34 : 0.4);
  out.signer1 = cleanBox({ ...L.signer1, x: w - w * 0.06 - sw, y: sigY, w: sw, h: sigH, size: size('signer1'), align: 'center' });
  out.signer2 = cleanBox({ ...L.signer2, x: w * 0.06, y: sigY, w: sw, h: sigH, size: size('signer2'), align: 'center' });
  out.stamp = box('stamp', w * 0.18, sigY, size('stamp') * 1.5);
  return out;
}

/**
 * The printable document: one A4 page per person.
 * people: [{ name, body }] (from personLines / eventPersonLines).
 * tpl: the design (BUILTIN or an added one: { orientation, width, height,
 *   art (data URL | null), font, fonts, layout }).
 * embed — the live preview inside the admin page: no margins, fits its frame.
 */
function renderCertificates({ cert, people, tpl = BUILTIN, autoPrint = false, embed = false, docTitle = 'الشهادات' }) {
  const t = tpl || BUILTIN;
  const orientation = t.orientation === 'portrait' ? 'portrait' : 'landscape';
  const [mmW, mmH] = PAGE_MM[orientation];
  const pageW = mmW * PX_PER_MM;
  const k = pageW / (num(t.width) || BUILTIN.width);
  const art = t.builtIn ? builtinArt() : (t.art || null);
  const layout = {};
  for (const key of Object.keys(FIELDS)) {
    const fallback = t.builtIn ? BUILTIN.layout[key] : defaultLayout(t.width, t.height, orientation)[key];
    layout[key] = cleanBox((t.layout || {})[key], fallback);
  }
  const font = fontSetup(t);
  const p = (v) => `${(v * k).toFixed(3)}px`;
  const fieldCss = Object.entries(layout).map(([key, b]) => {
    const kind = FIELDS[key].fit;
    const common = `left:${p(b.x)};top:${p(b.y)};width:${p(b.w)};font-size:${p(b.size)};font-weight:${b.weight};color:${b.color};text-align:${b.align};`;
    if (kind === 'line') return `.f-${key}{${common}height:${p(b.h)};line-height:${p(b.h)};white-space:nowrap}`;
    if (kind === 'box') return `.f-${key}{${common}height:${p(b.h)};display:flex;flex-direction:column;justify-content:center;overflow:hidden}.f-${key} > div{line-height:${b.lh}}`;
    return `.f-${key}{${common}line-height:${b.lh}}.f-${key} > div{white-space:nowrap;overflow:hidden}`;
  }).join('\n');
  const show = (key) => !layout[key].hidden;
  // Each signatory line stays on one line, as in the design.
  const sigBlock = (s) => [s.title, s.name].filter(Boolean).map(x => `<div class="fit-line">${esc(x)}</div>`).join('');
  const pages = people.map(pp => `
<section class="cert">
  ${art ? '<img class="bg" alt="">' : ''}
  ${show('title') ? `<div class="f f-title fit-line">${esc(cert.title)}</div>` : ''}
  ${show('intro') && cert.intro ? `<div class="f f-intro fit-line">${esc(cert.intro)}</div>` : ''}
  ${show('name') ? `<div class="f f-name fit-line">${esc(pp.name) || '&nbsp;'}</div>` : ''}
  ${show('body') ? `<div class="f f-body fit-box"><div>${esc(pp.body).replace(/\n/g, '<br>')}</div></div>` : ''}
  ${show('signer1') ? `<div class="f f-signer1">${sigBlock(cert.signers[0])}</div>` : ''}
  ${show('stamp') && cert.stamp ? `<div class="f f-stamp fit-line">${esc(cert.stamp)}</div>` : ''}
  ${show('signer2') ? `<div class="f f-signer2">${sigBlock(cert.signers[1])}</div>` : ''}
</section>`).join('');
  // The artwork is sent once and given to every page by the script below:
  // the pages share one decoded image, and the document stays small.
  const minScale = 0.4;
  return `<!DOCTYPE html>
<html dir="rtl" lang="ar"${embed ? ' class="embed"' : ''}><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(docTitle)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
${font.link ? `<link href="https://fonts.googleapis.com/css2?family=${font.link}&display=block" rel="stylesheet">` : ''}
<style>
${font.css}
@page { size: A4 ${orientation}; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: ${font.stack}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.cert { position: relative; width: ${mmW}mm; height: ${mmH}mm; overflow: hidden; background: #fff; break-inside: avoid; page-break-inside: avoid; break-after: page; page-break-after: always; }
.cert:last-child { break-after: auto; page-break-after: auto; }
.bg { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.f { position: absolute; }
${fieldCss}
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
  var ART = ${JSON.stringify(art || '')};
  if (ART) Array.prototype.forEach.call(document.querySelectorAll('img.bg'), function (im) { im.src = ART; });
  var embed = document.documentElement.classList.contains('embed');
  var fitScreen = function () { document.documentElement.style.setProperty('--z', embed ? window.innerWidth / ${pageW.toFixed(2)} : Math.min(1, (window.innerWidth - 24) / ${pageW.toFixed(2)})); };
  fitScreen(); window.addEventListener('resize', fitScreen);
  // Long names / titles / texts shrink to fit their place in the design.
  var shrink = function (el, fits) { var s0 = parseFloat(getComputedStyle(el).fontSize); var s = s0; var min = s0 * ${minScale}; var n = 0; while (!fits() && s > min && n++ < 200) { s -= 0.5; el.style.fontSize = s + 'px'; } };
  var fit = function () {
    document.querySelectorAll('.fit-line').forEach(function (el) { shrink(el, function () { return el.scrollWidth <= el.clientWidth + 1; }); });
    document.querySelectorAll('.fit-box').forEach(function (box) { var t = box.firstElementChild; shrink(t, function () { return t.offsetHeight <= box.clientHeight + 1; }); });
  };
  var imgs = Array.prototype.map.call(document.images, function (im) { return im.complete && im.naturalWidth ? Promise.resolve() : new Promise(function (r) { im.onload = im.onerror = r; }); });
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

module.exports = {
  KINDS, TOKENS, EVENT_TOKENS, DEFAULT_SIGNERS, FIELDS, FONTS, BUILTIN, PAGE_MM,
  normalizeCertificate, personLines, eventPersonLines, renderCertificates, cleanBox, defaultLayout,
  genderOf, fmtDay, hasLicensedFont, asEvent
};
