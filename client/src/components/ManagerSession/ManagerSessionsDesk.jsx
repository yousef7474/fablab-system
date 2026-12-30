import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import * as XLSX from 'xlsx';
import { Modal, AutoArea, useHostTheme } from '../TrainingKits/KitParts';
import ConsultScheduleEditor from '../Consultation/ConsultScheduleEditor';
import { STATUS, errMsg, dayMid, dayLong, dayNum, monthShort, timeAr, shortAt } from './msShared';
import '../TrainingKits/TrainingKits.css';
import '../Consultation/ConsultantDesk.css';
import './ManagerSessions.css';

const BASE = '/manager-sessions/admin';
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const ITEM_CLASS = { pending: 'pending', admin_approved: 'pending', approved: 'accepted', rejected: 'rejected', cancelled: 'cancelled' };
const OPEN = ['pending', 'admin_approved', 'approved'];
const LABELS = {
  daysTitle: 'أيام وساعات استقبال الجلسات',
  daysHint: () => 'حدد الأيام والأوقات التي تستقبل فيها الجلسات الحضورية — تُقسَّم إلى جلسات مدة كل منها نصف ساعة، وبين كل جلستين نصف ساعة، ويحجز المستفيد ما لم يُحجز منها من الرابط الخاص.',
  none: 'لا جلسات',
  offTitle: 'أيام لا تستقبل فيها جلسات',
  offHint: 'إجازة أو سفر أو ارتباط — لا تظهر مواعيد هذه الأيام للحجز (الطلبات المحجوزة سابقًا تبقى). الإجازات الرسمية في التقويم السنوي مغلقة تلقائيًا.',
  leadHint: 'يُرد على الطلب خلال 3 أيام — يُفضّل ألا تقل عن 3.',
  lengthLabel: 'مدة الجلسة'
};
const mailedText = (m) => (m === 'sent' ? ' — وأُرسل البريد للمستفيد' : m === 'skipped' ? ' — لم يُرسل بريد (البريد غير مفعّل أو العنوان غير صالح)' : m === 'failed' ? ' — تعذّر إرسال البريد، أعد المحاولة' : '');
const copy = async (text, what) => {
  try { await navigator.clipboard.writeText(text); toast.success(`نُسخ ${what}`); } catch { window.prompt('انسخ:', text); }
};
const riyadhToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date());
const slot = (s) => `${timeAr(s.startTime)} – ${timeAr(s.endTime)}`;

/**
 * «جلسات مع المدير» — role 'admin' (the admin page: reviews a request
 * against the manager's schedule and approves it preliminarily, then tells
 * the manager verbally) or 'manager' (his page: the final approval, his
 * days and hours). Both see the whole schedule — the sessions and his
 * other appointments, past and upcoming — and export it to Excel.
 */
const ManagerSessionsDesk = ({ api, role = 'admin', onChanged }) => {
  const theme = useHostTheme();
  const isMgrPage = role === 'manager';
  const [data, setData] = useState(null);
  const [view, setView] = useState('requests');
  const [filter, setFilter] = useState(isMgrPage ? 'manager' : 'pending');
  const [openId, setOpenId] = useState(null);
  const [deciding, setDeciding] = useState(null); // { item, kind }
  const [addingBusy, setAddingBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data: d } = await api.get(BASE);
      setData(d);
      return d;
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر تحميل الجلسات'));
      setData(d => d || { sessions: [], schedule: null, settings: {}, manager: {} });
      return null;
    }
  }, [api]);
  useEffect(() => { load(); }, [load]);
  const changed = () => { load(); onChanged?.(); };

  const canApprove = isMgrPage || !!data?.isManager;
  const items = useMemo(() => data?.sessions || [], [data]);
  const bookings = useMemo(() => items.filter(s => s.kind === 'booking'), [items]);
  const groups = useMemo(() => {
    const approved = bookings.filter(s => s.status === 'approved');
    return {
      pending: bookings.filter(s => s.status === 'pending'),
      manager: bookings.filter(s => s.status === 'admin_approved'),
      upcoming: approved.filter(s => !s.past),
      done: approved.filter(s => s.past).reverse(),
      closed: bookings.filter(s => ['rejected', 'cancelled'].includes(s.status)).reverse(),
      all: bookings.slice().reverse()
    };
  }, [bookings]);
  useEffect(() => {
    if (!data) return;
    if (!groups[filter]?.length) {
      const first = ['manager', 'pending', 'upcoming'].find(k => groups[k].length);
      if (first) setFilter(first);
    }
    // only when the data first arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data === null]);

  if (!data) return <div className="tk" data-theme={theme} dir="rtl"><div className="tk-doc-loading">جارٍ التحميل…</div></div>;

  const FILTERS = [
    { key: 'pending', label: 'بانتظار مراجعة الإدارة' },
    { key: 'manager', label: 'بانتظار اعتماد المدير' },
    { key: 'upcoming', label: 'المعتمدة القادمة' },
    { key: 'done', label: 'جلسات تمت' },
    { key: 'closed', label: 'مرفوضة أو ملغاة' },
    { key: 'all', label: 'الكل' }
  ];
  const shown = groups[filter] || [];
  const VIEWS = [
    ['requests', `الطلبات${groups.pending.length + groups.manager.length ? ` (${groups.pending.length + groups.manager.length})` : ''}`],
    ['schedule', 'جدول المدير'],
    ['hours', 'أوقات الإتاحة'],
    ['link', 'الرابط والإعدادات']
  ];

  return (
    <div className="tk cd ms" data-theme={theme} dir="rtl">
      <div className="tk-tab-head">
        <div>
          <h3>🗓 جلسات مع المدير</h3>
          <p>{isMgrPage
            ? 'طلبات الجلسات الحضورية معك من الرابط الخاص: تراجعها صفحة الإدارة مع جدولك وتوافق عليها مبدئيًا، ثم تعتمدها أنت نهائيًا فيصل للمستفيد بريد القبول ورمز QR للدخول. يصلك تذكير قبل الجلسة بيوم وقبلها بساعة.'
            : 'يحجز المستفيد جلسة حضورية مع المدير من الرابط الخاص (نصف ساعة، وبين كل جلستين نصف ساعة). راجع الطلب مع جدول المدير ووافق عليه مبدئيًا، ثم أبلغ المدير شفهيًا ليعتمده نهائيًا من صفحته.'}</p>
        </div>
      </div>

      <div className="cd-kpis">
        <div className={groups.pending.length ? 'warn' : ''}><span>بانتظار مراجعة الإدارة</span><b>{groups.pending.length}</b></div>
        <div className={groups.manager.length ? 'warn' : ''}><span>بانتظار اعتماد المدير</span><b>{groups.manager.length}</b></div>
        <div><span>جلسات قادمة معتمدة</span><b>{groups.upcoming.length}</b>{groups.upcoming[0] && <small>أقربها {dayMid(groups.upcoming[0].date)} {timeAr(groups.upcoming[0].startTime)}</small>}</div>
        <div><span>مواعيد متاحة للحجز</span><b>{data.freeSlots ?? 0}</b>{data.nextFree && <small>أقربها {dayMid(data.nextFree.date)} {timeAr(data.nextFree.start)}</small>}</div>
      </div>

      <div className="cd-seg" role="tablist">
        {VIEWS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)}>{label}</button>)}
      </div>

      {view === 'requests' && (
        <>
          <div className="tk-filters" role="group">
            {FILTERS.map(f => (
              <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>{f.label} <span className="c">{groups[f.key].length}</span></button>
            ))}
          </div>
          {!shown.length ? (
            <div className="tk-empty"><b>لا توجد طلبات هنا</b><p>{filter === 'pending' ? 'تصل الطلبات من الرابط الخاص — انسخه من «الرابط والإعدادات» وشاركه مع المستفيد.' : ''}</p></div>
          ) : (
            <div className="cd-list">
              {shown.map(s => (
                <SessionItem key={s.id} s={s} open={openId === s.id} onToggle={() => setOpenId(id => (id === s.id ? null : s.id))}
                  isMgrPage={isMgrPage} canApprove={canApprove} onDecide={(kind) => setDeciding({ item: s, kind })}
                  onResend={async () => {
                    try { const { data: r } = await api.post(`${BASE}/${s.id}/email`); toast.success(`أُعيد الإرسال${mailedText(r.mailed)}`); changed(); } catch (err) { toast.error(errMsg(err, 'تعذّر الإرسال')); }
                  }} />
              ))}
            </div>
          )}
        </>
      )}

      {view === 'schedule' && <ScheduleView items={items} managerName={data.manager?.name} onAddBusy={() => setAddingBusy(true)} api={api} onChanged={changed} />}

      {view === 'hours' && (canApprove || data.canEditHours
        ? <ConsultScheduleEditor api={api} base={BASE} data={{ schedule: data.schedule, consultant: null }} onSaved={changed} fixedLength labels={LABELS} />
        : <HoursSummary schedule={data.schedule} />)}

      {view === 'link' && <LinkSettings api={api} data={data} onSaved={changed} />}

      {deciding && <DecideModal api={api} {...deciding} onClose={() => setDeciding(null)} onDone={(r, msg) => { setDeciding(null); toast.success(msg + mailedText(r.mailed)); changed(); }} />}
      {addingBusy && <BusyModal api={api} onClose={() => setAddingBusy(false)} onDone={() => { setAddingBusy(false); toast.success('أُضيف الموعد إلى جدول المدير'); changed(); }} />}
    </div>
  );
};

const SessionItem = ({ s, open, onToggle, isMgrPage, canApprove, onDecide, onResend }) => {
  const st = STATUS[s.status] || STATUS.pending;
  return (
    <div className={`cd-item ${ITEM_CLASS[s.status] || ''}${open ? ' open' : ''}`}>
      <button type="button" className="cd-row" onClick={onToggle} aria-expanded={open}>
        <span className="cd-date"><small>{DAYS[new Date(`${s.date}T12:00:00Z`).getUTCDay()]}</small><b>{dayNum(s.date)}</b><small>{monthShort(s.date)}</small></span>
        <span className="cd-main">
          <span className="cd-line"><span className="cd-no mono">{s.no}</span><b className="cd-name">{s.name}</b><span className={`tk-pill ${st.tone}`}>{st.label}</span>{s.checkInAt && <span className="tk-pill mint">✓ حضر</span>}</span>
          <span className="cd-sub">🕐 {slot(s)} · {s.topicLabel} · {s.subject}</span>
          {s.conflicts?.length > 0 && <span className="cd-why"><b>⚠ تعارض:</b> {s.conflicts.join('، ')}</span>}
        </span>
        <span className="cd-chev" aria-hidden="true">⌄</span>
      </button>
      {open && (
        <div className="cd-detail">
          <dl className="cd-dl">
            <div><dt>الموعد</dt><dd>{dayLong(s.date)} · {slot(s)}</dd></div>
            <div><dt>الجوال</dt><dd dir="ltr" style={{ textAlign: 'right' }}>{s.phone}</dd></div>
            <div><dt>البريد</dt><dd dir="ltr" style={{ textAlign: 'right' }}>{s.email}</dd></div>
            <div><dt>الهوية</dt><dd className="mono">{s.nationalId}</dd></div>
            {s.entity && <div><dt>الجهة</dt><dd>{s.entity}</dd></div>}
            {s.jobTitle && <div><dt>الصفة</dt><dd>{s.jobTitle}</dd></div>}
            <div><dt>عدد الحضور</dt><dd>{s.attendees}</dd></div>
            <div><dt>الموضوع</dt><dd>{s.topicLabel}</dd></div>
          </dl>
          <div className="cd-box"><b>{s.subject}</b><p>{s.details}</p></div>
          {s.conflicts?.length > 0 && <p className="cd-warn">⚠ يتعارض مع {s.conflicts.join('، ')} في جدول المدير — يلزم فاصل نصف ساعة. ارفض الطلب مع ذكر السبب ليحجز المستفيد موعدًا آخر.</p>}
          {s.adminAt && <div className="cd-box"><b>موافقة مبدئية — {s.adminBy} · {shortAt(s.adminAt)}</b>{s.adminNote ? <p>{s.adminNote}</p> : null}</div>}
          {s.status === 'approved' && <div className="cd-box"><b>اعتمدها {s.decidedByName} · {shortAt(s.decidedAt)}</b>{s.note ? <p>{s.note}</p> : null}<p className="mono" dir="ltr" style={{ textAlign: 'right' }}>QR: {s.card}</p></div>}
          {s.reason && <div className="cd-box red"><b>{s.status === 'cancelled' ? 'سبب الإلغاء' : 'سبب الرفض'} — {s.decidedByName} · {shortAt(s.decidedAt)}</b><p>{s.reason}</p></div>}
          <div className="cd-log">
            <span className="cd-chipx">أُرسل الطلب {shortAt(s.createdAt)}</span>
            <span className={`cd-chipx${s.receivedEmailAt ? ' ok' : ''}`}>{s.receivedEmailAt ? '✓ بريد الاستلام' : 'لم يُرسل بريد الاستلام'}</span>
            {['approved', 'rejected', 'cancelled'].includes(s.status) && <span className={`cd-chipx${s.decisionEmailAt ? ' ok' : ''}`}>{s.decisionEmailAt ? `✓ بريد القرار ${shortAt(s.decisionEmailAt)}` : 'لم يُرسل بريد القرار'}</span>}
            {s.remindDayAt && <span className="cd-chipx ok">✓ تذكير المدير قبل يوم</span>}
            {s.remindHourAt && <span className="cd-chipx ok">✓ تذكير المدير قبل ساعة</span>}
            {s.checkInAt && <span className="cd-chipx gold">✓ حضر {shortAt(s.checkInAt)}{s.checkOutAt ? ` · خرج ${shortAt(s.checkOutAt)}` : ''}</span>}
          </div>
          <div className="cd-actions">
            {s.status === 'pending' && !isMgrPage && <>
              <button type="button" className="tk-btn ok" onClick={() => onDecide('preapprove')}>✓ موافقة مبدئية</button>
              <button type="button" className="tk-btn warn" onClick={() => onDecide('reject')}>✕ رفض</button>
            </>}
            {s.status === 'pending' && isMgrPage && <span className="tk-muted-s">بانتظار مراجعة صفحة الإدارة مع جدولك.</span>}
            {s.status === 'admin_approved' && <>
              {canApprove && <button type="button" className="tk-btn ok" onClick={() => onDecide('approve')}>★ اعتماد نهائي وإرسال بريد القبول</button>}
              <button type="button" className="tk-btn warn" onClick={() => onDecide('reject')}>✕ رفض</button>
              {!canApprove && <span className="tk-muted-s">وافقت عليه صفحة الإدارة — أبلغ المدير شفهيًا ليعتمده نهائيًا من صفحته.</span>}
            </>}
            {s.status === 'approved' && !s.past && <button type="button" className="tk-btn warn" onClick={() => onDecide('cancel')}>إلغاء الجلسة</button>}
            {['approved', 'rejected', 'cancelled'].includes(s.status) && <button type="button" className="tk-btn ghost" onClick={onResend}>✉ إعادة إرسال بريد القرار</button>}
            {s.statusLink && <a className="tk-btn ghost" href={s.statusLink} target="_blank" rel="noopener noreferrer">↗ صفحة المستفيد</a>}
          </div>
        </div>
      )}
    </div>
  );
};

const DECIDE = {
  preapprove: { title: 'موافقة مبدئية', label: 'ملاحظة للمدير (اختياري)', required: false, btn: '✓ موافقة مبدئية', url: 'preapprove', done: 'تمت الموافقة المبدئية — أبلغ المدير شفهيًا ليعتمدها من صفحته' },
  approve: { title: 'الاعتماد النهائي', label: 'ملاحظة للمستفيد (اختياري) — تظهر في بريد القبول', required: false, btn: '★ اعتماد نهائي', url: 'approve', done: 'اعتُمدت الجلسة نهائيًا' },
  reject: { title: 'رفض الطلب', label: 'سبب الرفض — يصل للمستفيد', required: true, btn: '✕ رفض الطلب', url: 'reject', done: 'رُفض الطلب وأُتيح الموعد للحجز' },
  cancel: { title: 'إلغاء الجلسة', label: 'سبب الإلغاء — يصل للمستفيد', required: true, btn: 'إلغاء الجلسة', url: 'cancel', done: 'أُلغيت الجلسة وأُتيح الموعد للحجز' }
};
const DecideModal = ({ api, item, kind, onClose, onDone }) => {
  const K = DECIDE[kind];
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (K.required && text.trim().length < 3) { toast.error(K.label.split(' — ')[0]); return; }
    setBusy(true);
    try {
      const { data: r } = await api.post(`${BASE}/${item.id}/${K.url}`, K.required ? { reason: text.trim() } : { note: text.trim() });
      onDone(r, K.done);
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر الحفظ'));
      setBusy(false);
    }
  };
  return (
    <Modal onClose={() => !busy && onClose()} labelledBy="ms-dec-t">
      <h3 id="ms-dec-t">{K.title} — {item.no}</h3>
      <p className="cd-dec-when">{item.name} · {dayMid(item.date)} · {slot(item)}</p>
      {kind === 'preapprove' && <p className="cd-warn">تأكد أن الموعد لا يتعارض مع جدول المدير اليوم. بعد الموافقة <b>أبلغ المدير شفهيًا</b> ليراجع الطلب ويعتمده نهائيًا من صفحته — لا يصل المستفيد شيء حتى يعتمده المدير.</p>}
      {kind === 'approve' && <p className="cd-warn">يصل للمستفيد بريد القبول بكل التفاصيل والموعد ورمز QR يُبرزه من جوال عند الدخول.</p>}
      <div className="tk-field">
        <label className="tk-lbl" htmlFor="ms-dec-text">{K.label}</label>
        <AutoArea id="ms-dec-text" rows={3} value={text} onChange={setText} maxLength={2000} />
      </div>
      <div className="tk-modal-actions">
        <button type="button" className="tk-btn ghost" onClick={onClose} disabled={busy}>رجوع</button>
        <button type="button" className={`tk-btn ${K.required ? 'warn' : 'primary'}`} onClick={send} disabled={busy}>{busy ? 'جارٍ الحفظ…' : K.btn}</button>
      </div>
    </Modal>
  );
};

const BusyModal = ({ api, onClose, onDone }) => {
  const [v, setV] = useState({ title: '', date: riyadhToday(), startTime: '10:00', endTime: '11:00', note: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setV(x => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    setBusy(true);
    try { await api.post(`${BASE}/busy`, v); onDone(); } catch (err) { toast.error(errMsg(err, 'تعذّر الحفظ')); setBusy(false); }
  };
  return (
    <Modal onClose={() => !busy && onClose()} labelledBy="ms-busy-t">
      <h3 id="ms-busy-t">＋ موعد آخر في جدول المدير</h3>
      <p className="tk-hint">اجتماع أو زيارة أو ارتباط — لا تُحجز جلسة في وقته ولا قبله أو بعده بنصف ساعة.</p>
      <div style={{ display: 'grid', gap: 10 }}>
        <div className="tk-field"><label className="tk-lbl" htmlFor="ms-b-title">العنوان</label><input id="ms-b-title" className="tk-in" value={v.title} onChange={set('title')} maxLength={200} placeholder="اجتماع مجلس الإدارة" /></div>
        <div className="ms-row3">
          <div className="tk-field"><label className="tk-lbl" htmlFor="ms-b-date">اليوم</label><input id="ms-b-date" className="tk-in" type="date" value={v.date} onChange={set('date')} /></div>
          <div className="tk-field"><label className="tk-lbl" htmlFor="ms-b-from">من</label><input id="ms-b-from" className="tk-in" type="time" step={900} value={v.startTime} onChange={set('startTime')} /></div>
          <div className="tk-field"><label className="tk-lbl" htmlFor="ms-b-to">إلى</label><input id="ms-b-to" className="tk-in" type="time" step={900} value={v.endTime} onChange={set('endTime')} /></div>
        </div>
        <div className="tk-field"><label className="tk-lbl" htmlFor="ms-b-note">ملاحظة (اختياري)</label><input id="ms-b-note" className="tk-in" value={v.note} onChange={set('note')} maxLength={1000} /></div>
      </div>
      <div className="tk-modal-actions">
        <button type="button" className="tk-btn ghost" onClick={onClose} disabled={busy}>إلغاء</button>
        <button type="button" className="tk-btn primary" onClick={save} disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'إضافة'}</button>
      </div>
    </Modal>
  );
};

// The whole schedule: sessions (every state that holds a time) and other
// appointments, by day — upcoming, past, a month — and the Excel export.
const RANGES = [['upcoming', 'القادمة'], ['today', 'اليوم'], ['month', 'هذا الشهر'], ['past', 'السابقة'], ['all', 'الكل']];
const ScheduleView = ({ items, managerName, onAddBusy, api, onChanged }) => {
  const [range, setRange] = useState('upcoming');
  const today = riyadhToday();
  const inRange = (s) => (range === 'upcoming' ? s.date >= today : range === 'today' ? s.date === today : range === 'past' ? s.date < today : range === 'month' ? s.date.slice(0, 7) === today.slice(0, 7) : true);
  const rows = items.filter(s => OPEN.includes(s.status) && inRange(s));
  const sorted = range === 'past' ? rows.slice().reverse() : rows;
  const days = [];
  for (const s of sorted) {
    const last = days[days.length - 1];
    if (last && last.date === s.date) last.items.push(s); else days.push({ date: s.date, items: [s] });
  }
  for (const d of days) d.items.sort((a, b) => a.startTime.localeCompare(b.startTime));
  const removeBusy = async (s) => {
    if (!window.confirm(`حذف الموعد «${s.name}» من جدول المدير؟`)) return;
    try { await api.delete(`${BASE}/busy/${s.id}`); toast.success('حُذف الموعد'); onChanged(); } catch (err) { toast.error(errMsg(err, 'تعذّر الحذف')); }
  };
  const exportXlsx = () => {
    const list = items.filter(inRange);
    if (!list.length) { toast.info('لا توجد مواعيد في هذه الفترة'); return; }
    const head = ['رقم الطلب', 'النوع', 'التاريخ', 'اليوم', 'من', 'إلى', 'الحالة', 'الاسم / العنوان', 'رقم الهوية', 'الجوال', 'البريد', 'الجهة', 'الصفة', 'الموضوع', 'عنوان الطلب', 'التفاصيل', 'عدد الحضور',
      'الموافقة المبدئية', 'ملاحظة الإدارة', 'القرار', 'ملاحظة المدير', 'السبب', 'الحضور', 'الخروج', 'تاريخ الطلب'];
    const body = list.map(s => [
      s.no || '', s.kind === 'busy' ? 'موعد آخر' : 'جلسة', s.date, DAYS[new Date(`${s.date}T12:00:00Z`).getUTCDay()], s.startTime, s.endTime,
      s.kind === 'busy' ? 'في الجدول' : (STATUS[s.status]?.label || s.status), s.name, s.nationalId || '', s.phone || '', s.email || '', s.entity || '', s.jobTitle || '',
      s.topicLabel || '', s.subject || '', s.details || '', s.kind === 'busy' ? '' : s.attendees,
      s.adminAt ? `${s.adminBy || ''} · ${shortAt(s.adminAt)}` : '', s.adminNote || '',
      s.decidedAt ? `${s.decidedByName || ''} · ${shortAt(s.decidedAt)}` : '', s.note || '', s.reason || '',
      s.checkInAt ? shortAt(s.checkInAt) : '', s.checkOutAt ? shortAt(s.checkOutAt) : '', s.kind === 'busy' ? '' : shortAt(s.createdAt)
    ]);
    const ws = XLSX.utils.aoa_to_sheet([head, ...body]);
    ws['!cols'] = head.map((h, i) => ({ wch: Math.min(48, Math.max(10, String(h).length + 2, ...body.map(r => String(r[i] ?? '').length + 2))) }));
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: body.length, c: head.length - 1 } }) };
    const wb = XLSX.utils.book_new();
    wb.Workbook = { Views: [{ RTL: true }] };
    XLSX.utils.book_append_sheet(wb, ws, 'جدول المدير');
    XLSX.writeFile(wb, `manager-sessions-${range}-${today}.xlsx`);
  };
  return (
    <section className="tk-panel">
      <div className="ms-toolbar">
        <div className="tk-filters" role="group">
          {RANGES.map(([k, l]) => <button key={k} type="button" aria-pressed={range === k} onClick={() => setRange(k)}>{l}</button>)}
        </div>
        <div className="ms-tools">
          <button type="button" className="tk-btn" onClick={onAddBusy}>＋ موعد آخر في الجدول</button>
          <button type="button" className="tk-btn ghost" onClick={exportXlsx}>⬇ تصدير Excel</button>
        </div>
      </div>
      <p className="tk-hint">جدول {managerName || 'المدير'}: الجلسات المحجوزة (بانتظار المراجعة أو الاعتماد أو المعتمدة) ومواعيده الأخرى. التصدير يشمل كل جلسات الفترة بتفاصيلها، ومنها المرفوضة والملغاة.</p>
      {!days.length ? <div className="tk-empty"><b>لا توجد مواعيد في هذه الفترة</b></div> : (
        <div className="ms-agenda">
          {days.map(d => (
            <div key={d.date} className={`ms-day${d.date === today ? ' today' : ''}`}>
              <h4>{dayLong(d.date)}{d.date === today && <span className="tk-pill cyan">اليوم</span>}</h4>
              <ul>
                {d.items.map(s => (
                  <li key={s.id} className={`ms-ev ${s.kind} ${s.status}`}>
                    <span className="ms-time mono" dir="ltr">{s.startTime}–{s.endTime}</span>
                    <span className="ms-what">
                      {s.kind === 'busy'
                        ? <><b>📌 {s.name}</b>{s.details && <small>{s.details}</small>}<small>أضافه {s.createdByName}</small></>
                        : <><b>{s.name}{s.entity ? ` — ${s.entity}` : ''}</b><small>{s.no} · {s.topicLabel} · {s.subject}</small></>}
                    </span>
                    {s.kind === 'busy'
                      ? <button type="button" className="tk-btn sm ghost icon" onClick={() => removeBusy(s)} aria-label={`حذف «${s.name}»`} title="حذف الموعد">🗑</button>
                      : <span className="ms-tags"><span className={`tk-pill ${STATUS[s.status]?.tone}`}>{STATUS[s.status]?.label}</span>{s.checkInAt && <span className="tk-pill mint">✓ حضر</span>}{s.conflicts?.length > 0 && <span className="tk-pill red" title={s.conflicts.join('، ')}>⚠ تعارض</span>}</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

const HoursSummary = ({ schedule }) => (
  <section className="tk-panel">
    <h4 className="tk-panel-title">أوقات استقبال الجلسات</h4>
    <p className="tk-hint">يحددها المدير من صفحته — الجلسة نصف ساعة، وبين كل جلستين نصف ساعة.</p>
    <ul className="ms-hours">
      {DAYS.map((name, d) => (
        <li key={d}><b>{name}</b><span>{schedule?.days?.[d]?.length ? schedule.days[d].map(r => `${timeAr(r.from)} – ${timeAr(r.to)}`).join('، ') : '—'}</span></li>
      ))}
    </ul>
    {schedule?.blocked?.length > 0 && <p className="tk-hint">أيام مغلقة: {schedule.blocked.map(dayMid).join('، ')}</p>}
  </section>
);

const LinkSettings = ({ api, data, onSaved }) => {
  const [v, setV] = useState({ title: data.settings?.title || '', intro: data.settings?.intro || '', adminEmail: data.settings?.adminEmail || '', managerEmail: data.settings?.managerEmail || '' });
  const [busy, setBusy] = useState(false);
  const save = async (rotate = false) => {
    if (rotate && !window.confirm('سيتوقف الرابط الحالي عن العمل ويُنشأ رابط جديد — الطلبات المحجوزة لا تتأثر. متابعة؟')) return;
    setBusy(true);
    try {
      await api.put(`${BASE}/settings`, rotate ? { rotate: true } : v);
      toast.success(rotate ? 'أُنشئ رابط جديد — شاركه بدل القديم' : 'حُفظت الإعدادات');
      onSaved();
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر الحفظ'));
    } finally {
      setBusy(false);
    }
  };
  const set = (k) => (e) => setV(x => ({ ...x, [k]: e.target.value }));
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <section className="tk-panel">
        <h4 className="tk-panel-title">🔗 الرابط الخاص للحجز</h4>
        <p className="tk-hint">لا يظهر في أي صفحة — شاركه مع المستفيد فقط ليحجز جلسة مع المدير. إن انتشر الرابط أنشئ رابطًا جديدًا.</p>
        <div className="ms-linkrow">
          <input className="tk-in" dir="ltr" readOnly value={data.bookingLink || ''} aria-label="الرابط الخاص" onFocus={(e) => e.target.select()} />
          <button type="button" className="tk-btn" onClick={() => copy(data.bookingLink, 'الرابط')}>📋 نسخ</button>
          <a className="tk-btn ghost" href={data.bookingLink} target="_blank" rel="noopener noreferrer">↗ فتح</a>
          <button type="button" className="tk-btn warn" disabled={busy} onClick={() => save(true)}>↻ رابط جديد</button>
        </div>
      </section>
      <section className="tk-panel">
        <h4 className="tk-panel-title">البريد وصفحة الحجز</h4>
        {!data.settings?.mailEnabled && <div className="tk-note amber" style={{ margin: '0 0 10px' }}><span className="tk-note-ico">!</span><div><b>إرسال البريد غير مفعّل على الخادم</b>تُحفظ الطلبات والقرارات، لكن لن تُرسل رسائل حتى يُضبط SendGrid.</div></div>}
        <div style={{ display: 'grid', gap: 10 }}>
          <div className="tk-field"><label className="tk-lbl" htmlFor="ms-s-admin">بريد صفحة الإدارة</label><p className="tk-hint">يصله إشعار بكل طلب جديد. يمكن كتابة أكثر من بريد مفصولة بفاصلة.</p><input id="ms-s-admin" className="tk-in" dir="ltr" value={v.adminEmail} onChange={set('adminEmail')} /></div>
          <div className="tk-field"><label className="tk-lbl" htmlFor="ms-s-mgr">بريد المدير للتذكير</label><p className="tk-hint">يصله تذكير قبل الجلسة بيوم وقبلها بساعة. إن تُرك فارغًا يُستخدم بريد حساب المدير{data.manager?.email ? ` (${data.manager.email})` : ''}.</p><input id="ms-s-mgr" className="tk-in" dir="ltr" value={v.managerEmail} onChange={set('managerEmail')} /></div>
          <div className="tk-field"><label className="tk-lbl" htmlFor="ms-s-title">المسمى في صفحة الحجز</label><input id="ms-s-title" className="tk-in" value={v.title} onChange={set('title')} maxLength={120} /></div>
          <div className="tk-field"><label className="tk-lbl" htmlFor="ms-s-intro">نبذة تظهر في صفحة الحجز (اختياري)</label><AutoArea id="ms-s-intro" rows={3} value={v.intro} onChange={(x) => setV(s => ({ ...s, intro: x }))} maxLength={1200} /></div>
        </div>
        <div className="tk-modal-actions"><button type="button" className="tk-btn primary" onClick={() => save(false)} disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button></div>
      </section>
    </div>
  );
};

export default ManagerSessionsDesk;
