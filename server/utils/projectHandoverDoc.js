// «نموذج استلام مشروع» (PHR-####) — printable (Arabic, RTL, A4).
//
// Page 1 — always, and always ONE page: the beneficiary's personal data,
// the project, the delegate (when someone receives on their behalf), the
// receipt declaration with its acknowledgements, the media consent and the
// signatures (drawn on the screen, or blank lines for a pen).
// Page 2 — only when there is something to show: the delivered items
// («كشف الاستلام»), the notes, what was executed, and the photos.
//
// Also a standalone form (project.kind 'standalone' — no request behind
// it: its subject typed in the form) and a blank one ({ blank: true } —
// empty lines to fill in by hand, page 2 with an empty items table).
const { doc } = require('./projectFileDoc');

const { shell, band, foot, esc, dash, fmtDay } = doc;

const phrNo = (n) => `PHR-${String(n || 0).padStart(4, '0')}`;
const who = (r) => `${r.firstName || ''}${r.lastName ? ' ' + r.lastName : ''}`.trim();
const SUPPORT_AR = { funding: 'دعم مالي', tech: 'دعم فني / تقني', materials: 'مواد وأدوات', mentorship: 'إرشاد وتوجيه', other: 'أخرى' };
const COND = { good: 'سليم ويعمل', new: 'جديد', issue: 'به ملاحظات' };
const ACKS = [
  ['received', 'استلمت المشروع ومكوّناته كاملةً وبحالة سليمة، كما في كشف الاستلام.'],
  ['tested', 'جُرِّب المشروع أمامي ويعمل بالشكل المتفق عليه.'],
  ['trained', 'تلقيت شرحًا لطريقة تشغيله واستخدامه والعناية به.'],
  ['responsibility', 'أتحمّل مسؤولية المحافظة على المشروع واستخدامه فيما نُفِّذ من أجله بعد استلامه.']
];

const STYLES = `<style>
  .ph-lead{margin:12px 0 0;color:#334155}
  .ph-sum{display:flex;flex-wrap:wrap;gap:6px 18px;margin-top:10px;padding:8px 12px;border-radius:8px;background:#f0fdfa;border:1px solid #ccfbf1;color:#115e59;font-size:12.5px}
  .ph-sum b{color:#0f172a}
  .ph-decl{margin-top:4px}
  .ph-decl p{margin:0 0 6px}
  .ph-acks{list-style:none;margin:0;padding:0;display:grid;gap:4px}
  .ph-acks li{display:flex;gap:8px;align-items:flex-start}
  .ph-box{flex:none;width:14px;height:14px;margin-top:3px;border:1.5px solid #0f172a;border-radius:3px;display:grid;place-items:center;font-size:11px;line-height:1;color:#fff}
  .ph-box.on{background:#0f766e;border-color:#0f766e}
  .ph-media{display:flex;flex-wrap:wrap;gap:6px 18px;align-items:center;margin-top:8px;padding-top:6px;border-top:1px dashed #cbd5e1}
  .ph-media span{display:inline-flex;gap:6px;align-items:center}
  .ph-signs{display:grid;grid-template-columns:1.15fr 1.15fr .9fr;gap:12px;margin-top:14px}
  .ph-signs.four{grid-template-columns:1fr 1fr 1fr .8fr;gap:10px}
  .ph-signs.four .ph-stamp{width:84px;height:84px}
  .ph-signs > div{border:1.5px solid #0f172a;border-radius:10px;padding:8px 12px;font-size:12px;color:#334155}
  .ph-signs h3{margin:0 0 6px;font-size:13px;color:#0f172a}
  .ph-signs p{margin:0 0 6px;border-bottom:1px dotted #94a3b8;padding-bottom:2px;min-height:21px}
  .ph-signs p em{font-style:normal;color:#0f172a;font-weight:600}
  .ph-sig{height:66px;border-bottom:1px dotted #94a3b8;margin-bottom:6px;display:flex;align-items:flex-end;justify-content:center}
  .ph-sig img{max-height:62px;max-width:100%}
  .ph-sig small{align-self:flex-start}
  .ph-stamp{height:96px;border:1.5px dashed #cbd5e1;border-radius:50%;width:96px;margin:6px auto 0}
  .ph-digital{margin-top:8px;font-size:11.5px;color:#0f766e}
  .ph-items td.q{text-align:center;white-space:nowrap}
  .ph-photos{margin-top:8px}
  .ph-photos figure{display:inline-block;width:calc(50% - 8px);margin:0 4px 10px;vertical-align:top;break-inside:avoid}
  .ph-photos img{width:100%;height:250px;object-fit:contain;border:1px solid #e5e9f0;border-radius:8px;background:#f8fafc}
  .ph-photos figcaption{font-size:11px;color:#64748b;margin-top:2px}
  .ph-line{display:inline-block;min-width:78%;height:15px;border-bottom:1px dotted #94a3b8;vertical-align:bottom}
  .ph-items.blank td{height:30px}
  .box.ph-blank{min-height:120px}
  @media print{
    .ph-signs,.ph-decl,.ph-sum{break-inside:avoid}
    .ph-sum,.ph-box.on{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .ph-lead{margin-top:6px}
    .ph-signs{margin-top:10px}
    .ph-photos img{height:230px}
  }
</style>`;

// project: the ProjectSupportRequest (+ number) — or an approved product
// shaped like one (kind 'product', see utils/execSource); h: the handover
// (+ number); photos: [{ src, name }] (data URLs).
// handoverPages() → { title, pages } (also appended to a product's file).
const handoverPages = (project, h, { photos = [], blank = false } = {}) => {
  const product = project.kind === 'product';
  // A standalone or blank form: no request behind it.
  const free = blank || project.kind === 'standalone';
  // «المشروع» → «المنتج» in the shared texts.
  const asProduct = product || !!project.asProduct;
  const T = (t) => (asProduct ? String(t).replace(/المشروع/g, 'المنتج').replace(/مشروع/g, 'منتج') : t);
  // An empty field: a line to write on (blank form) or a dash.
  const fill = (v) => (blank ? '<span class="ph-line"></span>' : dash(v));
  const signed = h.status === 'signed';
  const withManager = product || blank || !!h.managerSignature;
  const delegate = h.receiverType === 'delegate';
  const benName = who(project);
  const receiver = delegate ? (h.receiverName || '') : benName;
  const items = Array.isArray(h.items) ? h.items : [];
  const acks = h.acks || {};
  const title = [T('نموذج استلام مشروع'), project.projectTitle || benName].filter(Boolean).join(' — ');
  const formNo = blank ? 'PHR-________' : phrNo(h.handoverNumber);
  const digital = signed && h.signedVia === 'digital';
  const hasPage2 = blank || items.length > 0 || String(h.notes || '').trim() || String(project.followOutcome || '').trim() || photos.length > 0;
  const officer = product ? 'مسؤول القسم' : free ? 'موظف فاب لاب' : 'مسؤول التنفيذ';
  const box = (on) => `<span class="ph-box ${on ? 'on' : ''}">${on ? '✓' : ''}</span>`;
  const sig = (src) => (src ? `<div class="ph-sig"><img src="${src}" alt="التوقيع"></div>` : '<div class="ph-sig"><small>التوقيع:</small></div>');
  const itemsNote = items.length
    ? `${items.length === 1 ? 'بند واحد' : items.length === 2 ? 'بندان' : `${items.length} بنود`}${hasPage2 ? ' — التفاصيل في كشف الاستلام (الصفحة 2)' : ''}`
    : blank ? 'يُعبّأ في كشف الاستلام (الصفحة 2)' : `${T('المشروع')} «${esc(project.projectTitle || '')}»`;

  const p1 = `<div class="page">
  ${STYLES}
  ${band({
    title: T('نموذج استلام مشروع'),
    sub: [project.projectTitle || benName, product ? 'منتجات فاب لاب الأحساء' : free ? 'فاب لاب الأحساء' : 'برنامج دعم تنفيذ المشاريع'].filter(Boolean).join(' — '),
    meta: `<bdi dir="ltr">${esc(formNo)}</bdi><br>${esc(project.number || '')}`,
    stamp: blank ? '' : signed ? `✓ موقّع${digital ? ' إلكترونيًا' : ''} — ${fmtDay(h.signedAt)}${product && !h.managerSignature ? ' · بانتظار توقيع المدير' : ''}` : 'بانتظار توقيع المستلم',
    stampTone: signed ? '' : 'wait'
  })}
  <div class="body">
    <p class="ph-lead">${product ? 'يوثّق هذا النموذج تسليم المنتج المنفَّذ في فاب لاب الأحساء إلى المستفيد، وإقرار المستلم باستلامه، واعتماد المدير للتسليم.' : free ? `يوثّق هذا النموذج تسليم ${T('المشروع')} من فاب لاب الأحساء إلى المستفيد، وإقرار المستلم باستلامه.` : 'يوثّق هذا النموذج تسليم المشروع المنفَّذ بدعم من فاب لاب الأحساء إلى صاحبه، وإقرار المستلم باستلامه.'}</p>

    <h2>بيانات المستفيد <small>${product ? 'مستلم المنتج' : free ? T('مستلم المشروع') : 'صاحب طلب دعم تنفيذ المشروع'}</small></h2>
    <div class="two">
      <table class="kv">
        <tr><th>الاسم</th><td><b>${fill(benName)}</b></td></tr>
        <tr><th>رقم الهوية / الإقامة</th><td class="mono">${fill(project.nationalId)}</td></tr>
        ${product ? `<tr><th>الجهة</th><td>${dash(project.entity)}</td></tr>` : `<tr><th>الجنسية</th><td>${fill(project.nationality)}</td></tr>`}
        ${free ? `<tr><th>الجهة</th><td>${fill(project.entity)}</td></tr>` : ''}
      </table>
      <table class="kv">
        <tr><th>رقم الجوال</th><td class="mono" dir="ltr" style="text-align:right">${fill(project.phoneNumber)}</td></tr>
        <tr><th>البريد الإلكتروني</th><td class="mono">${fill(project.email)}</td></tr>
        <tr><th>المدينة</th><td>${fill(project.city)}</td></tr>
      </table>
    </div>

    ${delegate || blank ? `<h2>بيانات المستلم <small>${blank ? 'إن استلم مفوَّض نيابةً عن المستفيد' : 'مفوَّض بالاستلام نيابةً عن المستفيد'}</small></h2>
    <div class="two">
      <table class="kv">
        <tr><th>الاسم</th><td><b>${fill(h.receiverName)}</b></td></tr>
        <tr><th>رقم الهوية / الإقامة</th><td class="mono">${fill(h.receiverNationalId)}</td></tr>
      </table>
      <table class="kv">
        <tr><th>رقم الجوال</th><td class="mono" dir="ltr" style="text-align:right">${fill(h.receiverPhone)}</td></tr>
        <tr><th>صلته بالمستفيد</th><td>${fill(h.receiverRelation)}</td></tr>
      </table>
    </div>` : ''}

    <h2>${T('بيانات المشروع والاستلام')}</h2>
    <div class="two">
      <table class="kv">
        <tr><th>${T('المشروع')}</th><td><b>${fill(project.projectTitle)}</b></td></tr>
        <tr><th>${free ? 'الرقم المرجعي' : 'رقم الطلب'}</th><td class="mono">${fill(project.number)}</td></tr>
        ${product ? `<tr><th>نوع المنتج</th><td>${dash(project.product?.kind)}</td></tr>` : free ? `<tr><th>الوصف</th><td>${fill(project.description)}</td></tr>` : `<tr><th>نوع الدعم</th><td>${dash((project.supportTypes || []).map(k => SUPPORT_AR[k] || k).join('، '))}</td></tr>`}
      </table>
      <table class="kv">
        <tr><th>تاريخ الاستلام</th><td>${h.handoverDate ? esc(fmtDay(h.handoverDate)) : fill(null)}</td></tr>
        <tr><th>مكان الاستلام</th><td>${fill(h.place)}</td></tr>
        <tr><th>${product ? 'مسؤول القسم (المنفِّذ)' : free ? 'الموظف المسلِّم' : 'مسؤول التنفيذ'}</th><td>${fill(h.employeeName || project.followEmployeeName)}</td></tr>
      </table>
    </div>
    <div class="ph-sum"><span>المسلَّم: <b>${itemsNote}</b></span>${photos.length ? `<span>صور الاستلام: <b>${photos.length}</b></span>` : ''}</div>

    <h2>إقرار الاستلام</h2>
    <div class="ph-decl">
      <p>أقرّ أنا الموقّع أدناه <b>${esc(receiver) || '..............................'}</b>${delegate ? ` — بالنيابة عن المستفيد <b>${esc(benName)}</b>` : blank ? ' — المستفيد أو المفوَّض عنه' : product || free ? ' — المستفيد' : ' — صاحب المشروع'} بما يلي:</p>
      <ul class="ph-acks">${ACKS.map(([k, t]) => `<li>${box(signed && acks[k])}<span>${esc(T(t))}</span></li>`).join('')}</ul>
      <div class="ph-media"><b>${T('استخدام صور المشروع في إعلام فاب لاب الأحساء:')}</b>
        <span>${box(h.mediaConsent === true)} أوافق</span><span>${box(h.mediaConsent === false)} لا أوافق</span></div>
    </div>

    <div class="ph-signs${withManager ? ' four' : ''}">
      <div><h3>المستلم ${delegate ? '(المفوَّض)' : '(المستفيد)'}</h3>
        <p>الاسم: <em>${esc(receiver)}</em></p>
        ${sig(h.beneficiarySignature)}
        <p>التاريخ: <em>${signed ? esc(fmtDay(h.signedAt)) : ''}</em></p></div>
      <div><h3>المسلِّم (${officer})</h3>
        <p>الاسم: <em>${esc(h.employeeName || project.followEmployeeName || '')}</em></p>
        ${sig(h.delivererSignature)}
        <p>التاريخ: <em>${signed ? esc(fmtDay(h.signedAt)) : ''}</em></p></div>
      ${withManager ? `<div><h3>المدير (اعتماد التسليم)</h3>
        <p>الاسم: <em>${esc(h.managerSignedBy || '')}</em></p>
        ${sig(h.managerSignature)}
        <p>التاريخ: <em>${h.managerSignedAt ? esc(fmtDay(h.managerSignedAt)) : ''}</em></p></div>` : ''}
      <div><h3>ختم فاب لاب الأحساء</h3><div class="ph-stamp"></div></div>
    </div>
    ${digital ? `<p class="ph-digital">✓ وُقّع هذا النموذج إلكترونيًا على منصة فاب لاب الأحساء بتاريخ ${esc(fmtDay(h.signedAt))}${h.managerSignature ? ` واعتمده المدير ${esc(h.managerSignedBy || '')} بتاريخ ${esc(fmtDay(h.managerSignedAt))}` : ''} — ${esc(formNo)}.</p>` : ''}
    ${foot(title)}
  </div>
</div>`;

  if (!hasPage2) return { title, pages: [p1] };

  const rows = blank
    ? Array.from({ length: 12 }, (_, i) => `<tr><td class="c">${i + 1}</td><td></td><td></td><td></td><td></td></tr>`).join('')
    : items.map((it, i) => `<tr><td class="c">${i + 1}</td><td><b>${esc(it.name)}</b></td><td class="q">${esc(it.qty || 1)}</td><td>${esc(COND[it.condition] || COND.good)}</td><td>${dash(it.notes)}</td></tr>`).join('');
  const p2 = `<div class="page">
  ${band({ title: 'كشف الاستلام والمرفقات', sub: project.projectTitle || benName, meta: `<bdi dir="ltr">${esc(formNo)}</bdi><br>${esc(project.number || '')}` })}
  <div class="body">
    ${items.length || blank ? `<h2>كشف الاستلام <small>ما سُلِّم للمستفيد وحالته عند الاستلام${blank ? ` (${Object.values(COND).join(' / ')})` : ''}</small></h2>
    <table class="grid ph-items${blank ? ' blank' : ''}">
      <thead><tr><th>#</th><th>البند / المكوّن</th><th>الكمية</th><th>الحالة عند الاستلام</th><th>ملاحظات</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>` : ''}
    ${blank ? '<h2>ملاحظات الاستلام</h2><div class="box ph-blank"></div>' : String(h.notes || '').trim() ? `<h2>ملاحظات الاستلام</h2><div class="box">${dash(h.notes)}</div>` : ''}
    ${String(project.followOutcome || '').trim() ? `<h2>${T('ما نُفِّذ في المشروع')}</h2><div class="box">${dash(String(project.followOutcome).slice(0, 1500))}</div>` : ''}
    ${photos.length ? `<h2>صور الاستلام <small>${photos.length}</small></h2>
    <div class="ph-photos">${photos.map(p => `<figure><img src="${p.src}" alt=""><figcaption>${esc(p.name || '')}</figcaption></figure>`).join('')}</div>` : ''}
    ${foot(title)}
  </div>
</div>`;
  return { title, pages: [p1, p2] };
};
const renderHandover = (project, h, opts) => { const x = handoverPages(project, h, opts); return shell(x.title, x.pages); };

module.exports = { renderHandover, handoverPages, phrNo, COND, ACKS };
