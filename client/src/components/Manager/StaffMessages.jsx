import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import api from '../../config/api';
import { useHostTheme } from '../TrainingKits/KitParts';
import '../TrainingKits/TrainingKits.css';
import './ManagerHub.css';

const PRIORITY = [
  { key: 'normal', label: 'ملاحظة', tone: 'cyan' },
  { key: 'important', label: 'مهم', tone: 'amber' },
  { key: 'urgent', label: 'عاجل', tone: 'red' }
];
const R_STATUS = { sent: { label: 'أُرسل', tone: 'mint' }, failed: { label: 'فشل', tone: 'red' }, no_email: { label: 'بلا بريد', tone: 'muted' } };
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
    if (!window.confirm(`إرسال «${f.subject.trim()}» بالبريد الآن إلى ${f.toAll ? `كل الموظفين (${ids.length})` : `${ids.length} موظف`}؟`)) return;
    setBusy(true);
    try {
      const { data } = await api.post('/staff-messages', {
        subject: f.subject, body: f.body, priority: f.priority, toAll: f.toAll, employeeIds: f.toAll ? undefined : ids
      }, { timeout: 120000 });
      const m = data.message;
      if (m.failedCount) toast.warn(`أُرسلت إلى ${m.sentCount} — تعذّر الإرسال إلى ${m.failedCount}`);
      else toast.success(`أُرسلت الرسالة إلى ${m.sentCount} ${m.sentCount === 1 ? 'موظف' : 'موظفين'}`);
      setF({ subject: '', body: '', priority: 'normal', toAll: false, ids: [] });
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
        <section className="mh-panel mh-compose">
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
            <button type="button" className="tk-btn primary" onClick={send} disabled={busy || !mailEnabled || !ids.length || !f.subject.trim() || !f.body.trim()}>
              {busy ? 'جارٍ الإرسال…' : '✉ إرسال الآن'}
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
                    <small><span>{m.toAll ? 'كل الموظفين' : `${m.recipients.length} مستلم`}</span><span>{m.sentBy}</span><time dateTime={m.createdAt}>{when(m.createdAt)}</time></small>
                  </span>
                  <span className="mh-row-side">
                    <span className={`tk-pill ${p.tone}`}>{p.label}</span>
                    <span className={`tk-pill ${m.failedCount ? 'red' : 'mint'}`}>{m.sentCount}/{m.recipients.length} وصلت</span>
                  </span>
                </button>
                {isOpen && (
                  <div className="mh-sent-body">
                    <div className="mh-sent-text">{m.body}</div>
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
