import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'react-toastify';
import { R, errText, blobErrText, saveBlob, fmtSize, kindOf, listTime } from './chatApi';
import { Avatar, FileCard } from './ChatThread';

// A dialog in the dashboard's theme, outside any transformed parent.
export const Layer = ({ target, theme, title, onClose, children, wide, foot }) => {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(
    <div className="tk ch-layer-root" data-theme={theme} dir="rtl">
      <div className="ch-scrim" onClick={onClose}>
        <div className={`ch-dlg ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
          <header className="ch-dlg-head"><h3>{title}</h3><button type="button" className="ch-ibtn" onClick={onClose} aria-label="إغلاق">✕</button></header>
          <div className="ch-dlg-body">{children}</div>
          {foot && <footer className="ch-dlg-foot">{foot}</footer>}
        </div>
      </div>
    </div>,
    target || document.body
  );
};

// «المدير» / «مسؤول إدارة المشاريع», then the person's sections.
const sectionText = (p, labels) => [p.title, ...(p.sections?.length ? p.sections : p.section ? [p.section] : []).map(s => labels?.[s] || s)].filter(Boolean).join(' · ');

const PeoplePicker = ({ people, picked, onToggle, single, onPick, labels }) => {
  const [q, setQ] = useState('');
  const s = q.trim();
  const shown = people.filter(p => !s || `${p.name} ${sectionText(p, labels)}`.includes(s));
  return (
    <div className="ch-pick">
      <input className="tk-in" placeholder="ابحث بالاسم أو القسم…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus aria-label="بحث عن زميل" />
      <div className="ch-pick-list" role={single ? 'list' : 'group'}>
        {shown.map(p => (single ? (
          <button type="button" key={p.employeeId} className="ch-person" onClick={() => onPick(p)}>
            <Avatar id={p.employeeId} name={p.name} size={36} />
            <span><b>{p.name}</b><small>{sectionText(p, labels) || '—'}</small></span>
          </button>
        ) : (
          <label key={p.employeeId} className={`ch-person ${picked.includes(p.employeeId) ? 'on' : ''}`}>
            <input type="checkbox" checked={picked.includes(p.employeeId)} onChange={() => onToggle(p.employeeId)} />
            <Avatar id={p.employeeId} name={p.name} size={36} />
            <span><b>{p.name}</b><small>{sectionText(p, labels) || '—'}</small></span>
            <i className="ch-check" aria-hidden="true">{picked.includes(p.employeeId) ? '✓' : ''}</i>
          </label>
        )))}
        {!shown.length && <div className="ch-none">لا يوجد زملاء مطابقون</div>}
      </div>
    </div>
  );
};

// «محادثة جديدة»: a private chat with one colleague, or a new group.
export const NewChatDialog = ({ api, target, theme, labels, onClose, onOpened }) => {
  const [mode, setMode] = useState('direct');
  const [people, setPeople] = useState(null);
  const [picked, setPicked] = useState([]);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get(R.people).then(({ data }) => setPeople(data.people || [])).catch(err => { toast.error(errText(err, 'تعذّر تحميل الزملاء')); setPeople([]); }); }, [api]);

  const openDirect = async (p) => {
    setBusy(true);
    try { const { data } = await api.post(R.direct, { employeeId: p.employeeId }); onOpened(data.conversation); } catch (err) { toast.error(errText(err, 'تعذّر فتح المحادثة')); } finally { setBusy(false); }
  };
  const createGroup = async () => {
    if (!title.trim()) { toast.error('اكتب اسم المجموعة'); return; }
    if (!picked.length) { toast.error('اختر عضوًا واحدًا على الأقل'); return; }
    setBusy(true);
    try { const { data } = await api.post(R.group, { title, memberIds: picked }); onOpened(data.conversation); } catch (err) { toast.error(errText(err, 'تعذّر إنشاء المجموعة')); } finally { setBusy(false); }
  };
  const toggle = (id) => setPicked(x => (x.includes(id) ? x.filter(y => y !== id) : [...x, id]));

  return (
    <Layer target={target} theme={theme} title="محادثة جديدة" onClose={onClose}
      foot={mode === 'group' ? (
        <>
          <span className="ch-foot-note">{picked.length ? `${picked.length} عضو + أنت` : 'لم تختر أعضاء بعد'}</span>
          <button type="button" className="tk-btn ghost" onClick={onClose}>إلغاء</button>
          <button type="button" className="tk-btn primary" onClick={createGroup} disabled={busy || !title.trim() || !picked.length}>{busy ? 'جارٍ الإنشاء…' : 'إنشاء المجموعة'}</button>
        </>
      ) : null}>
      <div className="tk-seg ch-seg" role="radiogroup" aria-label="نوع المحادثة">
        <button type="button" role="radio" aria-checked={mode === 'direct'} onClick={() => setMode('direct')}>💬 محادثة خاصة</button>
        <button type="button" role="radio" aria-checked={mode === 'group'} onClick={() => setMode('group')}>👥 مجموعة جديدة</button>
      </div>
      {mode === 'group' && (
        <div className="tk-field">
          <label className="tk-lbl" htmlFor="ch-gt">اسم المجموعة</label>
          <input id="ch-gt" className="tk-in" value={title} maxLength={120} placeholder="مثال: فريق ورشة الروبوتات" onChange={(e) => setTitle(e.target.value)} />
        </div>
      )}
      {people === null ? <div className="ch-none">جارٍ التحميل…</div> : (
        mode === 'direct'
          ? <PeoplePicker people={people} single onPick={openDirect} labels={labels} />
          : <PeoplePicker people={people} picked={picked} onToggle={toggle} labels={labels} />
      )}
    </Layer>
  );
};

// Group members: rename, add, remove, make admin, leave.
export const MembersDialog = ({ api, target, theme, conv, me, labels, onClose, onChanged, onLeft }) => {
  const [title, setTitle] = useState(conv.groupTitle || conv.title);
  const [adding, setAdding] = useState(false);
  const [people, setPeople] = useState([]);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const isAdmin = conv.myRole === 'admin';
  const active = conv.members.filter(m => m.active);
  useEffect(() => { if (adding) api.get(R.people).then(({ data }) => setPeople(data.people || [])).catch(() => {}); }, [api, adding]);
  const candidates = useMemo(() => people.filter(p => !active.some(m => m.employeeId === p.employeeId)), [people, active]);

  const run = async (fn, okText) => {
    setBusy(true);
    try { const r = await fn(); if (okText) toast.success(okText); return r; } catch (err) { toast.error(errText(err, 'تعذّر تنفيذ الإجراء')); return null; } finally { setBusy(false); }
  };
  const rename = () => run(async () => { const { data } = await api.patch(R.conv(conv.id), { title }); onChanged(data.conversation); }, 'حُفظ اسم المجموعة');
  const add = () => run(async () => { const { data } = await api.post(R.members(conv.id), { employeeIds: picked }); onChanged(data.conversation); setAdding(false); setPicked([]); }, 'أُضيف الأعضاء');
  const removeM = (m) => window.confirm(`إزالة ${m.name} من المجموعة؟`) && run(async () => { await api.delete(R.member(conv.id, m.employeeId)); const { data } = await api.get(R.conv(conv.id)); onChanged(data.conversation); }, `أُزيل ${m.name}`);
  const promote = (m) => run(async () => { const { data } = await api.post(R.admin(conv.id, m.employeeId)); onChanged(data.conversation); }, `${m.name} مشرف الآن`);
  const leave = () => window.confirm(`مغادرة «${conv.title}»؟ لن تصلك رسائلها بعد ذلك.`) && run(async () => { await api.delete(R.member(conv.id, me)); onLeft(); }, 'غادرت المجموعة');

  return (
    <Layer target={target} theme={theme} title="أعضاء المجموعة" onClose={onClose}
      foot={adding ? (
        <>
          <button type="button" className="tk-btn ghost" onClick={() => { setAdding(false); setPicked([]); }}>رجوع</button>
          <button type="button" className="tk-btn primary" onClick={add} disabled={busy || !picked.length}>إضافة {picked.length || ''}</button>
        </>
      ) : (
        <>
          <button type="button" className="tk-btn danger" onClick={leave} disabled={busy}>⎋ مغادرة المجموعة</button>
          <span className="ch-foot-note" />
          {isAdmin && <button type="button" className="tk-btn primary" onClick={() => setAdding(true)}>＋ إضافة أعضاء</button>}
        </>
      )}>
      {adding ? (
        <PeoplePicker people={candidates} picked={picked} onToggle={(id) => setPicked(x => (x.includes(id) ? x.filter(y => y !== id) : [...x, id]))} labels={labels} />
      ) : (
        <>
          {isAdmin && (
            <div className="ch-rename">
              <input className="tk-in" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} aria-label="اسم المجموعة" />
              <button type="button" className="tk-btn" onClick={rename} disabled={busy || !title.trim() || title === conv.groupTitle}>حفظ الاسم</button>
            </div>
          )}
          <div className="ch-members">
            {active.map(m => (
              <div key={m.employeeId} className="ch-member">
                <Avatar id={m.employeeId} name={m.name} size={36} />
                <span><b>{m.employeeId === me ? `${m.name} (أنت)` : m.name}</b><small>{sectionText(m, labels) || '—'}</small></span>
                {m.role === 'admin' && <span className="tk-pill red">مشرف</span>}
                {isAdmin && m.employeeId !== me && (
                  <span className="ch-member-act">
                    {m.role !== 'admin' && <button type="button" className="tk-btn sm ghost" onClick={() => promote(m)} disabled={busy}>جعله مشرفًا</button>}
                    <button type="button" className="tk-btn sm ghost" onClick={() => removeM(m)} disabled={busy} aria-label={`إزالة ${m.name}`}>إزالة</button>
                  </span>
                )}
              </div>
            ))}
          </div>
          {!isAdmin && <p className="ch-foot-note">إضافة الأعضاء وإزالتهم وتغيير الاسم لمشرف المجموعة.</p>}
        </>
      )}
    </Layer>
  );
};

const nameFrom = (disp, fallback) => {
  const m = /filename\*=UTF-8''([^;]+)/i.exec(disp || '');
  try { return m ? decodeURIComponent(m[1]) : fallback; } catch { return fallback; }
};

// «تصدير المحادثة»: PDF transcript, or ZIP with the transcript + all files.
export const ExportDialog = ({ api, target, theme, conv, onClose }) => {
  const [format, setFormat] = useState('pdf');
  const [range, setRange] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const params = { format, ...(range === 'custom' ? { from: from || undefined, to: to || undefined } : {}) };
      const res = await api.get(R.exportChat(conv.id), { params, responseType: 'blob', timeout: 0 });
      saveBlob(res.data, nameFrom(res.headers['content-disposition'], `محادثة - ${conv.title}.${format}`));
      toast.success('تم تصدير المحادثة');
      onClose();
    } catch (err) {
      toast.error(await blobErrText(err, 'تعذّر تصدير المحادثة'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Layer target={target} theme={theme} title="تصدير المحادثة" onClose={() => !busy && onClose()}
      foot={(
        <>
          <span className="ch-foot-note">{busy ? 'يُجهَّز الملف… قد يستغرق ذلك قليلًا في المحادثات الطويلة' : ''}</span>
          <button type="button" className="tk-btn ghost" onClick={onClose} disabled={busy}>إلغاء</button>
          <button type="button" className="tk-btn primary" onClick={go} disabled={busy || (range === 'custom' && !from && !to)}>{busy ? 'جارٍ التصدير…' : '⬇ تصدير'}</button>
        </>
      )}>
      <div className="ch-choice">
        <label className={format === 'pdf' ? 'on' : ''}>
          <input type="radio" name="ch-fmt" checked={format === 'pdf'} onChange={() => setFormat('pdf')} />
          <span className="ch-choice-ico">PDF</span>
          <span><b>ملف PDF منسّق</b><small>المحادثة كاملة بالتواريخ والأسماء، مع معاينة الصور وأسماء الملفات.</small></span>
        </label>
        <label className={format === 'zip' ? 'on' : ''}>
          <input type="radio" name="ch-fmt" checked={format === 'zip'} onChange={() => setFormat('zip')} />
          <span className="ch-choice-ico">ZIP</span>
          <span><b>أرشيف كامل (ZIP)</b><small>المحادثة PDF وHTML + كل الملفات المرسلة بأسمائها الأصلية في مجلد «الملفات».</small></span>
        </label>
      </div>
      <div className="tk-field">
        <span className="tk-lbl" id="ch-rng">الفترة</span>
        <div className="tk-seg" role="radiogroup" aria-labelledby="ch-rng">
          <button type="button" role="radio" aria-checked={range === 'all'} onClick={() => setRange('all')}>كل المحادثة</button>
          <button type="button" role="radio" aria-checked={range === 'custom'} onClick={() => setRange('custom')}>فترة محددة</button>
        </div>
      </div>
      {range === 'custom' && (
        <div className="ch-dates">
          <label className="tk-field"><span className="tk-lbl">من</span><input type="date" className="tk-in" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="tk-field"><span className="tk-lbl">إلى</span><input type="date" className="tk-in" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
      )}
    </Layer>
  );
};

const FILTERS = [
  { key: 'all', label: 'الكل' },
  { key: 'image', label: 'صور', test: (k) => k === 'image' },
  { key: 'pdf', label: 'PDF', test: (k) => k === 'pdf' },
  { key: 'design', label: 'تصميم و3D', test: (k) => k === 'cad' || k === '3d' },
  { key: 'office', label: 'مستندات وعروض', test: (k) => ['doc', 'slides', 'sheet'].includes(k) },
  { key: 'other', label: 'أخرى', test: (k) => !['image', 'pdf', 'cad', '3d', 'doc', 'slides', 'sheet'].includes(k) }
];

// Every file shared in the conversation, to find and download again.
export const FilesDialog = ({ api, target, theme, conv, onClose }) => {
  const [files, setFiles] = useState(null);
  const [f, setF] = useState('all');
  const [q, setQ] = useState('');
  useEffect(() => { api.get(R.files(conv.id)).then(({ data }) => setFiles(data.files || [])).catch(err => { toast.error(errText(err, 'تعذّر تحميل الملفات')); setFiles([]); }); }, [api, conv.id]);
  const flt = FILTERS.find(x => x.key === f);
  const shown = (files || []).filter(m => (!flt.test || flt.test(kindOf(m.file.name).k)) && (!q.trim() || m.file.name.toLowerCase().includes(q.trim().toLowerCase())));
  const total = (files || []).reduce((a, m) => a + (m.file.size || 0), 0);
  return (
    <Layer target={target} theme={theme} title={`الملفات المشتركة — ${conv.title}`} onClose={onClose} wide>
      <div className="ch-files-bar">
        <div className="tk-seg" role="radiogroup" aria-label="نوع الملف">
          {FILTERS.map(x => <button type="button" key={x.key} role="radio" aria-checked={f === x.key} onClick={() => setF(x.key)}>{x.label}</button>)}
        </div>
        <input className="tk-in" placeholder="بحث باسم الملف…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث باسم الملف" />
      </div>
      {files === null ? <div className="ch-none">جارٍ التحميل…</div> : !shown.length ? <div className="ch-none">لا توجد ملفات{f !== 'all' || q ? ' مطابقة' : ' في هذه المحادثة بعد'}</div> : (
        <div className="ch-files">
          {shown.map(m => (
            <div key={m.id} className="ch-files-row">
              <FileCard api={api} file={m.file} />
              <small>{m.senderName || '—'} · {listTime(m.createdAt)}</small>
            </div>
          ))}
        </div>
      )}
      {files?.length > 0 && <p className="ch-foot-note">{files.length} ملف · {fmtSize(total)} — لتنزيلها كلها مرة واحدة استخدم «تصدير ← أرشيف كامل (ZIP)».</p>}
    </Layer>
  );
};
