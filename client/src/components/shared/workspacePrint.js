// Printable sheets for an accepted workspace booking (admin / manager
// boards): the A4 banner put on the workspace, and the members' ID cards
// (QR FL:WSM:<national ID>, scanned at «محطة الحضور»). Each opens a print
// window with its own HTML.
import { RULES } from '../WorkspaceRegistration/workspaceTerms';
import { buildIdCard, printIdCards } from './idCard';

const esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const origin = () => window.location.origin;
const fmtDate = (ymd) => {
  const [y, m, d] = String(ymd || '').split('-').map(Number);
  if (!y) return '';
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};
const fmt12 = (hhmm) => {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  if (Number.isNaN(h)) return hhmm || '';
  const ap = h >= 12 ? 'م' : 'ص';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ap}`;
};
const unitNo = (code) => String(code || '').replace('WS', '');

const FONTS = '<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Readex+Pro:wght@400;500;600;700&display=swap" rel="stylesheet">';

// `win`: a window opened earlier by the click itself (popup blockers stop
// windows opened after an await).
const openPrint = (title, html, win = null) => {
  const w = win || window.open('', '_blank');
  if (!w) return false;
  w.document.open();
  w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${esc(title)}</title>${FONTS}${html}</html>`);
  w.document.close();
  w.focus();
  setTimeout(() => { try { w.print(); } catch (e) { /* the page has its own button */ } }, 700);
  return true;
};

// ---------- A4 banner ----------
export function printWorkspaceBanner(req) {
  const members = Array.isArray(req.members) ? req.members : [];
  const team = members.map((m, i) => `
    <li><span class="n">${i + 1}</span><b>${esc(m.name)}</b>${i === 0 ? '<em>قائد الفريق</em>' : ''}${m.phoneNumber ? `<small dir="ltr">${esc(m.phoneNumber)}</small>` : ''}</li>`).join('');
  const rules = RULES.map((r, i) => `<li><span>${i + 1}</span>${esc(r.ar)}</li>`).join('');
  const css = `<style>
    @page { size: A4; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: 'Readex Pro', Tahoma, sans-serif; color: #0f1b2d; background: #e9edf4; }
    .page { width: 210mm; min-height: 297mm; margin: 0 auto; background: #fff; display: flex; flex-direction: column; }
    .top { position: relative; padding: 14mm 16mm 12mm; color: #fff; background: linear-gradient(150deg, #0b1729, #132846 55%, #1f3d63); overflow: hidden; }
    .top::before { content: ''; position: absolute; width: 90mm; height: 90mm; border-radius: 50%; background: rgba(238,35,41,.35); filter: blur(30mm); top: -40mm; left: -30mm; }
    .brand { position: relative; display: flex; align-items: center; justify-content: space-between; }
    .brand .logos { display: flex; gap: 4mm; }
    .brand .logos span { display: grid; place-items: center; width: 17mm; height: 17mm; border-radius: 5mm; background: #fff; }
    .brand .logos img { max-width: 13mm; max-height: 13mm; }
    .brand p { margin: 0; text-align: left; font-size: 10pt; opacity: .8; line-height: 1.6; }
    .hero { position: relative; display: flex; align-items: center; gap: 8mm; margin-top: 10mm; }
    .unit { display: grid; place-items: center; width: 42mm; height: 42mm; border-radius: 12mm; background: linear-gradient(135deg, #b3121a, #e0262c); box-shadow: 0 6mm 12mm -6mm rgba(238,35,41,.8); }
    .unit small { font-size: 11pt; opacity: .85; margin-top: 4mm; }
    .unit b { font-size: 50pt; line-height: 1; margin-top: -6mm; }
    .hero h1 { margin: 0; font-size: 24pt; }
    .hero p { margin: 2mm 0 0; font-size: 12pt; opacity: .85; }
    .hero .ref { display: inline-block; margin-top: 4mm; padding: 1.5mm 4mm; border-radius: 99px; background: rgba(255,255,255,.12); font-size: 10pt; letter-spacing: .5px; }
    .body { padding: 10mm 16mm 6mm; display: grid; gap: 6mm; flex: 1; }
    .facts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4mm; }
    .fact { padding: 4mm 5mm; border-radius: 5mm; background: #f3f5fa; border: 1px solid #e5e9f1; }
    .fact small { display: block; color: #5f6c82; font-size: 9.5pt; }
    .fact b { display: block; margin-top: 1mm; font-size: 12.5pt; }
    h2 { margin: 0 0 3mm; font-size: 13pt; color: #1f3d63; display: flex; align-items: center; gap: 2mm; }
    h2::before { content: ''; width: 2mm; height: 6mm; border-radius: 2mm; background: #EE2329; }
    .team { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2, 1fr); gap: 3mm; }
    .team li { display: flex; align-items: center; gap: 3mm; padding: 3mm 4mm; border-radius: 4mm; border: 1px solid #e5e9f1; }
    .team .n { display: grid; place-items: center; width: 8mm; height: 8mm; border-radius: 2.5mm; background: #1f3d63; color: #fff; font-size: 10pt; }
    .team b { font-size: 12pt; }
    .team em { font-style: normal; font-size: 9pt; color: #c8161d; background: #fde8e9; padding: .5mm 2.5mm; border-radius: 99px; }
    .team small { margin-inline-start: auto; color: #5f6c82; font-size: 10pt; }
    .rules { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2, 1fr); gap: 2.5mm 5mm; }
    .rules li { display: flex; gap: 2.5mm; font-size: 10.5pt; line-height: 1.6; }
    .rules span { display: grid; place-items: center; flex: none; width: 6mm; height: 6mm; border-radius: 2mm; background: #fde8e9; color: #c8161d; font-size: 9pt; font-weight: 700; }
    .foot { padding: 5mm 16mm; background: #f3f5fa; color: #5f6c82; font-size: 9.5pt; display: flex; justify-content: space-between; }
    .bar { position: fixed; top: 10px; left: 10px; } .bar button { padding: 10px 18px; border: 0; border-radius: 10px; background: #EE2329; color: #fff; font: 600 14px 'Readex Pro'; cursor: pointer; }
    @media print { body { background: #fff; } .bar { display: none; } .page { margin: 0; } }
  </style>`;
  const html = `${css}</head><body>
    <div class="bar"><button onclick="window.print()">طباعة اللوحة</button></div>
    <div class="page">
      <div class="top">
        <div class="brand">
          <div class="logos"><span><img src="${origin()}/fablab.png"></span><span><img src="${origin()}/found.png"></span></div>
          <p>فاب لاب الأحساء<br>مؤسسة عبدالمنعم الراشد الإنسانية</p>
        </div>
        <div class="hero">
          <div class="unit"><small>مساحة العمل</small><b>${esc(unitNo(req.unitCode))}</b></div>
          <div>
            <h1>${esc(req.projectName || 'مساحة عمل')}</h1>
            <p>${esc(req.organization || '')}</p>
            <span class="ref">${esc(req.requestNumber)}</span>
          </div>
        </div>
      </div>
      <div class="body">
        <div class="facts">
          <div class="fact"><small>من</small><b>${esc(fmtDate(req.startDate))}</b></div>
          <div class="fact"><small>إلى</small><b>${esc(fmtDate(req.endDate))}</b></div>
          <div class="fact"><small>الوقت اليومي</small><b>${esc(fmt12(req.startTime))} – ${esc(fmt12(req.endTime))}</b></div>
          <div class="fact"><small>أيام العمل</small><b>الأحد – الخميس</b></div>
          <div class="fact"><small>قائد الفريق</small><b>${esc(members[0]?.name || req.fullName)}</b></div>
          <div class="fact"><small>عدد الأفراد</small><b>${members.length || req.peopleCount}</b></div>
        </div>
        <section><h2>أعضاء الفريق</h2><ul class="team">${team}</ul></section>
        <section><h2>شروط وأحكام استخدام مساحة العمل</h2><ol class="rules">${rules}</ol></section>
      </div>
      <div class="foot"><span>فاب لاب الأحساء — نصنع المستقبل</span><span>${esc(req.requestNumber)}</span></div>
    </div>
  </body>`;
  return openPrint(`لوحة ${req.requestNumber}`, html);
}

// ---------- members' ID cards (4 per A4, shared FABLAB card design) ----------
const dm = (ymd) => { const [y, m, d] = String(ymd || '').split('-'); return y ? { y, md: `${d}/${m}` } : null; };
const shortRange = (from, to) => {
  const a = dm(from), b = dm(to);
  if (!a || !b) return '';
  return a.y === b.y ? `${a.md} – ${b.md}/${b.y}` : `${a.md}/${a.y} – ${b.md}/${b.y}`;
};
const hm = (t) => String(t || '').slice(0, 5);

export function printWorkspaceCards(request, cards, win = null) {
  const time = request.startTime && request.endTime ? `${hm(request.startTime)}–${hm(request.endTime)}` : '';
  const list = (cards || []).map(({ member: m, qrDataUrl }, i) => buildIdCard({
    type: 'workspace',
    roleAr: i === 0 ? 'قائد الفريق' : 'عضو الفريق',
    roleEn: 'Workspace',
    name: m.name,
    memberId: request.requestNumber,
    memberIdLabel: 'رقم الحجز',
    qrSrc: qrDataUrl,
    rows: [
      { label: 'مساحة العمل', value: request.unitCode ? `WS ${unitNo(request.unitCode)}` : '', ltr: true },
      { label: 'الفترة', value: shortRange(request.startDate, request.endDate), ltr: true },
      { label: 'الوقت', value: time, ltr: true },
    ],
    isRTL: true,
  }));
  return !!printIdCards(list, { isRTL: true, title: `بطاقات ${request.requestNumber}`, win });
}
