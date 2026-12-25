import { toast } from 'react-toastify';

// ملصق قصة النجاح — an A4 poster in the platform's identity (navy, red,
// green; Readex Pro) for a project the manager approved as a success story:
// its title, owner, story, key facts and the project's photos (the images
// the employee attached to the delivery and the steps). Opens in a new
// window with a print / save-as-PDF button.

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (d) => (d ? new Date(d).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { year: 'numeric', month: 'long', day: 'numeric' }) : '');
const days = (n) => (n === 1 ? 'يوم واحد' : n === 2 ? 'يومان' : n >= 3 && n <= 10 ? `${n} أيام` : `${n} يومًا`);
const TYPES = { funding: 'دعم مالي', tech: 'دعم تقني', materials: 'مواد وأجهزة', mentorship: 'توجيه واستشارة', other: 'دعم مخصص' };
const fullName = (r) => `${r.firstName || ''}${r.lastName ? ` ${r.lastName}` : ''}`.trim();

const toDataUrl = (blob) => new Promise((resolve) => {
  const fr = new FileReader();
  fr.onload = () => resolve(fr.result);
  fr.onerror = () => resolve(null);
  fr.readAsDataURL(blob);
});

// The project's photos: the delivery's first, then the steps' (newest first).
const photosOf = (entries) => {
  const list = [];
  const push = (e) => (e.files || []).forEach(f => { if (/^image\//.test(f.mime || '') && list.length < 4) list.push(f); });
  (entries || []).filter(e => e.kind === 'result').forEach(push);
  (entries || []).filter(e => e.kind === 'step').slice().reverse().forEach(push);
  return list;
};

const shell = (body, title) => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Readex+Pro:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
:root { --navy: #2A4F7C; --navy-d: #1B3556; --red: #EE2329; --green: #28B070; --ink: #14223A; --muted: #5B6B82; --paper: #F6F8FB; }
html, body { margin: 0; background: #E6EBF2; font-family: 'Readex Pro', 'Segoe UI', Tahoma, sans-serif; color: var(--ink); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.bar { position: sticky; top: 0; z-index: 5; display: flex; gap: 10px; justify-content: center; align-items: center; padding: 10px; background: var(--navy-d); color: #fff; font-size: 14px; }
.bar button { font: inherit; font-weight: 600; border: 0; border-radius: 999px; padding: 8px 18px; cursor: pointer; background: var(--red); color: #fff; }
.bar button.ghost { background: transparent; border: 1px solid rgba(255,255,255,.5); }
.poster { position: relative; width: 210mm; height: 297mm; margin: 16px auto; background: #fff; overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 10px 40px rgba(20,34,58,.18); }
.band { display: flex; align-items: center; gap: 12px; padding: 12mm 14mm 6mm; }
.band img { height: 15mm; width: auto; }
.band .org b { display: block; font-size: 16px; color: var(--navy); }
.band .org small { color: var(--muted); font-size: 11px; letter-spacing: .4px; }
.tag { margin-inline-start: auto; display: inline-flex; align-items: center; gap: 6px; padding: 7px 16px; border-radius: 999px; background: var(--green); color: #fff; font-weight: 700; font-size: 14px; }
.hero { position: relative; margin: 0 14mm; height: 92mm; border-radius: 7mm; overflow: hidden; background: linear-gradient(135deg, var(--navy) 0%, var(--navy-d) 60%, #0E1F36 100%); }
.hero img { width: 100%; height: 100%; object-fit: cover; display: block; }
.hero.empty::before { content: ''; position: absolute; inset: 0; background:
  radial-gradient(circle at 18% 30%, rgba(238,35,41,.55) 0 14mm, transparent 14.2mm),
  radial-gradient(circle at 78% 72%, rgba(40,176,112,.55) 0 20mm, transparent 20.2mm),
  repeating-linear-gradient(45deg, rgba(255,255,255,.05) 0 2px, transparent 2px 14px); }
.hero .trophy { position: absolute; inset: 0; display: grid; place-items: center; font-size: 34mm; }
.hero .stripe { position: absolute; inset-inline-start: 0; bottom: 0; width: 38%; height: 3mm; background: var(--red); }
.title { padding: 7mm 14mm 0; }
.kicker { display: inline-block; font-size: 12px; font-weight: 600; color: var(--red); letter-spacing: .3px; margin-bottom: 2mm; }
h1 { margin: 0; font-size: 30px; line-height: 1.35; color: var(--navy-d); font-weight: 700; }
.who { margin: 2.5mm 0 0; font-size: 14px; color: var(--muted); }
.who b { color: var(--ink); }
.facts { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; padding: 6mm 14mm 0; }
.fact { padding: 3.5mm 4mm; border-radius: 4mm; background: var(--paper); border-top: 1.2mm solid var(--navy); }
.fact:nth-child(2) { border-top-color: var(--red); } .fact:nth-child(3) { border-top-color: var(--green); } .fact:nth-child(4) { border-top-color: #F2A900; }
.fact small { display: block; font-size: 10.5px; color: var(--muted); }
.fact b { display: block; font-size: 14px; margin-top: 1mm; line-height: 1.45; }
.story { flex: 1; padding: 6mm 14mm 0; font-size: var(--story-size, 14px); line-height: 1.95; color: #24324A; white-space: pre-wrap; overflow: hidden; }
.awards { margin: 4mm 14mm 0; padding: 3.5mm 5mm; border-radius: 4mm; background: #FFF6DB; color: #6B4E00; font-size: 13px; line-height: 1.7; }
.awards b { color: #4A3600; }
.gallery { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; padding: 5mm 14mm 0; }
.gallery img { width: 100%; height: 30mm; object-fit: cover; border-radius: 3mm; display: block; }
.foot { margin-top: 6mm; display: flex; flex-wrap: wrap; gap: 2mm 8mm; align-items: center; padding: 5mm 14mm; background: var(--navy-d); color: rgba(255,255,255,.85); font-size: 11px; }
.foot .no { margin-inline-start: auto; font-family: ui-monospace, Consolas, monospace; direction: ltr; color: #fff; }
.loading { display: grid; place-items: center; height: 80vh; font-size: 16px; color: var(--muted); }
@media print { html, body { background: #fff; } .bar { display: none; } .poster { margin: 0; box-shadow: none; } }
</style></head><body>${body}</body></html>`;

/**
 * Open the success-story poster.
 * @param api       the axios instance (the files need the manager's / employee's token)
 * @param r         the project (followUp row with success* fields)
 * @param entries   its follow-up entries (for the photos and the step count), or
 *                  an async function that loads them
 * @param fileUrl   (fileId) => API path of an entry file
 */
export const openSuccessPoster = async (api, r, entries, fileUrl) => {
  // Opened at once (inside the click) so the browser does not block it.
  const w = window.open('', '_blank');
  if (!w) { toast.error('اسمح بالنوافذ المنبثقة لعرض الملصق'); return; }
  w.document.write(shell('<div class="loading">جارٍ تجهيز ملصق قصة النجاح…</div>', r.successTitle));
  w.document.close();

  if (typeof entries === 'function') entries = await entries();
  const photos = await Promise.all(photosOf(entries).map(f =>
    api.get(fileUrl(f.fileId), { responseType: 'blob' }).then(({ data }) => toDataUrl(data)).catch(() => null)));
  const imgs = photos.filter(Boolean);
  const logo = await fetch('/logo.png').then(x => (x.ok ? x.blob() : null)).then(b => (b ? toDataUrl(b) : null)).catch(() => null);

  const plan = r.followPlan || null;
  const span = plan?.durationDays
    || (r.followAssignedAt && r.followCompletedAt ? Math.max(1, Math.round((new Date(r.followCompletedAt) - new Date(r.followAssignedAt)) / 864e5)) : 0);
  const steps = (entries || []).filter(e => e.kind === 'step').length || (plan?.steps || []).length;
  const types = (Array.isArray(r.supportTypes) ? r.supportTypes : []).map(t => TYPES[t] || t).join('، ') || 'دعم تنفيذ';
  const award = (r.followAwards || '').split('\n').map(s => s.trim()).find(Boolean);
  const room = imgs.length > 1 ? 620 : imgs.length ? 820 : 1100;
  let story = String(r.successStory || '').trim();
  if (story.length > room) story = `${story.slice(0, room).replace(/\s+\S*$/, '')}…`;
  const size = story.length > 650 ? '12.5px' : story.length > 420 ? '13.5px' : '15px';

  const body = `
  <div class="bar"><span>ملصق قصة النجاح — A4</span><button onclick="window.print()">🖨️ طباعة / حفظ PDF</button><button class="ghost" onclick="window.close()">إغلاق</button></div>
  <article class="poster">
    <header class="band">
      ${logo ? `<img src="${logo}" alt="">` : ''}
      <div class="org"><b>فاب لاب الأحساء</b><small>FAB LAB AL-AHSA</small></div>
      <span class="tag">🏆 قصة نجاح</span>
    </header>
    <div class="hero ${imgs[0] ? '' : 'empty'}">${imgs[0] ? `<img src="${imgs[0]}" alt="">` : '<div class="trophy">🏆</div>'}<span class="stripe"></span></div>
    <section class="title">
      <span class="kicker">من مشاريع دعم تنفيذ المشاريع في فاب لاب الأحساء</span>
      <h1>${esc(r.successTitle)}</h1>
      <p class="who">صاحب المشروع: <b>${esc(fullName(r))}</b>${r.projectTitle && r.projectTitle !== r.successTitle ? ` — «${esc(r.projectTitle)}»` : ''}${r.city ? ` · ${esc(r.city)}` : ''}</p>
    </section>
    <section class="facts">
      <div class="fact"><small>مدة التنفيذ</small><b>${span ? days(span) : '—'}</b></div>
      <div class="fact"><small>خطوات التنفيذ</small><b>${steps || '—'}</b></div>
      <div class="fact"><small>نوع الدعم</small><b>${esc(types)}</b></div>
      <div class="fact"><small>${award ? 'الإنجاز' : 'النتيجة'}</small><b>${esc(award ? award.slice(0, 60) : 'مشروع منفّذ بنجاح')}</b></div>
    </section>
    <section class="story" style="--story-size:${size}">${esc(story)}</section>
    ${r.followAwards && (r.followAwards.trim().length > 60 || r.followAwards.includes('\n')) ? `<div class="awards"><b>الجوائز والإنجازات: </b>${esc(r.followAwards.trim().replace(/\n+/g, ' · ').slice(0, 260))}</div>` : ''}
    ${imgs.length > 1 ? `<section class="gallery">${imgs.slice(1, 4).map(src => `<img src="${src}" alt="">`).join('')}</section>` : ''}
    <footer class="foot">
      <span>تابعه: ${esc(r.followEmployeeName || '—')}</span>
      <span>اعتمدها: ${esc(r.successBy || '—')} · ${esc(fmt(r.successAt))}</span>
      <span class="no">${esc(r.number || '')}</span>
    </footer>
  </article>`;
  try {
    w.document.open();
    w.document.write(shell(body, r.successTitle));
    w.document.close();
  } catch { toast.error('أُغلقت نافذة الملصق قبل تجهيزه'); }
};
