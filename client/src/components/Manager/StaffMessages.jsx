import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import api from '../../config/api';
import { useHostTheme } from '../TrainingKits/KitParts';
import { FileCard } from '../Chat/ChatThread';
import { MAX_FILE, errText, fmtSize, saveBlob } from '../Chat/chatApi';
import '../TrainingKits/TrainingKits.css';
import '../Chat/Chat.css';
import './ManagerHub.css';

const PRIORITY = [
  { key: 'normal', label: 'ملاحظة', tone: 'cyan' },
  { key: 'important', label: 'مهم', tone: 'amber' },
  { key: 'urgent', label: 'عاجل', tone: 'red' }
];
const R_STATUS = { sent: { label: 'أُرسل', tone: 'mint' }, failed: { label: 'فشل', tone: 'red' }, no_email: { label: 'بلا بريد', tone: 'muted' } };
const MAX_FILES = 10;
const EMAIL_ATTACH = 15 * 1024 * 1024; // up to this total the files also travel inside the e-mail
const downloadFile = async (f) => {
  const { data } = await api.get(`/staff-messages/files/${f.fileId || f.id}`, { responseType: 'blob', timeout: 0 });
  saveBlob(data, f.name);
};
const when = (at) => new Date(at).toLocaleString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/**
 * «مراسلة الموظفين» — the manager writes a note and e-mails it right away
 * to the chosen employees (or all of them); sent notes are listed with
 * who received them.
 */
const StaffMessages = ({ sectionLabels = {} }) => {
  const theme = useHostTheme();
  const [people, setPeople] = useState([]);
  const [mailEnabled, setMailEnabled] = useState(true);
  const [history, setHistory] = useState(null);
  const [open, setOpen] = useState(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ subject: '', body: '', priority: 'normal', toAll: false, ids: [] });
  const set = (patch) => setF(x => ({ ...x, ...patch }));
  // Attachments: uploaded as soon as they are picked.
  const [files, setFiles] = useState([]);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef(null);
  const patchFile = (key, patch) => setFiles(list => list.map(x => (x.key === key ? { ...x, ...patch } : x)));
  const uploading = files.some(x => !x.fileId && !x.error);
  const ready = files.filter(x => x.fileId);
  const total = ready.reduce((a, x) => a + x.size, 0);

  const addFiles = async (list) => {
    const picked = Array.from(list || []);
    if (!picked.length) return;
    const room = MAX_FILES - files.length;
    if (room <= 0) { toast.error(`الحد الأقصى ${MAX_FILES} مرفقات`); return; }
    if (picked.length > room) toast.warn(`أُضيف أول ${room} فقط — الحد الأقصى ${MAX_FILES} مرفقات`);
    const items = picked.slice(0, room).map(file => ({ key: `${Date.now()}-${Math.random()}`, file, name: file.name, size: file.size, progress: 0 }));
    setFiles(x => [...x, ...items]);
    for (const it of items) {
      if (it.size > MAX_FILE) { patchFile(it.key, { error: 'أكبر من 50 MB' }); continue; }
      if (!it.size) { patchFile(it.key, { error: 'ملف فارغ' }); continue; }
      try {
        // eslint-disable-next-line no-await-in-loop
        const { data } = await api.post('/staff-messages/files', it.file, {
          headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(it.name), 'X-File-Type': it.file.type || 'application/octet-stream' },
          timeout: 0,
          onUploadProgress: (e) => { if (e.total) patchFile(it.key, { progress: Math.round((e.loaded / e.total) * 100) }); }
        });
        patchFile(it.key, { fileId: data.file.fileId, file: null, progress: 100 });
      } catch (err) {
        patchFile(it.key, { error: errText(err, 'تعذّر الرفع') });
      }
    }
  };
  const removeFile = (x) => {
    setFiles(list => list.filter(y => y.key !== x.key));
    if (x.fileId) api.delete(`/staff-messages/files/${x.fileId}`).catch(() => {});
  };

  const load = useCallback(async () => {
    try {
      const [{ data: r }, { data: h }] = await Promise.all([api.get('/staff-messages/recipients'), api.get('/staff-messages')]);
      setPeople(r.employees || []);
      setMailEnabled(r.mailEnabled !== false);
      setHistory(h.messages || []);
    } catch (err) {
      toast.error(err?.response?.data?.messageAr || 'تعذّر تحميل الموظفين');
      setHistory([]);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const reachable = people.filter(p => p.hasEmail);
  const ids = f.toAll ? reachable.map(p => p.employeeId) : f.ids;
  const s = q.trim();
  const shown = useMemo(() => people.filter(p => !s || `${p.name} ${sectionLabels[p.section] || p.section || ''} ${p.email || ''}`.includes(s)), [people, s, sectionLabels]);
  const toggle = (id) => set({ toAll: false, ids: ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id] });
  const pickShown = () => set({ toAll: false, ids: [...new Set([...ids, ...shown.filter(p => p.hasEmail).map(p => p.employeeId)])] });

  const send = async () => {
    if (!f.subject.trim()) { toast.error('اكتب عنوان الرسالة'); return; }
    if (!f.body.trim()) { toast.error('اكتب نص الرسالة'); return; }
    if (!ids.length) { toast.error('اختر موظفًا واحدًا على الأقل أو «إرسال للكل»'); return; }
    if (uploading) { toast.error('انتظر حتى يكتمل رفع المرفقات'); return; }
    const att = ready.length ? ` مع ${ready.length} ${ready.length === 1 ? 'مرفق' : 'مرفقات'}` : '';
    if (!window.confirm(`إرسال «${f.subject.trim()}»${att} بالبريد الآن إلى ${f.toAll ? `كل الموظفين (${ids.length})` : `${ids.length} موظف`}؟`)) return;
    setBusy(true);
    try {
      const { data } = await api.post('/staff-messages', {
        subject: f.subject, body: f.body, priority: f.priority, toAll: f.toAll, employeeIds: f.toAll ? undefined : ids,
        fileIds: ready.map(x => x.fileId)
      }, { timeout: 300000 });
      const m = data.message;
      if (m.failedCount) toast.warn(`أُرسلت إلى ${m.sentCount} — تعذّر الإرسال إلى ${m.failedCount}`);
      else toast.success(`أُرسلت الرسالة إلى ${m.sentCount} ${m.sentCount === 1 ? 'موظف' : 'موظفين'}`);
      setF({ subject: '', body: '', priority: 'normal', toAll: false, ids: [] });
      setFiles([]);
      setOpen(m.messageId);
      load();
    } catch (err) {
      toast.error(err?.response?.data?.messageAr || 'تعذّر الإرسال');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tk mh" data-theme={theme} dir="rtl">
      <div className="mh-hero">
        <div>
          <small>بريد فوري</small>
          <h2>مراسلة الموظفين</h2>
          <p>اكتب ملاحظة أو توجيهًا وأرسله فورًا إلى بريد موظف أو أكثر، أو إلى الجميع دفعة واحدة. تُحفظ كل رسالة هنا مع حالة وصولها لكل موظف.</p>
        </div>
      </div>
      {!mailEnabled && (
        <div className="tk-note red" style={{ marginBottom: 14 }}><span className="tk-note-ico">!</span><div><b>إرسال البريد غير مفعّل على الخادم</b>أضف إعدادات SendGrid في ملف البيئة على الخادم لتفعيل الإرسال.</div></div>
      )}

      <div className="mh-msg">
        <section className={`mh-panel mh-compose ${drag ? 'drag' : ''}`}
          onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setDrag(true); } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDrag(false); }}
          onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }}>
          <header><h4><span aria-hidden="true">✉</span>رسالة جديدة</h4></header>
          <div className="mh-panel-body pad">
            <div className="tk-field">
              <span className="tk-lbl" id="sm-pri">النوع</span>
              <div className="tk-seg" role="radiogroup" aria-labelledby="sm-pri">
                {PRIORITY.map(p => (
                  <button type="button" key={p.key} role="radio" aria-checked={f.priority === p.key} onClick={() => set({ priority: p.key })}>{p.label}</button>
                ))}
              </div>
            </div>
            <div className="tk-field">
              <label className="tk-lbl" htmlFor="sm-subj">العنوان</label>
              <input id="sm-subj" className="tk-in" value={f.subject} maxLength={200} placeholder="مثال: تذكير بتسليم الخطط الشهرية قبل الخميس" onChange={(e) => set({ subject: e.target.value })} />
            </div>
            <div className="tk-field">
              <label className="tk-lbl" htmlFor="sm-body">نص الرسالة</label>
              <textarea id="sm-body" className="tk-in" rows={8} value={f.body} maxLength={10000} placeholder="اكتب ملاحظتك هنا…" onChange={(e) => set({ body: e.target.value })} />
              <span className="tk-hint">{f.body.length.toLocaleString('en-US')} / 10,000 · يصل بتحية باسم كل موظف وتوقيعك.</span>
            </div>
            <div className="tk-field">
              <span className="tk-lbl">المرفقات <small className="mh-att-limit">أي نوع · حتى 50 MB للملف · {MAX_FILES} ملفات</small></span>
              <input ref={fileRef} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
              <button type="button" className="mh-att-drop" onClick={() => fileRef.current?.click()}>
                <span aria-hidden="true">📎</span>
                <b>إرفاق ملفات</b>
                <small>اضغط للاختيار أو اسحب الملفات وأفلتها هنا — PDF، صور، DXF، STL، PowerPoint، Excel…</small>
              </button>
              {files.length > 0 && (
                <div className="mh-att-list">
                  {files.map(x => (
                    <div key={x.key} className={`mh-att ${x.error ? 'bad' : ''}`}>
                      <FileCard compact file={{ name: x.name, size: x.size }}
                        action={<button type="button" className="ch-dl" onClick={() => removeFile(x)} aria-label={`إزالة ${x.name}`} title="إزالة">✕</button>} />
                      {!x.fileId && !x.error && <span className="mh-att-bar"><i style={{ width: `${x.progress}%` }} /></span>}
                      {x.error && <small className="mh-att-err">{x.error}</small>}
                    </div>
                  ))}
                  {ready.length > 0 && (
                    <span className="tk-hint">
                      {ready.length} {ready.length === 1 ? 'مرفق' : 'مرفقات'} · {fmtSize(total)} — {total <= EMAIL_ATTACH
                        ? 'تصل داخل البريد مع رابط تحميل لكل ملف.'
                        : 'حجمها أكبر من 15 MB، فتصل روابط تحميل في البريد بدل إرفاقها.'}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="mh-panel mh-to">
          <header>
            <h4><span aria-hidden="true">👥</span>المستلمون<b className="mh-count">{ids.length}</b></h4>
            <button type="button" className={`mh-all ${f.toAll ? 'on' : ''}`} aria-pressed={f.toAll} onClick={() => set({ toAll: !f.toAll, ids: [] })}>
              {f.toAll ? '✓ إرسال للكل' : 'إرسال للكل'} <b>{reachable.length}</b>
            </button>
          </header>
          <div className="mh-panel-body pad">
            <div className="mh-to-bar">
              <input className="tk-in" placeholder="ابحث بالاسم أو القسم…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث عن موظف" />
              {s && <button type="button" className="tk-btn sm" onClick={pickShown}>تحديد النتائج</button>}
              {!f.toAll && ids.length > 0 && <button type="button" className="tk-btn sm ghost" onClick={() => set({ ids: [] })}>مسح</button>}
            </div>
            <div className="mh-people" role="group" aria-label="الموظفون">
              {shown.map(p => {
                const on = ids.includes(p.employeeId);
                return (
                  <label key={p.employeeId} className={`${on ? 'on' : ''} ${p.hasEmail ? '' : 'off'}`} title={p.hasEmail ? p.email : 'لا يوجد بريد مسجّل لهذا الموظف'}>
                    <input type="checkbox" checked={on} disabled={!p.hasEmail || f.toAll} onChange={() => toggle(p.employeeId)} />
                    <span className="mh-av">{(p.name || 'م').charAt(0)}</span>
                    <span className="mh-who"><b>{p.name}</b><small>{p.hasEmail ? (sectionLabels[p.section] || p.section || p.email) : 'لا يوجد بريد'}</small></span>
                    <span className="mh-tick" aria-hidden="true">{on ? "✓" : ""}</span>
                  </label>
                );
              })}
              {!shown.length && <div className="mh-empty">لا يوجد موظفون مطابقون</div>}
            </div>
          </div>
          <footer className="mh-send">
            <span>{ids.length ? (f.toAll ? `ستصل إلى كل الموظفين (${ids.length})` : `ستصل إلى ${ids.length} ${ids.length === 1 ? 'موظف' : 'موظفين'}`) : 'لم تختر مستلمين بعد'}</span>
            <button type="button" className="tk-btn primary" onClick={send} disabled={busy || uploading || !mailEnabled || !ids.length || !f.subject.trim() || !f.body.trim()}>
              {busy ? 'جارٍ الإرسال…' : uploading ? 'جارٍ رفع المرفقات…' : '✉ إرسال الآن'}
            </button>
          </footer>
        </section>
      </div>

      <section className="mh-panel" style={{ marginTop: 16 }}>
        <header><h4><span aria-hidden="true">🗂</span>الرسائل المرسلة<b className="mh-count">{history?.length || 0}</b></h4></header>
        <div className="mh-panel-body">
          {!history ? <div className="mh-empty">جارٍ التحميل…</div> : !history.length ? <div className="mh-empty">لم تُرسل رسائل بعد</div> : history.map(m => {
            const p = PRIORITY.find(x => x.key === m.priority) || PRIORITY[0];
            const isOpen = open === m.messageId;
            return (
              <div key={m.messageId} className={`mh-sent ${isOpen ? 'open' : ''}`}>
                <button type="button" className="mh-row" onClick={() => setOpen(isOpen ? null : m.messageId)} aria-expanded={isOpen}>
                  <span className="mh-row-main">
                    <b>{m.subject}</b>
                    <small><span>{m.toAll ? 'كل الموظفين' : `${m.recipients.length} مستلم`}</span>{m.files?.length > 0 && <span>📎 {m.files.length}</span>}<span>{m.sentBy}</span><time dateTime={m.createdAt}>{when(m.createdAt)}</time></small>
                  </span>
                  <span className="mh-row-side">
                    <span className={`tk-pill ${p.tone}`}>{p.label}</span>
                    <span className={`tk-pill ${m.failedCount ? 'red' : 'mint'}`}>{m.sentCount}/{m.recipients.length} وصلت</span>
                  </span>
                </button>
                {isOpen && (
                  <div className="mh-sent-body">
                    <div className="mh-sent-text">{m.body}</div>
                    {m.files?.length > 0 && (
                      <div className="mh-att-list sent">
                        {m.files.map(x => <FileCard key={x.fileId} compact file={x} onDownload={downloadFile} />)}
                      </div>
                    )}
                    <div className="mh-sent-to">
                      {m.recipients.map(r => {
                        const st = R_STATUS[r.status] || R_STATUS.sent;
                        return <span key={r.employeeId} className={`tk-pill ${st.tone}`} title={r.error || r.email || ''}>{r.name} · {st.label}</span>;
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};

export default StaffMessages;
