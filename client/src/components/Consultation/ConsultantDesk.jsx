import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { KitFilters } from '../TrainingKits/KitList';
import { Modal, AutoArea } from '../TrainingKits/KitParts';
import ConsultScheduleEditor from './ConsultScheduleEditor';
import SupportReviewBoard from '../ProjectSupport/SupportReviewBoard';
import {
  MODES, STATUS, TOPIC_AR, errMsg, dayMid, dayNum, monthShort, timeAr, slotText, shortAt, waUrl, waDigits, waMessage
} from './consultShared';
import '../TrainingKits/TrainingKits.css';
import './ConsultantDesk.css';

const VIEW_KEY = 'cdView';
const copy = async (text, what) => {
  try { await navigator.clipboard.writeText(text); toast.success(`نُسخ ${what}`); } catch { window.prompt('انسخ الرابط:', text); }
};
const mailedText = (m) => (m === 'sent' ? 'وأُرسل البريد للمستفيد' : m === 'skipped' ? '— لا يوجد بريد صالح، أرسل عبر واتساب' : m === 'failed' ? '— تعذّر إرسال البريد، أعد المحاولة أو أرسل عبر واتساب' : '');

/**
 * «استشارات براءات الاختراع» — the consultation engineer's desk (scope
 * 'desk', employee dashboard) and the admin's view of every consultation
 * (scope 'admin', with the choice of the engineer): requests to accept or
 * reject, the schedule, and his photo / title for the booking page.
 */
const ConsultantDesk = ({ api, scope = 'desk', theme = 'dark', onChanged, supportPending = 0 }) => {
  const base = scope === 'admin' ? '/consultations/admin' : '/consultations/desk';
  const [data, setData] = useState(null);
  const [view, setView] = useState(() => { try { return localStorage.getItem(VIEW_KEY) || 'requests'; } catch { return 'requests'; } });
  const [filter, setFilter] = useState('pending');
  const [openId, setOpenId] = useState(null);
  const [deciding, setDeciding] = useState(null); // { item, kind }
  const [converting, setConverting] = useState(null); // the consultation turned into a project
  // Project support requests waiting for his review (desk only).
  const [supportCount, setSupportCount] = useState(null);
  const supportN = supportCount ?? supportPending;
  const onSupportCount = useCallback((n) => setSupportCount(c => {
    if (c !== null && c !== n) onChanged?.();
    return n;
  }), [onChanged]);

  const load = useCallback(async () => {
    try {
      const { data: d } = await api.get(base);
      setData(d);
      return d;
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر تحميل الاستشارات'));
      setData(d => d || { consultations: [], consultant: null, schedule: null });
      return null;
    }
  }, [api, base]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { try { localStorage.setItem(VIEW_KEY, view); } catch { /* ignore */ } }, [view]);
  useEffect(() => { if (scope !== 'desk' && view === 'support') setView('requests'); }, [scope, view]);

  const items = useMemo(() => data?.consultations || [], [data]);
  const now = Date.now();
  // قيد المراجعة · المقبولة (القادمة أولًا ثم التي انعقدت) · المرفوضة · الملغاة
  const groups = useMemo(() => {
    const accepted = items.filter(c => c.status === 'accepted');
    return {
      pending: items.filter(c => c.status === 'pending'),
      accepted: [...accepted.filter(c => !c.past), ...accepted.filter(c => c.past).reverse()],
      upcoming: accepted.filter(c => !c.past),
      // held, not turned into a project yet — the engineer decides
      toConvert: accepted.filter(c => c.started && !c.project),
      rejected: items.filter(c => c.status === 'rejected').reverse(),
      cancelled: items.filter(c => c.status === 'cancelled').reverse(),
      all: items.slice().reverse()
    };
  }, [items]);
  useEffect(() => {
    if (data && filter === 'pending' && !groups.pending.length && groups.accepted.length) setFilter('accepted');
    // only when the data first arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data === null]);
  const replace = (c) => { setData(d => ({ ...d, consultations: d.consultations.map(x => (x.id === c.id ? c : x)) })); onChanged?.(); };

  const sendWa = async (c) => {
    window.open(waUrl(c.phone, waMessage({ ...c, bookingLink: data.bookingLink })), '_blank', 'noopener');
    try { const { data: r } = await api.post(`${base}/${c.id}/whatsapp`); replace(r); } catch { /* the message went; the log is best-effort */ }
  };
  const resend = async (c) => {
    try {
      const { data: r } = await api.post(`${base}/${c.id}/email`);
      replace(r);
      if (r.mailed === 'sent') toast.success('أُعيد إرسال البريد'); else toast.warn(r.mailed === 'skipped' ? 'لا يوجد بريد صالح للمستفيد' : 'تعذّر إرسال البريد');
    } catch (err) { toast.error(errMsg(err, 'تعذّر إرسال البريد')); }
  };

  if (!data) return <div className="tk cd" data-theme={theme} dir="rtl"><div className="tk-doc-loading">جارٍ التحميل…</div></div>;
  const shown = groups[filter] || [];
  const who = data.consultant;
  return (
    <div className="tk cd" data-theme={theme} dir="rtl">
      <div className="tk-tab-head">
        <div>
          <h3>💡 استشارات براءات الاختراع وأصالة الفكرة</h3>
          <p>{scope === 'admin'
            ? 'طلبات الاستشارة مع مهندس الاستشارات: يحجز المستفيد موعدًا من جدوله (حضوري أو عن بعد)، ويقبله المهندس أو يرفضه خلال 3 أيام عمل.'
            : 'يحجز المستفيدون مواعيدهم من جدولك في صفحة التسجيل (حضوري أو عن بعد). اقبل الطلب أو ارفضه خلال 3 أيام عمل — يصل المستفيد ردك بالبريد، ويمكنك إرساله عبر واتساب أيضًا.'}</p>
        </div>
        <button type="button" className="tk-btn" onClick={() => copy(data.bookingLink, 'رابط صفحة الحجز')}>🔗 رابط صفحة الحجز</button>
      </div>

      {scope === 'admin' && <EngineerPicker api={api} onChanged={load} />}
      {!who && <div className="tk-blank"><span className="big">💡</span><b>لم يُحدَّد مهندس الاستشارات بعد</b><span>اختره من القائمة أعلاه — بعدها تظهر الخدمة في صفحة التسجيل.</span></div>}

      {who && (
        <>
          <div className="cd-kpis">
            <div className={groups.pending.length ? 'warn' : ''}><span>بانتظار القرار</span><b>{groups.pending.length}</b></div>
            <div><span>القادمة المقبولة</span><b>{groups.upcoming.length}</b></div>
            {groups.toConvert.length > 0 && (
              <button type="button" className="warn cd-kpi-btn" onClick={() => { setView('requests'); setFilter('accepted'); }}>
                <span>انعقدت — هل تُحوَّل للتنفيذ؟</span><b>{groups.toConvert.length}</b><small>{scope === 'desk' ? 'اضغط لعرضها في «المقبولة»' : `يحوّلها ${who?.name || 'المهندس'} من صفحته`}</small>
              </button>
            )}
            <div><span>مواعيد متاحة للحجز</span><b>{data.freeSlots}</b><small>{data.nextFree ? `أقربها ${dayMid(data.nextFree.date)} ${timeAr(data.nextFree.start)}` : 'حدّث جدولك'}</small></div>
            {scope === 'desk' && <div className={supportN ? 'warn' : ''}><span>طلبات دعم بانتظار مراجعتك</span><b>{supportN}</b></div>}
          </div>

          <div className="cd-seg" role="tablist" aria-label="الأقسام">
            {[
              ['requests', `الطلبات${groups.pending.length ? ` (${groups.pending.length})` : ''}`],
              ...(scope === 'desk' ? [['support', `طلبات دعم المشاريع${supportN ? ` (${supportN})` : ''}`]] : []),
              ['schedule', 'جدول المواعيد'],
              ['profile', 'صورتي وتعريفي']
            ].map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)}>{l}</button>
            ))}
          </div>

          {view === 'requests' && (
            <>
              <KitFilters value={filter} onChange={setFilter} options={[
                { key: 'pending', label: 'قيد المراجعة', count: groups.pending.length },
                { key: 'accepted', label: 'المقبولة', count: groups.accepted.length },
                { key: 'rejected', label: 'المرفوضة', count: groups.rejected.length },
                ...(groups.cancelled.length ? [{ key: 'cancelled', label: 'الملغاة', count: groups.cancelled.length }] : []),
                { key: 'all', label: 'الكل', count: items.length }
              ]} />
              {!shown.length ? (
                <div className="tk-blank"><span className="big">📭</span><b>{filter === 'pending' ? 'لا توجد طلبات بانتظار قرارك' : filter === 'accepted' ? 'لا توجد استشارات مقبولة' : filter === 'rejected' ? 'لا توجد استشارات مرفوضة' : 'لا توجد استشارات هنا'}</b>
                  {!data.freeSlots && <span>لا توجد مواعيد متاحة للحجز — حدّث «جدول المواعيد» لتظهر للمستفيدين.</span>}
                </div>
              ) : (
                <div className="cd-list">
                  {shown.map(c => (
                    <Item key={c.id} c={c} open={openId === c.id} onToggle={() => setOpenId(openId === c.id ? null : c.id)} now={now} admin={scope === 'admin'}
                      onDecide={(kind) => setDeciding({ item: c, kind })} onWa={() => sendWa(c)} onResend={() => resend(c)}
                      onConvert={scope === 'desk' ? () => setConverting(c) : null} />
                  ))}
                </div>
              )}
            </>
          )}
          {view === 'support' && scope === 'desk' && (
            <SupportReviewBoard api={api} mode="engineer" theme={theme} embedded onCount={onSupportCount} />
          )}
          {['schedule', 'profile'].includes(view) && data.schedule && (
            <ConsultScheduleEditor key={view} api={api} base={base} data={data} view={view === 'profile' ? 'profile' : 'schedule'}
              onSaved={() => load()} />
          )}
        </>
      )}

      {converting && (
        <ToProject api={api} base={base} c={converting} onClose={() => setConverting(null)}
          onDone={(r) => { replace(r); setConverting(null); setOpenId(r.id); }} />
      )}
      {deciding && (
        <Decision api={api} base={base} {...deciding} onClose={() => setDeciding(null)}
          onDone={(r) => {
            replace(r); setDeciding(null); setOpenId(r.id);
            // Keep the request in sight (with its WhatsApp / meeting buttons).
            setFilter(r.status === 'accepted' ? 'accepted' : r.status === 'cancelled' ? 'cancelled' : 'rejected');
            load();
          }} />
      )}
    </div>
  );
};

const Item = ({ c, open, onToggle, onDecide, onWa, onResend, onConvert, admin }) => {
  const st = STATUS[c.status];
  const changed = c.mode !== c.requestedMode;
  const late = c.status === 'pending' && new Date(c.startsAt).getTime() <= Date.now();
  const waiting = c.status === 'pending' ? Math.floor((Date.now() - new Date(c.createdAt).getTime()) / 864e5) : 0;
  return (
    <article className={`cd-item ${c.status}${open ? ' open' : ''}`}>
      <button type="button" className="cd-row" onClick={onToggle} aria-expanded={open}>
        <span className="cd-date"><small>{monthShort(c.date)}</small><b>{dayNum(c.date)}</b><small>{timeAr(c.startTime)}</small></span>
        <span className="cd-main">
          <span className="cd-line">
            <span className="mono cd-no">{c.no}</span>
            <span className={`tk-pill ${st.tone}`}>{st.label}</span>
            <span className="tk-pill">{MODES[c.mode].icon} {MODES[c.mode].label}</span>
            {changed && <span className="tk-pill amber" title="غيّر المهندس النوع">طلب: {MODES[c.requestedMode].label}</span>}
            {late && <span className="tk-pill red">انقضى الموعد</span>}
            {!late && waiting >= 3 && <span className="tk-pill red">ينتظر منذ {waiting} أيام</span>}
            {c.checkInAt && <span className="tk-pill mint">✓ حضر</span>}
            {c.status === 'accepted' && (c.past ? <span className="tk-pill">انعقدت</span> : <span className="tk-pill cyan">قادمة</span>)}
            {c.project && <span className="tk-pill violet" title={c.project.stage?.label || ''}>🚀 حُوّلت للتنفيذ {c.project.no || ''}</span>}
          </span>
          <b className="cd-name">{c.name}</b>
          <span className="cd-sub">{TOPIC_AR[c.topic]} · {c.ideaTitle}</span>
          {c.reason && ['rejected', 'cancelled'].includes(c.status) && (
            <span className="cd-why" title={c.reason}><b>{c.status === 'cancelled' ? 'سبب الإلغاء: ' : 'سبب الرفض: '}</b>{c.reason}</span>
          )}
        </span>
        <span className="cd-chev" aria-hidden="true">⌄</span>
      </button>
      {c.status === 'accepted' && c.started && !c.project && (
        <div className="cd-convert-bar">
          <span>✓ انعقدت الاستشارة — هل تُنفَّذ الفكرة؟</span>
          {onConvert
            ? <button type="button" className="tk-btn sm primary" onClick={onConvert}>🚀 تحويل الفكرة إلى التنفيذ</button>
            : <small>يحوّلها {c.consultantName} إلى التنفيذ من صفحته (لوحة الموظف ← استشارات براءات الاختراع)</small>}
        </div>
      )}
      {open && (
        <div className="cd-detail">
          <dl className="cd-dl">
            <div><dt>الموعد</dt><dd>{dayMid(c.date)} · {slotText(c)}</dd></div>
            <div><dt>الجوال</dt><dd dir="ltr">{c.phone || '—'}</dd></div>
            <div><dt>البريد</dt><dd dir="ltr">{c.email || '—'}</dd></div>
            <div><dt>الهوية</dt><dd dir="ltr">{c.nationalId || '—'}</dd></div>
            {c.entity && <div><dt>الجهة / التخصص</dt><dd>{c.entity}</dd></div>}
            {c.patentNumber && <div><dt>رقم البراءة</dt><dd dir="ltr">{c.patentNumber}</dd></div>}
            {c.userId && <div><dt>رقم المستفيد</dt><dd dir="ltr">{c.userId}</dd></div>}
            {admin && <div><dt>المهندس</dt><dd>{c.consultantName}</dd></div>}
            <div><dt>تاريخ الطلب</dt><dd>{shortAt(c.createdAt)}</dd></div>
          </dl>
          <div className="cd-idea"><b>{c.ideaTitle}</b><p>{c.ideaSummary}</p></div>
          {c.note && <div className="cd-box"><b>ملاحظتك للمستفيد</b><p>{c.note}</p></div>}
          {c.reason && <div className="cd-box red"><b>{c.status === 'cancelled' ? 'سبب الإلغاء' : 'سبب الرفض'}</b><p>{c.reason}</p></div>}
          {c.project && (
            <div className="cd-box cd-proj">
              <b>🚀 حُوّلت الفكرة للتنفيذ {c.project.no ? <span className="mono">{c.project.no}</span> : null}{c.project.at ? ` — ${shortAt(c.project.at)}` : ''}{c.project.by ? ` · ${c.project.by}` : ''}</b>
              {c.project.stage && <span className={`tk-pill ${c.project.stage.key === 'rejected' ? 'red' : c.project.stage.key === 'review' || c.project.stage.key === 'assign' ? 'amber' : 'mint'}`}>{c.project.stage.label}</span>}
              {c.project.note && <p><small>ملاحظات للمدير: </small>{c.project.note}</p>}
            </div>
          )}
          {c.status === 'accepted' && !c.project && (
            <div className="cd-box cd-proj-ask">
              <b>🚀 تحويل الفكرة إلى التنفيذ</b>
              <p>{c.started
                ? 'بعد الاستشارة تُحوَّل الفكرة إلى مشروع للتنفيذ مع ملاحظات المهندس: تصل للمدير ليؤكدها ويُسندها لموظف، ثم تمشي بخطوات دعم تنفيذ المشاريع (الخطة، المتابعة، الاستلام).'
                : `يظهر زر «🚀 تحويل الفكرة إلى التنفيذ» على هذه البطاقة بعد انعقاد الاستشارة (${dayMid(c.date)} ${timeAr(c.startTime)}).`}</p>
            </div>
          )}
          <div className="cd-log">
            {c.receivedEmailAt && <span className="cd-chipx" title={shortAt(c.receivedEmailAt)}>✉️ أُبلغ بالاستلام</span>}
            {c.decisionEmailAt && <span className="cd-chipx" title={shortAt(c.decisionEmailAt)}>✉️ أُرسل الرد بالبريد</span>}
            {c.decisionWaAt && <span className="cd-chipx" title={shortAt(c.decisionWaAt)}>🟢 أُرسل واتساب</span>}
            {c.decidedByName && <span className="cd-chipx">القرار: {c.decidedByName}</span>}
            {c.status === 'pending' && c.autoAcceptAt && <span className="cd-chipx" title="مهلة المراجعة 3 أيام — راجع الطلب قبلها">⏳ يُقبل تلقائيًا {shortAt(c.autoAcceptAt)}</span>}
            {c.checkInAt && <span className="cd-chipx ok">✓ حضر {shortAt(c.checkInAt)}</span>}
            {c.meetingRating && <span className="cd-chipx gold" title={c.meetingComment || ''}>{'★'.repeat(c.meetingRating)}{'☆'.repeat(5 - c.meetingRating)} تقييم المستفيد</span>}
          </div>
          <div className="cd-actions">
            {c.status === 'pending' && (
              <>
                <button type="button" className="tk-btn primary" onClick={() => onDecide('accept')} disabled={late} title={late ? 'انقضى الموعد — ارفض الطلب مع ذكر السبب' : ''}>✓ قبول</button>
                <button type="button" className="tk-btn" onClick={() => onDecide('reject')}>✕ رفض</button>
              </>
            )}
            {c.status === 'accepted' && c.hostUrl && <a className="tk-btn primary" href={c.hostUrl} target="_blank" rel="noopener noreferrer">🎥 بدء الاجتماع</a>}
            {c.meetLink && <button type="button" className="tk-btn" onClick={() => copy(c.meetLink, 'رابط المستفيد للاجتماع')}>🔗 رابط المستفيد</button>}
            {c.status !== 'pending' && waDigits(c.phone) && <button type="button" className={`tk-btn om-wa${c.decisionWaAt ? ' done' : ''}`} onClick={onWa}>🟢 إرسال الرد عبر واتساب{c.decisionWaAt ? ' ✓' : ''}</button>}
            {c.status === 'pending' && waDigits(c.phone) && <a className="tk-btn ghost" href={waUrl(c.phone, '')} target="_blank" rel="noopener noreferrer">🟢 محادثة واتساب</a>}
            {c.status !== 'pending' && c.canEmail && <button type="button" className="tk-btn ghost" onClick={onResend}>✉️ إعادة إرسال البريد</button>}
            <a className="tk-btn ghost" href={c.statusLink} target="_blank" rel="noopener noreferrer">صفحة المستفيد ↗</a>
            {onConvert && c.status === 'accepted' && !c.project && c.started && <button type="button" className="tk-btn primary" onClick={onConvert}>🚀 تحويل الفكرة إلى التنفيذ</button>}
            {c.status === 'accepted' && !c.past && <button type="button" className="tk-btn danger" onClick={() => onDecide('cancel')}>⛔ إلغاء الاستشارة</button>}
          </div>
        </div>
      )}
    </article>
  );
};

// Accept (mode + note) / reject or cancel (reason).
const Decision = ({ api, base, item: c, kind, onClose, onDone }) => {
  const [mode, setMode] = useState(c.requestedMode);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const accept = kind === 'accept';
  const changed = accept && mode !== c.requestedMode;
  const submit = async () => {
    if (!accept && text.trim().length < 3) { toast.error(kind === 'reject' ? 'اكتب سبب الرفض — يصل للمستفيد' : 'اكتب سبب الإلغاء — يصل للمستفيد'); return; }
    setBusy(true);
    try {
      const { data } = await api.post(`${base}/${c.id}/${kind}`, accept ? { mode, note: text } : { reason: text });
      toast.success(`${accept ? 'قُبل الطلب' : kind === 'reject' ? 'رُفض الطلب' : 'أُلغيت الاستشارة'} ${mailedText(data.mailed)}`.trim());
      onDone(data);
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر حفظ القرار'));
      setBusy(false);
    }
  };
  const title = accept ? `قبول طلب ${c.name}` : kind === 'reject' ? `رفض طلب ${c.name}` : `إلغاء استشارة ${c.name}`;
  return (
    <Modal onClose={() => !busy && onClose()} labelledBy="cd-dec-title">
      <h3 id="cd-dec-title">{title}</h3>
      <p className="cd-dec-when">{dayMid(c.date)} · {slotText(c)} · <span className="mono">{c.no}</span></p>
      {accept && (
        <>
          <span className="tk-lbl" id="cd-mode-lbl">نوع الاستشارة</span>
          <div className="cd-modes" role="radiogroup" aria-labelledby="cd-mode-lbl">
            {['onsite', 'remote'].map(k => (
              <label key={k} className={`cd-mode${mode === k ? ' on' : ''}`}>
                <input type="radio" name="cd-mode" checked={mode === k} onChange={() => setMode(k)} />
                <span>{MODES[k].icon} <b>{MODES[k].label}</b>{c.requestedMode === k && <small> — اختيار المستفيد</small>}</span>
              </label>
            ))}
          </div>
          {changed && <p className="cd-warn">سيُذكر للمستفيد في البريد أنك غيّرت النوع من «{MODES[c.requestedMode].label}» إلى «{MODES[mode].label}» — اكتب السبب في الملاحظة.</p>}
          <p className="tk-hint">{mode === 'remote'
            ? 'يُنشأ رابط اجتماع أونلاين تلقائيًا ويُرسل للمستفيد مع القبول، ويظهر الاجتماع في «الاجتماعات الأونلاين» لتبدأه في الموعد ويقيّمك المستفيد بعده.'
            : 'تصل المستفيد بطاقة الاستشارة ليُبرزها على الجوال أو مطبوعة، وتُمسح في محطة الحضور عند دخوله.'}</p>
        </>
      )}
      <div className="tk-field">
        <label className="tk-lbl" htmlFor="cd-dec-text">{accept ? 'ملاحظة للمستفيد (اختياري — تُرفق في البريد والواتساب)' : kind === 'reject' ? 'سبب الرفض (يصل للمستفيد)' : 'سبب الإلغاء (يصل للمستفيد)'}</label>
        <AutoArea id="cd-dec-text" rows={3} value={text} onChange={setText} maxLength={2000}
          placeholder={accept ? (changed ? 'مثال: نفضّل الاستشارة عن بعد لأن…' : 'مثال: أحضر معك رسومات الفكرة أو نموذجًا أوليًا') : 'مثال: الطلب استشارة تقنية عامة وليس عن براءة اختراع — سجّل في «استشارة تقنية وحجز الأجهزة»'} />
      </div>
      {!accept && <p className="tk-hint">يصل المستفيد السبب مع رابط لتسجيل طلب جديد في موعد آخر، ويصبح موعده متاحًا لغيره.</p>}
      <div className="tk-modal-actions">
        <button type="button" className="tk-btn ghost" onClick={onClose} disabled={busy}>تراجع</button>
        <button type="button" className={`tk-btn ${accept ? 'primary' : 'danger'}`} onClick={submit} disabled={busy}>
          {busy ? 'جارٍ الإرسال…' : accept ? 'قبول وإرسال' : kind === 'reject' ? 'رفض وإرسال' : 'إلغاء وإرسال'}
        </button>
      </div>
    </Modal>
  );
};

// After the consultation: turn the idea into a project to execute. It goes
// to the manager (a project support request waiting for his confirmation),
// who assigns it to an employee — then the usual steps.
const SUPPORT_TYPES = [
  ['tech', '🛠 دعم فني'], ['materials', '📦 مواد وأدوات'], ['mentorship', '👨‍🏫 إرشاد وتوجيه'], ['funding', '💰 دعم مالي'], ['other', '🎯 أخرى']
];
const ToProject = ({ api, base, c, onClose, onDone }) => {
  const [title, setTitle] = useState(c.ideaTitle || '');
  const [desc, setDesc] = useState(c.ideaSummary || '');
  const [types, setTypes] = useState(['tech']);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const flip = (k) => setTypes(t => (t.includes(k) ? t.filter(x => x !== k) : [...t, k]));
  const submit = async () => {
    if (title.trim().length < 3) { toast.error('اكتب عنوان المشروع'); return; }
    if (desc.trim().length < 20) { toast.error('صف المشروع المطلوب تنفيذه (20 حرفًا على الأقل)'); return; }
    if (note.trim().length < 5) { toast.error('اكتب ملاحظاتك للمدير'); return; }
    setBusy(true);
    try {
      const { data } = await api.post(`${base}/${c.id}/to-project`, { projectTitle: title.trim(), description: desc.trim(), supportTypes: types, note: note.trim() });
      toast.success(data.messageAr || 'حُوّلت الفكرة للتنفيذ');
      onDone(data);
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر تحويل الفكرة للتنفيذ'));
      setBusy(false);
    }
  };
  return (
    <Modal onClose={() => !busy && onClose()} labelledBy="cd-proj-title">
      <h3 id="cd-proj-title">🚀 تحويل الفكرة إلى التنفيذ</h3>
      <p className="cd-dec-when">{c.name} · <span className="mono">{c.no}</span> · {TOPIC_AR[c.topic]}</p>
      <ol className="cd-flow" aria-label="المسار بعد التحويل">
        <li className="on">ملاحظاتك</li><li>تأكيد المدير</li><li>إسناده لموظف</li><li>الخطة والتنفيذ والاستلام</li>
      </ol>
      <div className="tk-field">
        <label className="tk-lbl" htmlFor="cd-proj-t">عنوان المشروع</label>
        <input id="cd-proj-t" className="tk-in" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} />
      </div>
      <div className="tk-field">
        <label className="tk-lbl" htmlFor="cd-proj-d">ما الذي يُنفَّذ؟ (يصل للمدير والموظف)</label>
        <AutoArea id="cd-proj-d" rows={3} value={desc} onChange={setDesc} maxLength={5000} />
      </div>
      <span className="tk-lbl" id="cd-proj-types">نوع الدعم المطلوب</span>
      <div className="cd-types" role="group" aria-labelledby="cd-proj-types">
        {SUPPORT_TYPES.map(([k, l]) => (
          <label key={k} className={`cd-type${types.includes(k) ? ' on' : ''}`}><input type="checkbox" checked={types.includes(k)} onChange={() => flip(k)} /> {l}</label>
        ))}
      </div>
      <div className="tk-field">
        <label className="tk-lbl" htmlFor="cd-proj-n">ملاحظاتك للمدير <i style={{ color: 'var(--tk-red)' }}>*</i></label>
        <AutoArea id="cd-proj-n" rows={3} value={note} onChange={setNote} maxLength={4000}
          placeholder="مثال: الفكرة أصيلة ولا توجد براءة مشابهة — نوصي بتنفيذ نموذج أولي بالطباعة ثلاثية الأبعاد والإلكترونيات قبل التقديم على البراءة" />
      </div>
      <p className="tk-hint">لا يُرسل شيء للمستفيد الآن — يصله بريد الاعتماد عند تأكيد المدير.</p>
      <div className="tk-modal-actions">
        <button type="button" className="tk-btn ghost" onClick={onClose} disabled={busy}>تراجع</button>
        <button type="button" className="tk-btn primary" onClick={submit} disabled={busy}>{busy ? 'جارٍ التحويل…' : 'تحويل وإرسال للمدير'}</button>
      </div>
    </Modal>
  );
};

// Admin: who the consultation engineer is (saved by a manager).
const EngineerPicker = ({ api, onChanged }) => {
  const [s, setS] = useState(null);
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get('/consultations/admin/settings').then(({ data }) => { setS(data); setChoice(data.consultant?.employeeId || ''); }).catch(() => setS({ employees: [] }));
  }, [api]);
  if (!s) return null;
  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.put('/consultations/admin/settings', { employeeId: choice });
      setS(x => ({ ...x, ...data }));
      toast.success(`مهندس الاستشارات: ${data.consultant.name}`);
      onChanged();
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر الحفظ — يحتاج صلاحية المدير'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="tk-panel cd-engineer">
      <h4 className="tk-panel-title">مهندس الاستشارات</h4>
      <p className="tk-hint">الموظف الذي تُحجز معه استشارات براءات الاختراع وأصالة الفكرة: تظهر له لوحة «الاستشارات» في صفحة الموظف، ويظهر اسمه وصورته في صفحة التسجيل.</p>
      <div className="cd-engineer-row">
        <select className="tk-in" value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="مهندس الاستشارات">
          <option value="">— اختر موظفًا —</option>
          {s.employees.map(e => <option key={e.employeeId} value={e.employeeId}>{e.name}</option>)}
        </select>
        <button type="button" className="tk-btn primary" onClick={save} disabled={busy || !choice || (s.chosen && choice === s.consultant?.employeeId)}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
        {s.consultant
          ? <span className="tk-pill mint">الحالي: {s.consultant.name}{s.chosen ? '' : ' (تلقائيًا بالاسم)'}</span>
          : <span className="tk-pill red">لم يُحدَّد — الخدمة لا تظهر في صفحة التسجيل</span>}
      </div>
    </section>
  );
};

export default ConsultantDesk;
