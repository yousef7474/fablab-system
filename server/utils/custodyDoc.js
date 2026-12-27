// Printable custody form (نموذج عهدة): the beneficiary, the items with
// their entry / exit photos, dates, approvals and signature lines.
// Labels mirror client/src/components/Custody/custodyModel.js.
const fs = require('fs');
const path = require('path');

const esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const has = (v) => String(v == null ? '' : v).trim() !== '';
const dash = (v) => (has(v) ? esc(v).replace(/\n/g, '<br>') : '<span class="nil">—</span>');
const fmtDay = (d) => {
  if (!d) return '';
  const x = new Date(String(d).length <= 10 ? `${d}T12:00:00` : d);
  if (Number.isNaN(x.getTime())) return String(d);
  return new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }).format(x);
};
const fmtWhen = (d) => {
  if (!d) return '';
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return '';
  return new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Riyadh' }).format(x);
};

const OWNERSHIP = {
  personal: {
    title: 'نموذج عهدة شخصية مُدخلة', short: 'ملك المستفيد', owner: 'المستفيد',
    entry: 'الدخول', exit: 'الخروج', entryVerb: 'إدخال', exitVerb: 'إخراج القطع',
    entryDate: 'تاريخ الدخول', exitDate: 'تاريخ الخروج', expected: 'التاريخ المتوقع للخروج'
  },
  fablab: {
    title: 'نموذج تسليم عهدة فاب لاب', short: 'ملك فاب لاب', owner: 'فاب لاب الأحساء',
    entry: 'التسليم', exit: 'الإرجاع', entryVerb: 'تسليم', exitVerb: 'إرجاع القطع',
    entryDate: 'تاريخ التسليم', exitDate: 'تاريخ الإرجاع', expected: 'التاريخ المتوقع للإرجاع'
  }
};
const STATUS = {
  personal: { entry_pending: 'بانتظار اعتماد الدخول', active: 'داخل فاب لاب', rejected: 'رُفض الدخول', exit_pending: 'بانتظار اعتماد الخروج', closed: 'خرجت مع صاحبها' },
  fablab: { entry_pending: 'بانتظار اعتماد التسليم', active: 'لدى المستفيد', rejected: 'رُفض التسليم', exit_pending: 'بانتظار اعتماد الإرجاع', closed: 'أُعيدت لفاب لاب' }
};
const STATUS_AR = (ownership, status) => (STATUS[ownership] || STATUS.personal)[status] || status;
const CATEGORY = { tool: 'أداة', device: 'جهاز', machine: 'آلة', product: 'منتج', part: 'قطعة', material: 'خامة', other: 'أخرى' };
const CONDITION = { new: 'جديدة', good: 'سليمة', used: 'مستعملة', damaged: 'بها تلف' };
const B_TYPE = { Beneficiary: 'مستفيد', Talented: 'موهوب', Visitor: 'زائر', Entity: 'جهة', Volunteer: 'متطوع', Trainee: 'متدرب', Other: 'أخرى' };
const ROLE = { admin: 'الإدارة', manager: 'المدير', pm: 'مسؤول إدارة المشاريع', beneficiary: 'المستفيد' };

const _logo = {};
const logo = (name) => {
  if (_logo[name] === undefined) {
    try { _logo[name] = `data:image/png;base64,${fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'public', name)).toString('base64')}`; }
    catch { _logo[name] = null; }
  }
  return _logo[name];
};

const lastEvent = (rec, types) => [...(rec.events || [])].reverse().find(e => types.includes(e.type));

// Page 1: the beneficiary, the custody, the items, approvals, the
// declaration and the signatures — everything to sign on one sheet. The
// photos (per item and general) follow on page 2, so the signatures never
// slide onto a second page. When the items table would not fit (by an
// estimate in table lines: long names / notes wrap), page 1 lists the
// items by name and count, and the details table moves to page 2.
const P1_LINES = 12; // table lines that fit page 1 next to everything else
const P1_BRIEF = 14; // names listed on page 1 when the details move
const linesOf = (text, per) => Math.max(1, Math.ceil(String(text || '').length / per));
const pageHtml = (rec, photos = [], { breakBefore = false } = {}) => {
  const o = OWNERSHIP[rec.ownership] || OWNERSHIP.personal;
  const b = rec.beneficiary || {};
  const items = rec.items || [];
  const pics = (stage, key) => photos.filter(p => p.stage === stage && (key === undefined ? !p.itemKey : p.itemKey === key));
  const thumbs = (list) => (list.length ? `<div class="thumbs">${list.map(p => `<img src="${p.src}" alt="">`).join('')}</div>` : '<span class="nil">بلا صورة</span>');
  const showExit = ['exit_pending', 'closed'].includes(rec.status);

  const kv = (rows) => `<table class="kv">${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>`;
  const sex = b.sex === 'Male' ? 'ذكر' : b.sex === 'Female' ? 'أنثى' : '';
  const photoCount = (key) => pics('entry', key).length + (showExit ? pics('exit', key).length : 0);
  const withPhotos = photos.length > 0;
  const itemLines = items.reduce((a, i) => a + Math.max(
    linesOf(`${i.name} ${CATEGORY[i.category] || ''} ${i.brand || ''} ${i.notes || ''}`, 60),
    linesOf(`${CONDITION[i.condition] || ''} ${showExit ? `${CONDITION[i.exitCondition] || ''} ${i.exitNotes || ''}` : ''}`, 22)
  ), 0);
  const budget = P1_LINES - (showExit ? 4 + (has(rec.exitNote) ? linesOf(rec.exitNote, 90) : 0) : 0)
    - (has(rec.purpose) ? linesOf(rec.purpose, 95) - 1 : -1) - (has(rec.entryNote) ? linesOf(rec.entryNote, 95) - 1 : -1);
  const detailOnP2 = itemLines > budget;

  const itemsRows = items.map((i, n) => `<tr>
    <td class="c">${n + 1}</td>
    <td><b>${esc(i.name)}</b> <small>${esc(CATEGORY[i.category] || '')}${has(i.brand) ? ` · ${esc(i.brand)}` : ''}</small>${has(i.notes) ? ` <span class="inote">— ${dash(i.notes)}</span>` : ''}</td>
    <td class="c">${esc(i.quantity)}</td>
    <td class="mono">${dash(i.serial)}</td>
    <td>${esc(CONDITION[i.condition] || '')}${showExit ? ` <small>· ${o.exit}: ${esc(CONDITION[i.exitCondition] || '—')}</small>${has(i.exitNotes) ? ` <span class="inote">— ${dash(i.exitNotes)}</span>` : ''}` : ''}</td>
    ${withPhotos ? `<td class="c">${photoCount(i.key) ? `${photoCount(i.key)}` : '<span class="nil">—</span>'}</td>` : ''}
  </tr>`).join('');
  const itemsTable = `<table class="grid">
      <thead><tr><th>#</th><th>القطعة</th><th>العدد</th><th>الرقم التسلسلي</th><th>الحالة</th>${withPhotos ? '<th>الصور</th>' : ''}</tr></thead>
      <tbody>${itemsRows}</tbody>
    </table>`;
  const short = (t, n) => (String(t).length > n ? `${String(t).slice(0, n - 1)}…` : String(t));
  const itemsBrief = `<div class="ilist">${items.slice(0, P1_BRIEF).map((i, n) => `<span><b>${n + 1}.</b> ${esc(short(i.name, 42))}${Number(i.quantity) > 1 ? ` ×${esc(i.quantity)}` : ''}</span>`).join('')}${items.length > P1_BRIEF ? `<span><b>+ ${items.length - P1_BRIEF} قطعة أخرى</b> — القائمة كاملة في الصفحة التالية</span>` : ''}</div>`;
  const lotEntry = pics('entry');
  const lotExit = showExit ? pics('exit') : [];

  const entryOk = lastEvent(rec, ['entry_approved']);
  const entryNo = rec.status === 'rejected' ? lastEvent(rec, ['entry_rejected']) : null;
  const exitOk = rec.status === 'closed' ? lastEvent(rec, ['exit_approved']) : null;
  const sig = (e, rejected) => (e
    ? `<td>${esc(e.by || '—')} <small>${esc(ROLE[e.role] || '')}</small></td><td>${esc(fmtWhen(e.at))}</td><td><span class="tag ${rejected ? 'no' : 'ok'}">${rejected ? 'مرفوض' : 'معتمد'}</span>${e.note ? `<div class="note">${esc(e.note)}</div>` : ''}</td>`
    : '<td><span class="nil">—</span></td><td><span class="nil">—</span></td><td><span class="tag wait">بانتظار الاعتماد</span></td>');

  const fablab = logo('fablab.png'); const found = logo('found.png');
  const head = (title, sub) => `<header class="band">
    <div class="top">
      <div class="logos">${fablab ? `<img src="${fablab}" alt="FabLab">` : ''}${found ? `<img src="${found}" alt="">` : ''}</div>
      <div class="meta">${esc(rec.recordNumber)}<br>${esc(fmtDay(rec.entryDate))}</div>
    </div>
    <h1>${esc(title)}</h1>
    ${sub ? `<span class="stamp">${esc(sub)}</span>` : ''}
  </header>`;
  const foot = `<div class="foot"><span>فاب لاب الأحساء — مؤسسة عبدالمنعم الراشد الإنسانية</span><span>${esc(rec.recordNumber)}</span></div>`;

  // Page 2: the photos, item by item, then the general ones.
  const photoRows = items.filter(i => photoCount(i.key)).map((i, n) => `<div class="pic-item">
      <h3>${n + 1}. ${esc(i.name)}${i.quantity > 1 ? ` <small>×${esc(i.quantity)}</small>` : ''}</h3>
      <div class="pic-stages">
        <div><small>صور ${o.entry}</small>${thumbs(pics('entry', i.key))}</div>
        ${showExit ? `<div><small>صور ${o.exit}</small>${thumbs(pics('exit', i.key))}</div>` : ''}
      </div>
    </div>`).join('');
  const photoPage = (withPhotos || detailOnP2) ? `<div class="page brk">
  ${head(`${detailOnP2 ? 'تفاصيل القطع' : 'صور العهدة'} — ${o.title}`, rec.beneficiaryName || b.name || '')}
  <div class="body">
    ${detailOnP2 ? `<h2>تفاصيل القطع (${items.length})</h2>${itemsTable}` : ''}
    ${photoRows ? `<h2>صور القطع</h2>${photoRows}` : ''}
    ${lotEntry.length ? `<div class="lot"><h2>صور عامة عند ${o.entry}</h2>${thumbs(lotEntry)}</div>` : ''}
    ${lotExit.length ? `<div class="lot"><h2>صور عامة عند ${o.exit}</h2>${thumbs(lotExit)}</div>` : ''}
    ${foot}
  </div>
</div>` : '';

  return `<div class="page p1${breakBefore ? ' brk' : ''}">
  ${head(o.title, `${STATUS_AR(rec.ownership, rec.status)} · الملكية: ${o.owner}`)}
  <div class="body">
    <h2>بيانات المستفيد${rec.userId ? ` <small>· رقم المستفيد <span class="mono">${esc(rec.userId)}</span></small>` : ''}</h2>
    <div class="two">
      ${kv([['الاسم', dash(b.name)], ['رقم الهوية / الإقامة', `<span class="mono">${dash(b.nationalId)}</span>`], ['الجوال', `<span class="mono">${dash(b.phone)}</span>`], ['البريد', dash(b.email)]])}
      ${kv([['الصفة', dash(B_TYPE[b.type] || b.type)], ['الجنسية', dash(b.nationality)], ['الجنس', dash(sex)], ['الجهة / الوظيفة', dash([b.organization, b.job].filter(has).join(' — '))]])}
    </div>

    <h2>بيانات العهدة</h2>
    <div class="two">
      ${kv([['نوع العهدة', esc(o.short)], [o.entryDate, dash(fmtDay(rec.entryDate))], [o.expected, dash(fmtDay(rec.expectedExitDate))]])}
      ${kv([['مكان الحفظ / الاستخدام', dash(rec.location)], ['حجز مساحة العمل', dash(rec.workspaceNumber)], ['سجّلها', dash(rec.createdByName)]])}
    </div>
    ${has(rec.purpose) ? kv([['الغرض', dash(rec.purpose)]]) : ''}
    ${has(rec.entryNote) ? kv([[`ملاحظات ${o.entry}`, dash(rec.entryNote)]]) : ''}

    <h2>القطع (${items.length})${detailOnP2 ? ' <small>· تفاصيلها (الأرقام التسلسلية والحالة) في الصفحة التالية</small>' : withPhotos ? ' <small>· صورها في الصفحة التالية</small>' : ''}</h2>
    ${detailOnP2 ? itemsBrief : itemsTable}
    ${showExit ? `<h2>${o.exit}</h2><table class="kv"><tr><th>${o.exitDate}</th><td>${dash(fmtDay(rec.exitDate))}</td><th>المستلم</th><td>${dash(rec.exitRecipient)}</td></tr>${has(rec.exitNote) ? `<tr><th>ملاحظات</th><td colspan="3">${dash(rec.exitNote)}</td></tr>` : ''}</table>` : ''}

    <h2>الاعتماد</h2>
    <table class="grid">
      <thead><tr><th>المرحلة</th><th>المعتمد</th><th>التاريخ</th><th>القرار</th></tr></thead>
      <tbody>
        <tr><td><b>اعتماد ${o.entry}</b></td>${sig(entryNo || entryOk, !!entryNo)}</tr>
        ${showExit ? `<tr><td><b>اعتماد ${o.exit}</b></td>${sig(exitOk, false)}</tr>` : ''}
      </tbody>
    </table>

    <div class="terms"><b>إقرار:</b>
      <ol>${rec.ownership === 'fablab'
        ? '<li>أقرّ باستلام القطع المذكورة أعلاه من فاب لاب الأحساء بالحالة الموضحة في الصور، وأتعهد بالمحافظة عليها واستخدامها للغرض المذكور فقط.</li><li>ألتزم بإرجاعها في الموعد المحدد بالحالة نفسها، وأتحمّل مسؤولية أي فقد أو تلف ناتج عن سوء الاستخدام.</li>'
        : '<li>أقرّ بأن القطع المذكورة أعلاه ملكي الشخصي، وأُدخلت إلى فاب لاب الأحساء بالحالة الموضحة في الصور.</li><li>أتحمّل مسؤولية المحافظة عليها أثناء وجودها في فاب لاب، وأُخرجها عند انتهاء استخدامي ولا تُخرج إلا باعتماد الإدارة.</li>'}
      </ol>
    </div>
    <div class="signs">
      <div>توقيع المستفيد<br><b>${esc(b.name || '')}</b></div>
      <div>الموظف المستلم / المسلِّم</div>
      <div>الاعتماد (الإدارة / إدارة المشاريع)</div>
    </div>
    ${foot}
  </div>
</div>${photoPage}`;
};

const STYLES = `
  *{box-sizing:border-box}
  body{margin:0;background:#eef1f5;color:#0f172a;font-family:'IBM Plex Sans Arabic','Segoe UI',Tahoma,sans-serif;font-size:13px;line-height:1.65}
  .page{max-width:980px;margin:0 auto;background:#fff;box-shadow:0 10px 40px rgba(15,23,42,.08)}
  .band{background:linear-gradient(135deg,#1c1917,#44403c 55%,#b45309);color:#fff;padding:20px 26px 22px}
  .band .top{display:flex;align-items:center;justify-content:space-between;gap:12px}
  .band .logos{display:flex;gap:14px;align-items:center}.band .logos img{height:38px;filter:brightness(0) invert(1)}
  .band .meta{font-family:'JetBrains Mono',monospace;font-size:12px;text-align:left;opacity:.92;line-height:1.6}
  .band h1{margin:14px 0 4px;font-size:24px}
  .stamp{display:inline-block;margin-top:8px;padding:3px 12px;border-radius:999px;background:#fff;color:#92400e;font-weight:700;font-size:12px}
  .body{padding:6px 26px 26px}
  h2{font-size:16px;margin:20px 0 8px;padding-bottom:5px;border-bottom:2px solid #b45309;color:#1c1917}
  table{width:100%;border-collapse:collapse}
  table.kv th{width:190px;text-align:start;vertical-align:top;background:#fffbeb;color:#92400e;font-weight:600;padding:6px 10px;border:1px solid #fde68a}
  table.kv td{padding:6px 10px;border:1px solid #eceff3;vertical-align:top}
  .two{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}
  table.grid th{background:#1c1917;color:#fff;font-weight:600;font-size:12px;padding:6px 8px;text-align:start;border:1px solid #1c1917}
  table.grid td{padding:6px 8px;border:1px solid #e5e9f0;vertical-align:top}
  td.c{text-align:center}
  .mono{font-family:'JetBrains Mono',monospace;font-size:12px}
  .thumbs{display:flex;flex-wrap:wrap;gap:4px}
  .thumbs img{width:86px;height:68px;object-fit:cover;border-radius:6px;border:1px solid #e5e9f0}
  .lot .thumbs img{width:150px;height:112px}
  .note{margin-top:3px;font-size:12px;color:#475569}
  small{color:#64748b}
  .nil{color:#94a3b8}
  .tag{display:inline-block;padding:1px 9px;border-radius:999px;font-size:11.5px;font-weight:700}
  .tag.ok{background:#dcfce7;color:#14532d}.tag.wait{background:#fef3c7;color:#78350f}.tag.no{background:#fee2e2;color:#7f1d1d}
  .terms{margin-top:14px;padding:10px 14px;border-radius:8px;background:#f8fafc;font-size:12.5px}
  .terms ol{margin:4px 0 0;padding-inline-start:18px}
  .signs{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:22px}
  .signs div{border-top:1px dashed #94a3b8;padding-top:6px;text-align:center;font-size:12px;color:#475569;min-height:70px}
  .foot{margin-top:22px;padding-top:8px;border-top:1px solid #e5e9f0;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:11px;color:#64748b}
  @media print{body{background:#fff}.page{box-shadow:none;max-width:none}.band,table.grid th,table.kv th,.tag{-webkit-print-color-adjust:exact;print-color-adjust:exact}tr{break-inside:avoid}}
  .ref{margin:4px 0 0}
  h2 small{font-size:11.5px;font-weight:500}
  .inote{font-size:12px;color:#475569}
  .ilist{display:flex;flex-wrap:wrap;gap:4px 14px;padding:8px 10px;border:1px solid #e5e9f0;border-radius:8px;font-size:12.5px}
  .pic-item{margin:0 0 12px;break-inside:avoid}
  .pic-item h3{font-size:13.5px;margin:0 0 6px;color:#1c1917}
  .pic-stages{display:grid;grid-template-columns:1fr 1fr;gap:10px}
  .pic-stages > div{border:1px solid #eceff3;border-radius:8px;padding:6px 8px}
  .pic-stages small{display:block;margin-bottom:4px}
  .pic-item .thumbs img{width:120px;height:92px}
  /* Page 1 fits one A4 sheet with its signatures: tighter type and spacing in print. */
  @media print{
    body{font-size:11.5px;line-height:1.45}
    .band{display:grid;grid-template-columns:auto 1fr auto;grid-template-areas:"logos title meta" "logos stamp meta";align-items:center;column-gap:14px;padding:10px 16px}
    .band .top{display:contents}.band .logos{grid-area:logos}.band .meta{grid-area:meta;font-size:11px}
    .band .logos img{height:28px}.band h1{grid-area:title;margin:0;font-size:17px}.stamp{grid-area:stamp;justify-self:start;margin-top:3px;font-size:10.5px;padding:2px 10px}
    .body{padding:0 4px}
    h2{font-size:13px;margin:9px 0 4px;padding-bottom:2px}
    h2 small{font-size:10.5px}
    .inote{font-size:10.5px}
    .ilist{font-size:11px;padding:5px 8px;gap:2px 12px}
    table.kv th{width:118px;padding:3px 7px}
    table.kv td,table.grid td{padding:3px 7px}
    table.grid th{padding:3px 7px;font-size:11px}
    table.grid td{font-size:11px}
    .note{font-size:11px;margin-top:1px}
    .terms{margin-top:8px;padding:5px 10px;font-size:10.5px}
    .signs{margin-top:30px;gap:10px}.signs div{min-height:50px;font-size:11px}
    .foot{margin-top:10px;padding-top:5px}
    .page.brk{margin-top:0}
  }
  .page.brk{break-before:page;margin-top:24px}
  .sums{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:18px 0 14px}
  .sums div{border:1px solid #fde68a;background:#fffbeb;border-radius:10px;padding:8px 12px}
  .sums b{display:block;font-size:20px;font-family:'JetBrains Mono',monospace;color:#92400e}
  .sums span{font-size:12px;color:#78350f}
  table.reg td{font-size:12px}
  table.reg td.mono{white-space:nowrap}
  .tag.act{background:#e0f2fe;color:#075985}
  @page{size:A4;margin:11mm}
`;

const shell = (title, pages) => `<!DOCTYPE html>
<html dir="rtl" lang="ar"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=JetBrains+Mono:wght@500&display=swap">
<style>${STYLES}</style></head>
<body>${pages.join('')}</body></html>`;

// One custody form.
const renderCustodyDocument = (rec, photos = []) => {
  const o = OWNERSHIP[rec.ownership] || OWNERSHIP.personal;
  return shell(`${o.title} — ${rec.recordNumber} — ${rec.beneficiaryName}`, [pageHtml(rec, photos)]);
};

// Register of several records (the board's current list, or a workspace
// booking's custody): a summary table, then — when `full` — each
// record's form with its photos on its own page.
const renderCustodyRegister = (records, { title = 'سجل العهد', subtitle = '', full = false, photosOf = () => [] } = {}) => {
  const fablab = logo('fablab.png'); const found = logo('found.png');
  const count = (list, own) => list.filter(r => r.ownership === own && ['active', 'exit_pending'].includes(r.status))
    .reduce((a, r) => a + (r.items || []).reduce((x, i) => x + (Number(i.quantity) || 1), 0), 0);
  const rows = records.map((r, n) => {
    const o = OWNERSHIP[r.ownership] || OWNERSHIP.personal;
    const b = r.beneficiary || {};
    return `<tr>
      <td class="c">${n + 1}</td>
      <td class="mono">${esc(r.recordNumber)}</td>
      <td><b>${esc(r.beneficiaryName)}</b><br><small class="mono">${esc(b.nationalId || '')}${b.phone ? ` · ${esc(b.phone)}` : ''}</small></td>
      <td>${esc(o.short)}</td>
      <td>${(r.items || []).map(i => `${esc(i.name)}${i.quantity > 1 ? ` ×${esc(i.quantity)}` : ''}`).join('، ')}</td>
      <td>${esc(fmtDay(r.entryDate))}${r.expectedExitDate ? `<br><small>← ${esc(fmtDay(r.expectedExitDate))}</small>` : ''}${r.exitDate && r.status === 'closed' ? `<br><small>${esc(o.exit)}: ${esc(fmtDay(r.exitDate))}</small>` : ''}</td>
      <td>${dash(r.workspaceNumber || r.location)}</td>
      <td><span class="tag ${r.status === 'closed' ? 'ok' : r.status === 'rejected' ? 'no' : r.status === 'active' ? 'act' : 'wait'}">${esc(STATUS_AR(r.ownership, r.status))}</span></td>
    </tr>`;
  }).join('');
  const cover = `<div class="page">
  <header class="band">
    <div class="top">
      <div class="logos">${fablab ? `<img src="${fablab}" alt="FabLab">` : ''}${found ? `<img src="${found}" alt="">` : ''}</div>
      <div class="meta">${esc(fmtDay(new Date().toISOString()))}<br>${records.length} سجل</div>
    </div>
    <h1>${esc(title)}</h1>
    ${subtitle ? `<span class="stamp">${esc(subtitle)}</span>` : ''}
  </header>
  <div class="body">
    <div class="sums">
      <div><b>${records.length}</b><span>سجل</span></div>
      <div><b>${count(records, 'personal')}</b><span>قطعة للمستفيدين داخل فاب لاب</span></div>
      <div><b>${count(records, 'fablab')}</b><span>قطعة لفاب لاب لدى المستفيدين</span></div>
      <div><b>${records.filter(r => ['entry_pending', 'exit_pending'].includes(r.status)).length}</b><span>بانتظار الاعتماد</span></div>
    </div>
    <table class="grid reg">
      <thead><tr><th>#</th><th>الرقم</th><th>المستفيد</th><th>الملكية</th><th>القطع</th><th>التواريخ</th><th>المكان / الحجز</th><th>الحالة</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="8" class="c nil">لا توجد سجلات</td></tr>'}</tbody>
    </table>
    <div class="signs">
      <div>أعدّه</div>
      <div>مسؤول إدارة المشاريع</div>
      <div>الإدارة</div>
    </div>
    <div class="foot"><span>فاب لاب الأحساء — مؤسسة عبدالمنعم الراشد الإنسانية</span><span>${esc(title)}</span></div>
  </div>
</div>`;
  const pages = [cover, ...(full ? records.map(r => pageHtml(r, photosOf(r), { breakBefore: true })) : [])];
  return shell(title, pages);
};

module.exports = { renderCustodyDocument, renderCustodyRegister, OWNERSHIP, STATUS_AR };
