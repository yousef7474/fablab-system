// Printable document of a technical meeting proposal (مقترح لقاء تقني):
// the cover, «بطاقة اللقاء», the idea, goals, invitations, registration,
// the programme, the opening and closing script, the dialogue's axes, the
// FabLab specialists' interventions, questions and consultations, the
// supported ideas, the budget, the approvals and — as an appendix — each
// team member's role. Used for the reviewers' view, printing and the ZIP.
// computeMeeting() mirrors the client
// (client/src/components/Requests/meeting/meetingModel.js).
const fs = require('fs');
const path = require('path');

const esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const has = (v) => (Array.isArray(v) ? v.length > 0 : String(v == null ? '' : v).trim() !== '');
const num = (v) => (v === '' || v == null || !isFinite(+v) ? null : +v);
const NF2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const NF = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const money = (n) => NF2.format(Math.round(((n || 0) + Number.EPSILON) * 100) / 100);
const multiline = (v) => esc(v).replace(/\n/g, '<br>');
const dash = (v) => (has(v) ? multiline(v) : '<span class="nil">—</span>');
const lines = (v) => String(v || '').split(/\r?\n/).map(x => x.replace(/^\s*[-•*·]\s*/, '').trim()).filter(Boolean);
const bullets = (v) => { const l = lines(v); return l.length ? `<ul class="dots">${l.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="nil">—</p>'; };
const fmtDay = (d) => {
  if (!d) return '';
  const x = new Date(String(d).length <= 10 ? `${d}T12:00:00` : d);
  if (Number.isNaN(x.getTime())) return String(d);
  return new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(x);
};
const fmtDate = (d) => {
  if (!d) return '';
  const x = new Date(String(d).length <= 10 ? `${d}T12:00:00` : d);
  if (Number.isNaN(x.getTime())) return String(d);
  return new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }).format(x);
};
const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const mins = (t) => { const m = TIME_RE.exec(String(t || '').trim()); return m ? (+m[1]) * 60 + (+m[2]) : null; };
// 15:00 → 3:00 م
const fmtTime = (t) => {
  const m = mins(t);
  if (m == null) return '';
  const h = Math.floor(m / 60); const mm = String(m % 60).padStart(2, '0');
  return `${((h + 11) % 12) + 1}:${mm} ${h < 12 ? 'ص' : 'م'}`;
};
const span = (a, b) => (has(a) || has(b) ? `${fmtTime(a) || '—'} – ${fmtTime(b) || '—'}` : '');
const minutesText = (n) => {
  if (!n) return '';
  const h = Math.floor(n / 60); const m = n % 60;
  const hs = h === 1 ? 'ساعة' : h === 2 ? 'ساعتان' : h >= 3 && h <= 10 ? `${h} ساعات` : h ? `${h} ساعة` : '';
  return [hs, m ? `${m} دقيقة` : ''].filter(Boolean).join(' و');
};

const fmtMeetingNo = (n) => (n == null ? 'MT-—' : `MT-${String(n).padStart(3, '0')}`);

// Totals of a meeting proposal.
const computeMeeting = (d) => {
  const s = d || {};
  const arr = (v) => (Array.isArray(v) ? v : []);
  const budget = arr(s.budget?.rows).map(r => {
    const q = num(r?.qty); const u = num(r?.unit);
    const total = q != null && u != null ? q * u : 0;
    return { ...r, total };
  });
  const invited = arr(s.invites).reduce((a, r) => a + (num(r?.count) || 0), 0);
  const start = mins(s.header?.timeFrom); const end = mins(s.header?.timeTo);
  return {
    budget,
    total: budget.reduce((a, r) => a + r.total, 0),
    invited,
    minutes: start != null && end != null && end > start ? end - start : null
  };
};

const STATUS_AR = {
  draft: 'مسودة', pm_review: 'لدى مسؤول إدارة المشاريع', manager_review: 'لدى المدير للاعتماد', returned: 'معاد للتعديل', approved: 'معتمد'
};

const _logoCache = {};
const logo = (name) => {
  if (_logoCache[name] === undefined) {
    try { _logoCache[name] = `data:image/png;base64,${fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'public', name)).toString('base64')}`; }
    catch { _logoCache[name] = null; }
  }
  return _logoCache[name];
};

/**
 * @param {object} o
 *   doc      — MeetingRequest row
 *   version  — MeetingRequestVersion shown (null for the draft)
 *   data     — the data to render
 *   author   — { name, section }
 *   files    — { [fileId]: { name, size } }
 */
const renderMeetingDocument = ({ doc, version, data, author, files = {} }) => {
  const d = data || {};
  const arr = (v) => (Array.isArray(v) ? v : []);
  const h = d.header || {};
  const v = version || {};
  const C = computeMeeting(d);
  const row = (label, value) => `<tr><th>${label}</th><td>${value}</td></tr>`;
  const table = (heads, rows, foot = '') => `<table class="grid"><thead><tr>${heads.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${heads.length}" class="nil">—</td></tr>`}</tbody>${foot}</table>`;
  const section = (n, title, body) => `<section class="sec"><h2><span class="n">${n}</span>${title}</h2>${body}</section>`;
  const intro = (t) => (has(t) ? `<p class="lead">${multiline(t)}</p>` : '');
  const filled = (list, keys) => arr(list).filter(r => keys.some(k => has(r?.[k])));

  const when = [has(h.timeFrom) || has(h.timeTo) ? `من ${fmtTime(h.timeFrom) || '—'} حتى ${fmtTime(h.timeTo) || '—'}` : '', C.minutes ? `(${minutesText(C.minutes)}${has(h.breakNote) ? `، ${esc(h.breakNote)}` : ''})` : (has(h.breakNote) ? `(${esc(h.breakNote)})` : '')].filter(Boolean).join(' ');
  const sec1 = `<table class="kv">
    ${row('اسم اللقاء', `<b>${dash(h.name)}</b>${has(h.subtitle) ? `<br><small>${esc(h.subtitle)}</small>` : ''}`)}
    ${row('الجهة المنظِّمة', dash(h.organizer))}
    ${row('التاريخ', has(h.date) ? esc(fmtDay(h.date)) : dash(''))}
    ${row('الوقت', when || dash(''))}
    ${row('المكان', dash(h.venue))}
    ${row('كلمة الافتتاح', dash(h.opening))}
    ${row('المتحدث الرئيس', dash(h.speaker))}
    ${row('المحاور / المحاورة', dash(h.moderator))}
    ${row('المداخلات', dash(h.contributors))}
    ${row('الجمهور', dash(h.audience))}
    ${row('الطاقة الاستيعابية', `${has(h.capacity) ? `<b>${esc(NF.format(num(h.capacity) || 0))} شخصًا</b>` : dash('')}${has(h.capacityNote) ? ` — ${esc(h.capacityNote)}` : ''}`)}
    ${row('رسوم الحضور', dash(h.fee))}
    ${row('مخرجات اللقاء', dash(h.outputs))}
  </table>`;

  const inv = filled(d.invites, ['group', 'method', 'count']);
  const sec4 = table(['الفئة', 'آلية الدعوة أو التسجيل', 'العدد التقديري'], inv.map(r => `<tr><td><b>${dash(r.group)}</b></td><td>${dash(r.method)}</td><td class="c">${has(r.count) ? esc(NF.format(num(r.count) || 0)) : '—'}</td></tr>`),
    inv.length ? `<tfoot><tr><td colspan="2">الإجمالي</td><td class="c"><b>${NF.format(C.invited)}</b></td></tr></tfoot>` : '');
  const reg = filled(d.registration, ['label', 'text']);
  const sec5 = reg.length ? `<ul class="dots">${reg.map(r => `<li>${has(r.label) ? `<b>${esc(r.label)}:</b> ` : ''}${multiline(r.text)}</li>`).join('')}</ul>` : '<p class="nil">—</p>';
  const sch = filled(d.schedule?.rows, ['from', 'to', 'item', 'owner', 'details']);
  const sec6 = `${intro(d.schedule?.note)}${table(['الوقت', 'الفقرة', 'المسؤول', 'التفاصيل'], sch.map(r => `<tr><td class="t">${esc(span(r.from, r.to)) || '—'}</td><td><b>${dash(r.item)}</b></td><td>${dash(r.owner)}</td><td>${dash(r.details)}</td></tr>`))}`;
  const sc = d.script || {};
  const sec7 = [
    has(sc.welcome) ? `<h3>نص الترحيب</h3><blockquote>${multiline(sc.welcome)}</blockquote>` : '',
    has(sc.notes) ? `<h3>تنبيهات عامة تُذكر في الترحيب</h3>${bullets(sc.notes)}` : '',
    has(sc.openingSpeech) ? `<h3>محاور كلمة الافتتاح</h3>${bullets(sc.openingSpeech)}` : '',
    has(sc.closing) ? `<h3>كلمة الختام</h3><div class="box">${multiline(sc.closing)}</div>` : ''
  ].join('') || '<p class="nil">—</p>';
  const ax = d.axes || {};
  const axes = filled(ax.list, ['title', 'questions']);
  const sec8 = `${intro(ax.intro)}
    ${has(ax.opener) ? `<p><b>سؤال افتتاحي:</b> ${multiline(ax.opener)}</p>` : ''}
    ${axes.map((a, i) => `<div class="axis"><h3>المحور ${['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن'][i] || i + 1}: ${esc(a.title || '')}${has(a.from) || has(a.to) ? ` <small>(${esc(span(a.from, a.to))})</small>` : ''}</h3>${bullets(a.questions)}</div>`).join('')}
    ${has(ax.closing) ? `<p><b>رسالة ختامية:</b> ${multiline(ax.closing)}</p>` : ''}`;
  const ex = d.experts || {};
  const exRows = filled(ex.rows, ['name', 'specialty', 'topic', 'question']);
  const sec9 = `${intro(ex.intro)}${table(['المختص', 'التخصص', 'المحور', 'سؤال المحاورة'], exRows.map(r => `<tr><td><b>${dash(r.name)}</b></td><td>${dash(r.specialty)}</td><td>${dash(r.topic)}</td><td>${dash(r.question)}</td></tr>`))}`;
  const qa = d.qa || {};
  const st = filled(qa.stations, ['station', 'owner', 'field']);
  const sec10 = `<h3>(أ) الأسئلة المفتوحة</h3>${bullets(qa.open)}
    <h3>(ب) الاستشارات الفردية</h3>${intro(qa.consultIntro)}
    ${st.length ? table(['المحطة', 'المسؤول', 'مجال الاستشارة'], st.map(r => `<tr><td><b>${dash(r.station)}</b></td><td>${dash(r.owner)}</td><td>${dash(r.field)}</td></tr>`)) : ''}
    ${has(qa.rules) ? bullets(qa.rules) : ''}`;
  const sec11 = bullets(d.selection);
  const bRows = C.budget.filter(r => has(r.item) || r.total);
  const sec12 = `${intro(d.budget?.note)}${table(['البند', 'الكمية', 'سعر الوحدة (ر.س)', 'الإجمالي (ر.س)'],
    bRows.map(r => `<tr><td>${dash(r.item)}</td><td class="c">${has(r.qty) ? esc(r.qty) : '—'}</td><td class="c">${has(r.unit) ? money(num(r.unit)) : '—'}</td><td class="c"><b>${money(r.total)}</b></td></tr>`),
    `<tfoot><tr><td colspan="3">الإجمالي التقديري</td><td class="c"><b>${money(C.total)} ر.س</b></td></tr></tfoot>`)}`;

  const sig = (name, at, decision) => (decision === 'approved'
    ? `<td>${esc(name || '—')}</td><td>${esc(fmtDate(at))}</td><td class="ok">✓ معتمد إلكترونيًا</td>`
    : `<td class="nil">—</td><td class="nil">—</td><td class="nil">${decision === 'returned' ? 'أُعيد للتعديل' : 'بانتظار المراجعة'}</td>`);
  const att = arr(d.attachments).filter(a => a && a.fileId);
  const approvals = `
    ${table(['الصفة', 'الاسم', 'التاريخ', 'الاعتماد'], [
      `<tr><td><b>إعداد</b>${has(h.requesterRole) ? ` <small>(${esc(h.requesterRole)})</small>` : ''}</td><td>${esc(h.requester || author?.name || '—')}</td><td>${version?.submittedAt ? esc(fmtDate(version.submittedAt)) : '<span class="nil">لم يُرسل بعد</span>'}</td><td>${version ? `الإصدار ${version.versionNumber}` : '<span class="nil">مسودة</span>'}</td></tr>`,
      `<tr><td><b>مراجعة</b> <small>(مسؤول إدارة المشاريع)</small></td>${sig(v.pmName, v.pmAt, v.pmDecision)}</tr>`,
      `<tr><td><b>اعتماد</b> <small>(المدير التنفيذي)</small></td>${sig(v.managerName, v.managerAt, v.managerDecision)}</tr>`
    ])}
    ${att.length ? `<h3>المرفقات</h3><ul class="dots">${att.map(a => `<li>📎 ${esc(files[a.fileId]?.name || a.name || 'ملف')}</li>`).join('')}</ul>` : ''}
    ${has(d.notes) ? `<div class="notes"><b>ملاحظات مقدم المقترح:</b> ${multiline(d.notes)}</div>` : ''}`;

  const team = filled(d.team, ['name', 'role', 'field', 'parts', 'tasks']);
  const appendix = team.length ? `
    <section class="sec appendix">
      <h2><span class="n">ملحق</span>دور فريق الفاب لاب في اللقاء</h2>
      <p class="lead">دور كل عضو من فريق الفاب لاب في اللقاء: مجال اختصاصه، والفقرات التي يشارك فيها، ومهامه، والأسئلة المتوقعة من الحضور، والتحضير المطلوب قبل اللقاء.</p>
      ${table(['العضو', 'مجال الاختصاص'], team.map(t => `<tr><td><b>${dash(t.name)}</b>${has(t.role) ? `<br><small>${esc(t.role)}</small>` : ''}</td><td>${dash(t.field)}</td></tr>`))}
      ${team.map(t => `<div class="member">
        <h3>${esc(t.name || '')}${has(t.role) ? ` — <span>${esc(t.role)}</span>` : ''}</h3>
        <table class="kv">
          ${row('مجال الاختصاص', dash(t.field))}
          ${row('الفقرات في اللقاء', dash(t.parts))}
        </table>
        ${has(t.tasks) ? `<h4>المهام والدور في اللقاء</h4>${bullets(t.tasks)}` : ''}
        ${has(t.questions) ? `<h4>أسئلة متوقعة من الحضور</h4>${bullets(t.questions)}` : ''}
        ${has(t.prep) ? `<h4>التحضير قبل اللقاء</h4>${bullets(t.prep)}` : ''}
      </div>`).join('')}
    </section>` : '';

  const fablab = logo('fablab.png'); const found = logo('found.png');
  const statusText = version
    ? (v.managerDecision === 'approved' ? 'معتمد' : v.managerDecision === 'returned' || v.pmDecision === 'returned' ? 'أُعيد للتعديل' : v.pmDecision === 'approved' ? 'لدى المدير للاعتماد' : 'لدى مسؤول إدارة المشاريع')
    : (STATUS_AR[doc?.status] || 'مسودة');

  return `<!DOCTYPE html>
<html dir="rtl" lang="ar"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>مقترح لقاء تقني — ${esc(h.name || 'بلا اسم')} — ${fmtMeetingNo(doc?.requestNumber)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=JetBrains+Mono:wght@500&display=swap">
<style>
  *{box-sizing:border-box}
  body{margin:0;background:#eef1f5;color:#0f172a;font-family:'IBM Plex Sans Arabic','Segoe UI',Tahoma,sans-serif;font-size:13.5px;line-height:1.75}
  .page{max-width:980px;margin:0 auto;background:#fff;box-shadow:0 10px 40px rgba(15,23,42,.08)}
  .cover{background:linear-gradient(135deg,#091a33,#132f5c 55%,#7c1d6f);color:#fff;padding:26px 30px 30px;position:relative;overflow:hidden}
  .cover::before{content:'';position:absolute;inset:0;background-image:radial-gradient(rgba(255,255,255,.09) 1px,transparent 1px);background-size:18px 18px;pointer-events:none}
  .cover .top{display:flex;align-items:center;justify-content:space-between;gap:12px;position:relative}
  .cover .logos{display:flex;gap:14px;align-items:center}.cover .logos img{height:42px;filter:brightness(0) invert(1)}
  .cover .meta{font-family:'JetBrains Mono',monospace;font-size:12px;text-align:left;opacity:.9;line-height:1.6}
  .cover .kind{position:relative;margin-top:20px;font-size:13.5px;letter-spacing:.02em;opacity:.85}
  .cover h1{position:relative;margin:4px 0 4px;font-size:28px;line-height:1.35}
  .cover .sub{position:relative;font-size:14.5px;opacity:.92;max-width:760px}
  .cover dl{position:relative;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px 18px;margin:18px 0 0}
  .cover dt{font-size:11.5px;opacity:.75}.cover dd{margin:0;font-weight:600;font-size:13.5px}
  .stamp{position:relative;display:inline-block;margin-top:14px;padding:3px 12px;border-radius:999px;background:#fff;color:#7c1d6f;font-weight:700;font-size:12px}
  .body{padding:8px 30px 30px}
  .sec{margin-top:24px}
  h2{display:flex;align-items:center;gap:10px;font-size:18px;margin:0 0 10px;padding-bottom:6px;border-bottom:2px solid #7c1d6f;break-after:avoid}
  h2 .n{display:inline-grid;place-items:center;min-width:30px;height:30px;padding:0 8px;border-radius:8px;background:#132f5c;color:#fff;font-family:'JetBrains Mono',monospace;font-size:13px}
  h3{font-size:14.5px;margin:16px 0 8px;color:#132f5c;break-after:avoid}
  h3 small{color:#64748b;font-weight:500}
  h4{font-size:13.5px;margin:12px 0 6px;color:#7c1d6f}
  .lead{margin:0 0 10px;color:#334155}
  table{width:100%;border-collapse:collapse;margin:0 0 8px}
  table.kv th{width:190px;text-align:start;vertical-align:top;background:#eff4fb;color:#132f5c;font-weight:600;padding:7px 10px;border:1px solid #dbe5f3}
  table.kv td{padding:7px 10px;border:1px solid #eceff3;vertical-align:top}
  table.grid th{background:#132f5c;color:#fff;font-weight:600;font-size:12.5px;padding:7px 8px;text-align:start;border:1px solid #132f5c}
  table.grid td{padding:7px 8px;border:1px solid #e5e9f0;vertical-align:top}
  table.grid td.c{text-align:center;white-space:nowrap}
  table.grid td.t{white-space:nowrap;font-variant-numeric:tabular-nums;color:#132f5c;font-weight:600}
  table.grid tfoot td{background:#f8fafc;font-weight:600}
  td.ok{color:#15803d;font-weight:700}
  small{color:#64748b}
  .nil{color:#94a3b8}
  .box{padding:9px 12px;border:1px solid #eceff3;border-radius:8px}
  blockquote{margin:0;padding:10px 14px;border-inline-start:4px solid #7c1d6f;background:#fdf4fb;border-radius:8px}
  ul.dots{margin:0 0 6px;padding-inline-start:20px}
  ul.dots li{margin:2px 0}
  .axis{break-inside:avoid}
  .member{margin-top:14px;padding:12px 14px;border:1px solid #e5e9f0;border-radius:10px;break-inside:avoid}
  .member h3{margin-top:0}.member h3 span{color:#64748b;font-weight:500}
  .appendix{break-before:page}
  .notes{margin-top:10px;padding:8px 12px;border-radius:8px;background:#f8fafc}
  .foot{margin-top:26px;padding-top:10px;border-top:1px solid #e5e9f0;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:11.5px;color:#64748b}
  @media print{body{background:#fff}.page{box-shadow:none;max-width:none}.cover,table.grid th,h2 .n,table.kv th,blockquote{-webkit-print-color-adjust:exact;print-color-adjust:exact}tr{break-inside:avoid}}
  @page{size:A4;margin:12mm}
</style></head>
<body><div class="page">
  <header class="cover">
    <div class="top">
      <div class="logos">${fablab ? `<img src="${fablab}" alt="FabLab">` : ''}${found ? `<img src="${found}" alt="">` : ''}</div>
      <div class="meta">${fmtMeetingNo(doc?.requestNumber)}<br>${version ? `الإصدار ${version.versionNumber}` : 'مسودة'}${version?.submittedAt ? ` · ${esc(fmtDate(version.submittedAt))}` : ''}</div>
    </div>
    <div class="kind">مقترح لقاء تقني${has(h.organizer) ? ` · ${esc(h.organizer)}` : ''}</div>
    <h1>${esc(h.name || 'لقاء بلا اسم')}</h1>
    ${has(h.subtitle) ? `<div class="sub">${esc(h.subtitle)}</div>` : ''}
    <dl>
      <div><dt>مقدَّم إلى</dt><dd>مسؤول إدارة المشاريع · المدير التنفيذي للفاب لاب</dd></div>
      <div><dt>إعداد</dt><dd>${esc(h.requester || author?.name || '—')}${has(h.requesterRole) ? ` — ${esc(h.requesterRole)}` : ''}</dd></div>
      <div><dt>تاريخ اللقاء</dt><dd>${has(h.date) ? esc(fmtDate(h.date)) : '—'}${has(h.timeFrom) ? ` · ${esc(fmtTime(h.timeFrom))}` : ''}</dd></div>
    </dl>
    <span class="stamp">${esc(statusText)} · الميزانية ${money(C.total)} ر.س${has(h.capacity) ? ` · ${esc(h.capacity)} شخصًا` : ''}</span>
  </header>
  <div class="body">
    ${section('1', 'بطاقة اللقاء', sec1)}
    ${section('2', 'فكرة اللقاء ومبرراته', `<div class="box">${dash(d.idea)}</div>`)}
    ${section('3', 'أهداف اللقاء', bullets(d.goals))}
    ${section('4', 'الفئات المستهدفة والدعوات', sec4)}
    ${section('5', 'التسجيل وشروط الحضور', sec5)}
    ${section('6', 'الجدول التنفيذي للقاء', sec6)}
    ${section('7', 'سيناريو الافتتاح والختام', sec7)}
    ${section('8', `محاور الحوار${has(h.speaker) ? ` مع ${esc(h.speaker)}` : ''}`, sec8)}
    ${section('9', 'مداخلات مختصي الفاب لاب', sec9)}
    ${section('10', 'فقرة الأسئلة والاستشارات الفردية', sec10)}
    ${section('11', 'المخرجات واختيار الأفكار المدعومة', sec11)}
    ${section('12', 'الميزانية التقديرية', sec12)}
    ${section('✓', 'الاعتماد', approvals)}
    ${appendix}
    <div class="foot"><span>فاب لاب الأحساء — مؤسسة عبدالمنعم الراشد الإنسانية</span><span>${fmtMeetingNo(doc?.requestNumber)}</span></div>
  </div>
</div></body></html>`;
};

module.exports = { renderMeetingDocument, computeMeeting, fmtMeetingNo, fmtTime };
