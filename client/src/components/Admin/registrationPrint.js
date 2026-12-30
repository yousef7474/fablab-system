// نموذج طلب حجز موعد / استشارة — the printed registration form (design 2,
// chosen by the management): a dark band with both logos, the appointment
// in cards, the applicant and the request, the decision with its reason
// (accepted / rejected / pending / on hold), what to do next, signatures.
// Shared by the admin dashboard and the section's employee. Opens a print
// window; the content is scaled to stay on one A4 page when it can, and
// runs onto a second page rather than being cut when it can't.

// Quick reasons offered when accepting (the text stays editable).
export const APPROVAL_REASONS = [
  'الطلب مكتمل البيانات والموعد متاح في جدول القسم',
  'الطلب ضمن نطاق خدمات القسم والأجهزة متاحة في الموعد',
  'المشروع يتوافق مع أهداف فاب لاب الأحساء',
  'تتوفر الخامات والمتطلبات اللازمة لتنفيذ الطلب'
];

const SECTION_AR = {
  'Electronics and Programming': 'الإلكترونيات والبرمجة',
  'CNC Laser': 'الليزر CNC',
  'CNC Wood': 'الخشب CNC',
  'CNC Metal': 'المعادن CNC',
  '3D': 'الطباعة ثلاثية الأبعاد',
  'Robotic and AI': 'الروبوتات والذكاء الاصطناعي',
  "Kid's Club": 'نادي الأطفال',
  'Vinyl Cutting': 'قطع الفينيل',
  'UV Printing and Sticker Making': 'طباعة UV والملصقات'
};
const SERVICE_AR = {
  'In-person consultation': 'استشارة حضورية',
  'Online consultation': 'استشارة عن بعد',
  'Machine/Device reservation': 'حجز جهاز / آلة',
  'Personal workspace': 'مساحة عمل شخصية',
  'Support in project implementation': 'دعم في تنفيذ المشروع',
  'FABLAB Visit': 'زيارة فاب لاب',
  Volunteering: 'تطوع',
  '3D printing': 'طباعة ثلاثية الأبعاد',
  'Laser cutting': 'قص بالليزر',
  Other: 'أخرى'
};
const APPLICANT_AR = { Beneficiary: 'مستفيد', Visitor: 'زائر', Volunteer: 'متطوع', Talented: 'موهوب', Entity: 'جهة', 'FABLAB Visit': 'زيارة فاب لاب' };
const SERVICE_TYPE_AR = {
  'From official partners': 'عبر الشركاء الرسميين',
  Free: 'مجانية',
  'Partial Financial compensation': 'تعويض مالي جزئي',
  'Full Financial compensation': 'تعويض مالي كامل'
};
const SEX_AR = { male: 'ذكر', female: 'أنثى' };
// Nationality is typed freely (mostly in Arabic); common English spellings.
const NAT_AR = { saudi: 'سعودي', 'saudi arabia': 'سعودي', 'saudi arabian': 'سعودي', ksa: 'سعودي', 'non-saudi': 'غير سعودي' };
const nat = (v) => (v ? NAT_AR[String(v).trim().toLowerCase()] || v : '—');
const AUTO_REASON = 'قبلته المنصة تلقائيًا لانقضاء مهلة المراجعة (3 أيام) دون قرار من القسم.';

const L = 'ar-SA-u-ca-gregory-nu-latn';
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const day = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00+03:00`).toLocaleDateString(L, { timeZone: 'Asia/Riyadh', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '');
const at = (d) => (d ? new Date(d).toLocaleString(L, { timeZone: 'Asia/Riyadh', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const time = (t) => {
  if (!t) return '';
  const [h, m] = String(t).split(':').map(Number);
  if (Number.isNaN(h)) return String(t);
  return `${String(((h + 11) % 12) + 1).padStart(2, '0')}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`;
};
const minutes = (n) => `${n} ${n >= 3 && n <= 10 ? 'دقائق' : 'دقيقة'}`;

const nameOf = (u = {}) => [u.firstName, u.lastName].filter(Boolean).join(' ') || u.name || u.entityName || '—';

// Everything the form shows, from the registration row (+ its user).
const shape = (r) => {
  const u = r.user || {};
  const services = Array.isArray(r.requiredServices) ? r.requiredServices : [];
  const online = services.includes('Online consultation');
  const servicesAr = services.map(s => (s === 'Other' && r.otherServiceDetails ? `أخرى: ${r.otherServiceDetails}` : SERVICE_AR[s] || s));
  const section = SECTION_AR[r.fablabSection] || r.fablabSection || '—';
  const startDay = r.appointmentDate || r.visitDate || r.startDate;
  const date = r.startDate && r.endDate && String(r.startDate).slice(0, 10) !== String(r.endDate).slice(0, 10)
    ? `${day(r.startDate)} — ${day(r.endDate)}` : day(startDay);
  const from = r.appointmentTime || r.visitStartTime || r.startTime;
  const to = r.visitEndTime || r.endTime;
  const duration = r.appointmentDuration ? minutes(r.appointmentDuration) : (from && to ? `${time(from)} – ${time(to)}` : '—');
  const place = online ? 'اجتماع أونلاين عبر المنصة' : services.includes('FABLAB Visit') ? 'فاب لاب الأحساء — زيارة' : `فاب لاب الأحساء — ${section}`;

  const status = ['approved', 'rejected', 'on-hold'].includes(r.status) ? r.status : 'pending';
  const by = r.decidedBy || r.approvedBy || '';
  const when = at(r.decidedAt || r.approvedAt);
  let decision;
  if (status === 'approved') {
    decision = {
      icon: '✓', title: 'قرار القبول', label: 'سبب القبول', pill: '✓ تم قبول الطلب',
      reason: r.approvalReason || (r.autoAccepted ? AUTO_REASON : '') || r.adminNotes || 'لم يُسجَّل سبب عند القبول.',
      note: r.approvalReason && r.adminNotes ? r.adminNotes : ''
    };
  } else if (status === 'rejected') {
    decision = { icon: '✗', title: 'قرار الرفض', label: 'سبب الرفض', pill: '✗ تم رفض الطلب', reason: r.rejectionReason || 'لم يُسجَّل سبب للرفض.', note: '' };
  } else if (status === 'on-hold') {
    decision = { icon: '‖', title: 'الطلب معلّق', label: 'الحالة', pill: '‖ الطلب معلّق', reason: r.adminNotes || 'الطلب معلّق مؤقتًا لدى القسم المختص.', note: '' };
  } else {
    decision = { icon: '…', title: 'بانتظار القرار', label: 'الحالة', pill: '… قيد المراجعة', reason: 'الطلب قيد المراجعة لدى القسم المختص، ولم يُتخذ فيه قرار بعد.', note: '' };
  }

  const guide = status === 'approved' ? {
    title: 'إرشادات قبل الموعد',
    items: online ? [
      'يصلك رابط الاجتماع على بريدك الإلكتروني، ويظهر في حسابك على المنصة.',
      'الدخول قبل الموعد بخمس دقائق والتأكد من عمل الصوت والكاميرا.',
      'تجهيز الملفات أو الأسئلة التي تريد مناقشتها.',
      'للاعتذار أو تغيير الموعد يُرجى التواصل قبل 24 ساعة على الأقل.'
    ] : [
      'الحضور قبل الموعد بعشر دقائق، وإبراز الهوية عند الاستقبال.',
      'إحضار ملفات المشروع وخاماته الخاصة إن وُجدت.',
      'الالتزام بتعليمات السلامة وارتداء أدوات الحماية داخل الأقسام.',
      'للاعتذار أو تغيير الموعد يُرجى التواصل قبل 24 ساعة على الأقل.'
    ]
  } : status === 'rejected' ? {
    title: 'الخطوات التالية',
    items: [
      'يمكن تقديم طلب جديد عبر منصة فاب لاب الأحساء بعد معالجة سبب الرفض.',
      'للاستفسار عن القرار يُرجى التواصل مع القسم المختص بذكر رقم الطلب.',
      'تُحفظ بيانات الطلب في حسابك على المنصة للرجوع إليها.'
    ]
  } : null;

  return {
    regId: r.registrationId, userId: r.userId, servicesAr, section, date: date || '—', time: time(from) || '—', duration, place,
    applicant: {
      name: nameOf(u), type: APPLICANT_AR[u.applicationType] || u.applicationType || '—', nationality: nat(u.nationality),
      sex: SEX_AR[String(u.sex || '').toLowerCase()] || '', org: u.currentJob || u.entityName || '—', phone: u.phoneNumber || '—', email: u.email || '—'
    },
    serviceType: SERVICE_TYPE_AR[r.serviceType] || r.serviceType || '—',
    submitted: at(r.createdAt) || '—',
    details: r.serviceDetails || '',
    volunteer: u.applicationType === 'Volunteer' && (r.volunteerSection || r.volunteerSkills) ? { section: r.volunteerSection, skills: r.volunteerSkills } : null,
    commitment: r.commitmentName || nameOf(u),
    status, decision, by: r.autoAccepted ? '' : by, byShown: by, when, guide
  };
};

const CSS = `@page{size:A4;margin:0}*{box-sizing:border-box;margin:0;padding:0}html,body{background:#fff}
body{font-family:'IBM Plex Sans Arabic','Segoe UI',Tahoma,sans-serif;color:#1e293b;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.mono{font-family:'JetBrains Mono',monospace;direction:ltr;unicode-bidi:isolate}
.page{width:210mm;min-height:296mm;display:flex;flex-direction:column;margin:0 auto}
#a4{position:fixed;top:0;right:0;width:0;height:296mm;visibility:hidden;pointer-events:none}
.band{background:linear-gradient(135deg,#0f1b33,#1f3c73 60%,#0f766e);color:#fff;padding:9mm 12mm 8mm;position:relative}
.top{display:flex;justify-content:space-between;align-items:flex-start}
.logos{display:flex;gap:12px;background:#fff;border-radius:14px;padding:8px 16px;align-items:center}.logos img{height:66px}.logos img.wide{height:56px}
.ids{display:flex;flex-direction:column;gap:4px;font-size:10.5px;opacity:.9;text-align:left}.ids b{font-size:12px;margin-inline-start:6px}
h1{font-size:28px;font-weight:700;margin-top:12px}.band p{font-size:12px;opacity:.85;margin-top:2px;max-width:70%}
.pill{position:absolute;left:12mm;bottom:8mm;font-size:13px;font-weight:700;padding:6px 16px;border-radius:999px;background:#fff}
.pill.approved{color:#15803d}.pill.rejected{color:#b91c1c}.pill.pending,.pill.on-hold{color:#475569}
.body{padding:6mm 10mm 4mm;zoom:1.2}
.kpis{display:grid;grid-template-columns:1.2fr .8fr .8fr 1.4fr;gap:8px}
.kpis div{border:1px solid #e2e8f0;border-radius:10px;padding:8px 10px;background:#f8fafc}.kpis span{display:block;font-size:10px;color:#64748b}.kpis b{font-size:13px;color:#0f172a}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px}
section{border:1px solid #e2e8f0;border-radius:12px;padding:9px 12px 4px;display:flex;flex-wrap:wrap;gap:0 10px;align-content:flex-start}
h2{width:100%;font-size:13px;color:#1f3c73;border-bottom:2px solid #e02529;padding-bottom:4px;margin-bottom:5px}
.f{width:calc(50% - 5px);padding:4px 0 6px}.f.w{width:100%}.f span{display:block;font-size:9.5px;color:#64748b}.f b{font-size:11.5px;font-weight:600;line-height:1.55;white-space:pre-line;overflow-wrap:anywhere}
.decision{display:flex;gap:12px;margin-top:10px;border-radius:14px;padding:12px 14px;border:1.5px solid;break-inside:avoid}
.decision.approved{background:#f0fdf4;border-color:#86efac}.decision.rejected{background:#fef2f2;border-color:#fca5a5}.decision.pending,.decision.on-hold{background:#f8fafc;border-color:#cbd5e1}
.ic{flex:none;width:46px;height:46px;border-radius:50%;display:grid;place-items:center;color:#fff;font-size:24px;font-weight:700}
.approved .ic{background:#16a34a}.rejected .ic{background:#dc2626}.pending .ic,.on-hold .ic{background:#64748b}
h3{font-size:14.5px}h3 small{font-size:10px;color:#64748b;font-weight:500;margin-inline-start:8px}
.lbl{display:inline-block;margin-top:5px;font-size:10px;font-weight:700;padding:1px 8px;border-radius:999px;background:#fff}
.approved .lbl{color:#15803d}.rejected .lbl{color:#b91c1c}.pending .lbl,.on-hold .lbl{color:#475569}
.tx p{font-size:12px;line-height:1.75;margin-top:3px;white-space:pre-line}.tx .note{font-size:11px;color:#334155}
.guide{margin-top:10px;border:1px solid #e2e8f0;border-radius:12px;padding:8px 14px;background:#f8fafc;break-inside:avoid}.guide h4{font-size:12.5px;color:#1f3c73;margin-bottom:3px}
.guide ul{list-style:none;display:grid;grid-template-columns:1fr 1fr;gap:3px 16px}.guide li{font-size:11px;line-height:1.6;padding-inline-start:14px;position:relative}.guide li:before{content:'●';position:absolute;right:0;color:#e02529;font-size:8px;top:3px}
.sigs{display:grid;grid-template-columns:1fr 1fr .6fr;gap:10px;margin-top:12px;break-inside:avoid}
.sigs div{border:1px dashed #cbd5e1;border-radius:10px;padding:8px 12px 10px;min-height:84px}.sigs span{font-size:11px;font-weight:600;color:#1f3c73}
.sigs i{display:block;border-bottom:1px solid #94a3b8;margin:22px 0 4px}.sigs small{display:block;font-size:9.5px;line-height:1.4;color:#64748b}
.sigs .st{display:grid;place-items:center}.sigs em{width:58px;height:58px;border:1.5px dashed #94a3b8;border-radius:50%;display:grid;place-items:center;font-style:normal;font-size:10px;color:#94a3b8}
footer{margin-top:auto;display:flex;justify-content:space-between;gap:12px;font-size:9px;color:#fff;background:#0f1b33;padding:6px 12mm}
@media screen{body{background:#e2e8f0;padding:16px 0}.page{background:#fff;box-shadow:0 4px 24px rgba(15,23,42,.18)}}
@media print{body{background:#fff;padding:0}.page{box-shadow:none}}`;

// Scale the body so the form stays on one page when it can (never below
// 90%), then print once the fonts and logos have loaded.
const SCRIPT = `(function(){
  function fit(){
    var page=document.querySelector('.page'),body=document.querySelector('.body'),foot=document.querySelector('footer'),a4=document.getElementById('a4').getBoundingClientRect().height;
    var steps=[1.2,1.12,1.05,1,0.95,0.9];
    for(var i=0;i<steps.length;i++){
      body.style.zoom=steps[i];
      var need=body.getBoundingClientRect().bottom-page.getBoundingClientRect().top+foot.getBoundingClientRect().height+8;
      if(need<=a4)break;
    }
  }
  window.addEventListener('load',function(){
    var ready=document.fonts&&document.fonts.ready?document.fonts.ready:Promise.resolve();
    ready.then(function(){fit();setTimeout(function(){window.focus();window.print();},250);});
  });
})();`;

export const registrationFormHtml = (registration, origin = window.location.origin) => {
  const s = shape(registration);
  const a = s.applicant, D = s.decision;
  const f = (k, v, wide) => `<div class="f${wide ? ' w' : ''}"><span>${k}</span><b>${v}</b></div>`;
  const printedAt = new Date().toLocaleString(L, { timeZone: 'Asia/Riyadh', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  return `<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
<title>نموذج طلب حجز موعد — ${esc(s.regId)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=JetBrains+Mono:wght@500;700&display=swap">
<style>${CSS}</style></head><body><div id="a4"></div>
<div class="page">
  <div class="band">
    <div class="top"><div class="logos"><img src="${origin}/fablab.png" alt="فاب لاب الأحساء"><img src="${origin}/found.png" class="wide" alt="مؤسسة عبدالمنعم الراشد الإنسانية"></div><div class="ids"><span>رقم الطلب <b class="mono">${esc(s.regId)}</b></span><span>رقم المستفيد <b class="mono">${esc(s.userId)}</b></span></div></div>
    <h1>طلب حجز موعد / استشارة</h1>
    <p>${esc(s.servicesAr.join(' · ') || '—')} — ${esc(s.section)}</p>
    <div class="pill ${s.status}">${D.pill}</div>
  </div>
  <div class="body">
    <div class="kpis">
      <div><span>📅 تاريخ الموعد</span><b>${esc(s.date)}</b></div>
      <div><span>🕘 الوقت</span><b>${esc(s.time)}</b></div>
      <div><span>⏱ المدة</span><b>${esc(s.duration)}</b></div>
      <div><span>📍 المكان</span><b>${esc(s.place)}</b></div>
    </div>
    <div class="cols">
      <section><h2>بيانات المتقدم</h2>${f('الاسم', esc(a.name), 1)}${f('نوع المتقدم', esc(a.type))}${f(a.sex ? 'الجنسية / الجنس' : 'الجنسية', esc(a.sex ? `${a.nationality} · ${a.sex}` : a.nationality))}${f('الجوال', `<span class="mono">${esc(a.phone)}</span>`)}${f('الجهة / العمل', esc(a.org))}${f('البريد الإلكتروني', `<span class="mono">${esc(a.email)}</span>`, 1)}</section>
      <section><h2>بيانات الطلب</h2>${f('القسم', esc(s.section))}${f('نوع الخدمة', esc(s.serviceType))}${f('الخدمات', esc(s.servicesAr.join('، ') || '—'), 1)}${f('تاريخ التقديم', esc(s.submitted), 1)}${s.volunteer ? `${f('مجال التطوع', esc(s.volunteer.section || '—'), 1)}${f('المهارات والخبرات', esc(s.volunteer.skills || '—'), 1)}` : ''}${f('وصف الطلب', esc(s.details || '—'), 1)}</section>
    </div>
    <div class="decision ${s.status}">
      <div class="ic">${D.icon}</div>
      <div class="tx"><h3>${D.title}${s.byShown || s.when ? ` <small>${esc([s.byShown, s.when].filter(Boolean).join(' · '))}</small>` : ''}</h3>
      <span class="lbl">${D.label}</span><p>${esc(D.reason)}</p>${D.note ? `<p class="note"><b>ملاحظة للمتقدم:</b> ${esc(D.note)}</p>` : ''}</div>
    </div>
    ${s.guide ? `<div class="guide"><h4>${s.guide.title}</h4><ul>${s.guide.items.map(i => `<li>${i}</li>`).join('')}</ul></div>` : ''}
    <div class="sigs">
      <div><span>توقيع المتقدم</span><i></i><small>${esc(s.commitment)}</small></div>
      <div><span>توقيع مسؤول القسم</span><i></i><small>${esc(s.by)}</small></div>
      <div class="st"><em>الختم</em></div>
    </div>
  </div>
  <footer><span>فاب لاب الأحساء — مركز تنمية الإبداع والابتكار · مؤسسة عبدالمنعم الراشد الإنسانية</span><span>طُبع في ${esc(printedAt)}</span></footer>
</div>
<script>${SCRIPT}</script>
</body></html>`;
};

export const printRegistration = (registration) => {
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.write(registrationFormHtml(registration));
  w.document.close();
  return true;
};
