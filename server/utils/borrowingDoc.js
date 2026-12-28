// Printable borrowing form (نموذج استعارة مكونات). Page 1: the
// beneficiary's details, the parts, the dates, the approvals, the terms
// and the signatures — one sheet to sign. Page 2 (when there are any):
// the photos of the parts — the beneficiary's, at hand-over and at return.
const fs = require('fs');
const path = require('path');
const { sectionAr } = require('./borrowingFlowMail');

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
const days = (a, b) => {
  const x = Date.parse(`${String(a).slice(0, 10)}T12:00:00`); const y = Date.parse(`${String(b).slice(0, 10)}T12:00:00`);
  return Number.isFinite(x) && Number.isFinite(y) ? Math.round((y - x) / 86400000) : null;
};

const STATUS_AR = (b) => {
  if (b.status === 'rejected') return 'مرفوض';
  if (b.status === 'returned') return 'أُرجعت القطع — مغلق';
  if (b.stage === 'section') return 'بانتظار مراجعة مسؤول القسم';
  if (b.stage === 'manager') return 'بانتظار اعتماد المدير';
  if (b.stage === 'admin') return 'معتمد — بانتظار التسليم';
  if (b.status === 'overdue') return 'لدى المستعير — تجاوز موعد الإرجاع';
  return 'لدى المستعير';
};
const CONDITION_AR = { good: 'سليمة', damaged: 'بها تلف', missing_parts: 'ناقصة' };

const _logo = {};
const logo = (name) => {
  if (_logo[name] === undefined) {
    try { _logo[name] = `data:image/png;base64,${fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'public', name)).toString('base64')}`; }
    catch { _logo[name] = null; }
  }
  return _logo[name];
};

const TERMS = [
  'أتحمّل المسؤولية الكاملة عن القطع المستعارة، وأستخدمها للغرض المذكور فقط، ولا أنقلها إلى أي طرف آخر.',
  'أُرجع القطع كاملة وبحالتها في موعد الإرجاع المحدد (الحد الأقصى للاستعارة 30 يومًا، والتمديد بطلب جديد).',
  'أُبلغ فاب لاب فورًا عن أي تلف أو فقد، وأتحمّل تكاليف الإصلاح أو الاستبدال الناتجة عن سوء الاستخدام.',
  'التأخير في الإرجاع يرسل تنبيهات بالبريد، وبعد التنبيه الثالث يتواصل فاب لاب معي مباشرة، وقد يؤدي التكرار إلى إيقاف الاستعارة.'
];

const renderBorrowingDocument = (b, user = {}, photos = []) => {
  const u = user || {};
  const name = (u.firstName && u.lastName ? `${u.firstName} ${u.lastName}` : u.name) || '';
  const items = Array.isArray(b.items) && b.items.length ? b.items : [{ name: b.componentDescription || '—', quantity: 1, notes: '' }];
  const returned = b.status === 'returned';
  const sex = u.sex === 'Male' ? 'ذكر' : u.sex === 'Female' ? 'أنثى' : '';
  const kv = (rows) => `<table class="kv">${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>`;
  const period = days(b.borrowDate, b.expectedReturnDate);

  const sig = (by, at, note, state) => (by
    ? `<td>${esc(by)}</td><td>${esc(fmtWhen(at))}</td><td><span class="tag ${state === 'no' ? 'no' : 'ok'}">${state === 'no' ? 'مرفوض' : 'تم'}</span>${note ? `<div class="note">${esc(note)}</div>` : ''}</td>`
    : '<td><span class="nil">—</span></td><td><span class="nil">—</span></td><td><span class="tag wait">لم يتم بعد</span></td>');
  const rejAt = (st) => b.status === 'rejected' && b.rejectedStage === st;

  const fablab = logo('fablab.png'); const found = logo('found.png');
  const head = (title, sub) => `<header class="band">
    <div class="top">
      <div class="logos">${fablab ? `<img src="${fablab}" alt="FabLab">` : ''}${found ? `<img src="${found}" alt="">` : ''}</div>
      <div class="meta">${esc(b.borrowingId)}<br>${esc(fmtDay(b.createdAt))}</div>
    </div>
    <h1>${esc(title)}</h1>
    ${sub ? `<span class="stamp">${esc(sub)}</span>` : ''}
  </header>`;
  const foot = (n, of) => `<div class="foot"><span>فاب لاب الأحساء — مؤسسة عبدالمنعم الراشد الإنسانية</span><span>${esc(b.borrowingId)}${of > 1 ? ` · صفحة ${n} من ${of}` : ''}</span></div>`;
  const pages = photos.length ? 2 : 1;

  const rows = items.map((i, n) => `<tr>
      <td class="c">${n + 1}</td>
      <td><b>${esc(i.name)}</b>${has(i.notes) ? ` <span class="inote">— ${dash(i.notes)}</span>` : ''}</td>
      <td class="c">${esc(i.quantity || 1)}</td>
      <td>${returned ? `${i.returned ? '✓ أُرجعت' : '—'}${i.returnCondition ? ` · ${esc(CONDITION_AR[i.returnCondition] || i.returnCondition)}` : ''}${has(i.returnNote) ? ` <span class="inote">— ${dash(i.returnNote)}</span>` : ''}` : '<span class="blank">&nbsp;</span>'}</td>
    </tr>`).join('');

  const groups = [['request', 'صور المستفيد للقطع المطلوبة'], ['handover', 'صور القطع عند التسليم'], ['return', 'صور القطع عند الإرجاع'], ['signed', 'نسخة النموذج الموقّعة']];
  const photoPage = photos.length ? `<div class="page brk">
  ${head('صور مكونات الاستعارة', name)}
  <div class="body">
    ${groups.map(([k, t]) => {
      const list = photos.filter(p => p.kind === k);
      return list.length ? `<h2>${t} (${list.length})</h2><div class="thumbs">${list.map(p => `<img src="${p.src}" alt="">`).join('')}</div>` : '';
    }).join('')}
    ${foot(2, pages)}
  </div>
</div>` : '';

  const html = `<div class="page p1">
  ${head('نموذج استعارة مكونات', STATUS_AR(b))}
  <div class="body">
    <h2>بيانات المستعير${b.userId ? ` <small>· رقم المستفيد <span class="mono">${esc(b.userId)}</span></small>` : ''}</h2>
    <div class="two">
      ${kv([['الاسم', dash(name)], ['رقم الهوية / الإقامة', `<span class="mono">${dash(u.nationalId)}</span>`], ['الجوال', `<span class="mono">${dash(u.phoneNumber)}</span>`]])}
      ${kv([['البريد', dash(u.email)], ['الجنسية', dash(u.nationality)], ['الجنس', dash(sex)]])}
    </div>

    <h2>بيانات الاستعارة</h2>
    <div class="two">
      ${kv([['القسم', esc(sectionAr(b.section))], ['تاريخ الاستلام', dash(fmtDay(b.handedOverAt || b.borrowDate))], ['موعد الإرجاع', `<b>${dash(fmtDay(b.expectedReturnDate))}</b>`]])}
      ${kv([['مدة الاستعارة', period != null ? `${period} يوم` : dash('')], ['تاريخ الإرجاع الفعلي', dash(fmtDay(b.actualReturnDate))], ['تاريخ الطلب', dash(fmtDay(b.createdAt))]])}
    </div>
    ${kv([['الغرض من الاستعارة', dash(b.purpose)]])}

    <h2>القطع المستعارة (${items.length})${photos.length ? ' <small>· صورها في الصفحة التالية</small>' : ''}</h2>
    <table class="grid">
      <thead><tr><th>#</th><th>القطعة</th><th>العدد</th><th>عند الإرجاع</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>

    <h2>الاعتماد</h2>
    <table class="grid">
      <thead><tr><th>المرحلة</th><th>بواسطة</th><th>التاريخ</th><th>الحالة</th></tr></thead>
      <tbody>
        <tr><td><b>موافقة مسؤول القسم</b></td>${sig(b.sectionDecidedBy, b.sectionDecidedAt, b.sectionNote || (rejAt('section') ? b.rejectionReason : ''), rejAt('section') ? 'no' : 'ok')}</tr>
        <tr><td><b>الاعتماد النهائي (المدير)</b></td>${sig(b.managerDecidedBy, b.managerDecidedAt, b.managerNote || (rejAt('manager') ? b.rejectionReason : ''), rejAt('manager') ? 'no' : 'ok')}</tr>
        <tr><td><b>التسليم (الإدارة)</b></td>${sig(b.handedOverBy, b.handedOverAt, b.handoverNote, 'ok')}</tr>
        <tr><td><b>الإرجاع (الإدارة)</b></td>${sig(b.returnedByName, b.returnedAt, b.returnNote, 'ok')}</tr>
      </tbody>
    </table>

    <div class="terms"><b>إقرار المستعير:</b>
      <ol>${TERMS.map(t => `<li>${esc(t)}</li>`).join('')}</ol>
    </div>
    <div class="signs">
      <div>توقيع المستعير<br><b>${esc(name)}</b>${has(b.signature) ? `<br><small>وقّع إلكترونيًا عند الطلب: <i>${esc(b.signature)}</i></small>` : ''}</div>
      <div>الموظف المسلِّم</div>
      <div>${returned ? 'الموظف المستلم عند الإرجاع' : 'الختم'}</div>
    </div>
    ${foot(1, pages)}
  </div>
</div>${photoPage}`;

  return `<!DOCTYPE html>
<html dir="rtl" lang="ar"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>نموذج استعارة — ${esc(b.borrowingId)} — ${esc(name)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=JetBrains+Mono:wght@500&display=swap">
<style>${STYLES}</style></head>
<body>${html}</body></html>`;
};

const STYLES = `
  *{box-sizing:border-box}
  body{margin:0;background:#eef1f5;color:#0f172a;font-family:'IBM Plex Sans Arabic','Segoe UI',Tahoma,sans-serif;font-size:13px;line-height:1.65}
  .page{max-width:980px;margin:0 auto;background:#fff;box-shadow:0 10px 40px rgba(15,23,42,.08)}
  .page.brk{break-before:page;margin-top:24px}
  .band{background:linear-gradient(135deg,#0f172a,#134e4a 55%,#0f766e);color:#fff;padding:20px 26px 22px}
  .band .top{display:flex;align-items:center;justify-content:space-between;gap:12px}
  .band .logos{display:flex;gap:14px;align-items:center}.band .logos img{height:38px;filter:brightness(0) invert(1)}
  .band .meta{font-family:'JetBrains Mono',monospace;font-size:12px;text-align:left;opacity:.92;line-height:1.6}
  .band h1{margin:14px 0 4px;font-size:24px}
  .stamp{display:inline-block;margin-top:8px;padding:3px 12px;border-radius:999px;background:#fff;color:#115e59;font-weight:700;font-size:12px}
  .body{padding:6px 26px 26px}
  h2{font-size:16px;margin:20px 0 8px;padding-bottom:5px;border-bottom:2px solid #0f766e;color:#0f172a}
  h2 small{font-size:11.5px;font-weight:500}
  table{width:100%;border-collapse:collapse}
  table.kv th{width:170px;text-align:start;vertical-align:top;background:#f0fdfa;color:#115e59;font-weight:600;padding:6px 10px;border:1px solid #ccfbf1}
  table.kv td{padding:6px 10px;border:1px solid #eceff3;vertical-align:top}
  .two{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}
  table.grid th{background:#0f172a;color:#fff;font-weight:600;font-size:12px;padding:6px 8px;text-align:start;border:1px solid #0f172a}
  table.grid td{padding:6px 8px;border:1px solid #e5e9f0;vertical-align:top}
  td.c{text-align:center}
  .mono{font-family:'JetBrains Mono',monospace;font-size:12px}
  .inote{font-size:12px;color:#475569}
  .blank{display:inline-block;min-width:120px;border-bottom:1px dotted #94a3b8}
  .thumbs{display:flex;flex-wrap:wrap;gap:8px}
  .thumbs img{width:210px;height:160px;object-fit:cover;border-radius:8px;border:1px solid #e5e9f0}
  .note{margin-top:3px;font-size:12px;color:#475569}
  small{color:#64748b}
  .nil{color:#94a3b8}
  .tag{display:inline-block;padding:1px 9px;border-radius:999px;font-size:11.5px;font-weight:700}
  .tag.ok{background:#dcfce7;color:#14532d}.tag.wait{background:#f1f5f9;color:#475569}.tag.no{background:#fee2e2;color:#7f1d1d}
  .terms{margin-top:14px;padding:10px 14px;border-radius:8px;background:#f8fafc;font-size:12.5px}
  .terms ol{margin:4px 0 0;padding-inline-start:18px}
  .signs{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:22px}
  .signs div{border-top:1px dashed #94a3b8;padding-top:6px;text-align:center;font-size:12px;color:#475569;min-height:70px}
  .foot{margin-top:22px;padding-top:8px;border-top:1px solid #e5e9f0;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:11px;color:#64748b}
  @page{size:A4;margin:11mm}
  @media print{
    body{background:#fff;font-size:11.5px;line-height:1.45}
    .page{box-shadow:none;max-width:none}.page.brk{margin-top:0}
    .band,table.grid th,table.kv th,.tag{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    tr{break-inside:avoid}
    .band{display:grid;grid-template-columns:auto 1fr auto;grid-template-areas:"logos title meta" "logos stamp meta";align-items:center;column-gap:14px;padding:10px 16px}
    .band .top{display:contents}.band .logos{grid-area:logos}.band .meta{grid-area:meta;font-size:11px}
    .band .logos img{height:28px}.band h1{grid-area:title;margin:0;font-size:17px}.stamp{grid-area:stamp;justify-self:start;margin-top:3px;font-size:10.5px;padding:2px 10px}
    .body{padding:0 4px}
    h2{font-size:13px;margin:9px 0 4px;padding-bottom:2px}
    table.kv th{width:120px;padding:3px 7px}
    table.kv td,table.grid td{padding:3px 7px}
    table.grid th{padding:3px 7px;font-size:11px}
    table.grid td{font-size:11px}
    .terms{margin-top:8px;padding:5px 10px;font-size:10.5px}
    .signs{margin-top:28px;gap:10px}.signs div{min-height:50px;font-size:11px}
    .foot{margin-top:10px;padding-top:5px}
    .thumbs img{width:170px;height:128px}
  }
`;

module.exports = { renderBorrowingDocument, STATUS_AR };
