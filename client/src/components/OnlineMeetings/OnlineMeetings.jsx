import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { KitFilters } from '../TrainingKits/KitList';
import { Modal, AutoArea } from '../TrainingKits/KitParts';
import MeetingDetail from './MeetingDetail';
import { errMsg, dayText, timeText, durText, PHASE, stars, toLocalInput, fromLocalInput } from './meetShared';
import '../TrainingKits/TrainingKits.css';
import './OnlineMeetings.css';
import { useActiveYear, inYear } from '../../config/activeYear';

// Meetings scheduled by another feature (automatically).
const SOURCE_AR = { registration: '📝 من التسجيل', consultation: '💡 استشارة براءة' };

const DURATIONS = [30, 45, 60, 90, 120, 180];
const VIEW_KEY = 'omFilter';

/**
 * الاجتماعات الأونلاين — online meetings on Jitsi Meet. The host (an
 * employee: the engineer or person in charge) schedules a meeting, invites
 * beneficiaries by email or WhatsApp with a personal link, starts the room,
 * uploads the recording afterwards and sees how they rated the meeting.
 * scope 'mine' (employee dashboard) or 'admin' (every meeting, any host).
 */
const OnlineMeetings = ({ api, scope = 'mine', theme = 'dark' }) => {
  const base = scope === 'admin' ? '/online-meetings/admin' : '/online-meetings/mine';
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState(() => { try { return localStorage.getItem(VIEW_KEY) || 'upcoming'; } catch { return 'upcoming'; } });
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState(null); // meeting being created / edited
  const [hosts, setHosts] = useState([]);
  const [tick, setTick] = useState(0); // reloads an open meeting after an edit

  const load = useCallback(async () => {
    try {
      const { data: d } = await api.get(base);
      setData(d);
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر تحميل الاجتماعات'));
      setData(d => d || { meetings: [], hosts: [], rating: null });
    }
  }, [api, base]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { try { localStorage.setItem(VIEW_KEY, filter); } catch { /* ignore */ } }, [filter]);
  useEffect(() => {
    if (scope !== 'admin') return;
    api.get('/online-meetings/admin/hosts').then(r => setHosts(r.data || [])).catch(() => {});
  }, [api, scope]);

  const meetings = useMemo(() => data?.meetings || [], [data]);
  // «المنعقدة» and «المستفيدون» count the platform's active year.
  const ay = useActiveYear();
  const upcoming = meetings.filter(m => ['before', 'live'].includes(m.phase)).sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  const past = meetings.filter(m => m.phase === 'after');
  const cancelled = meetings.filter(m => m.phase === 'cancelled');
  const shown = filter === 'upcoming' ? upcoming : filter === 'past' ? past : filter === 'cancelled' ? cancelled : meetings;

  const newMeeting = () => {
    const d = new Date(Date.now() + 24 * 3600e3);
    d.setUTCMinutes(0, 0, 0);
    setForm({ title: '', description: '', startsAt: d.toISOString(), durationMin: 60, hostEmployeeId: '', hostName: '' });
  };
  const saved = (m, created) => {
    setForm(null);
    setTick(t => t + 1);
    load();
    if (created) setOpenId(m.id);
  };

  if (openId) {
    return (
      <div className="tk om" data-theme={theme} dir="rtl">
        <MeetingDetail api={api} base={base} id={openId} scope={scope}
          onBack={() => { setOpenId(null); load(); }}
          onEdit={(m) => setForm(m)} onChanged={load} key={openId} tick={tick} />
        {form && <MeetingForm api={api} base={base} scope={scope} hosts={hosts} value={form} onClose={() => setForm(null)} onSaved={saved} />}
      </div>
    );
  }

  const mine = data?.rating;
  return (
    <div className="tk om" data-theme={theme} dir="rtl">
      <div className="tk-tab-head">
        <div>
          <h3>🎥 الاجتماعات الأونلاين</h3>
          <p>{scope === 'admin'
            ? 'كل الاجتماعات الأونلاين في الفاب لاب: أنشئ اجتماعًا لأي موظف، وادعُ المستفيدين بالبريد أو الواتساب برابط خاص لكل منهم، ونزّل التسجيلات، وتابع تقييم المستفيدين لكل مسؤول.'
            : 'أنشئ اجتماعًا أونلاين على Jitsi Meet (مجاني ودون حساب للمستفيدين)، وادعُ المستفيدين بالبريد أو الواتساب برابط خاص لكل منهم، وارفع تسجيل الاجتماع بعده، واطّلع على تقييمهم لك.'}</p>
        </div>
        <button type="button" className="tk-btn primary" onClick={newMeeting}>＋ اجتماع جديد</button>
      </div>

      <div className="om-kpis">
        <div><span>القادمة</span><b>{upcoming.length}</b></div>
        <div><span>المنعقدة{ay ? ` ${ay.year}` : ''}</span><b>{past.filter(m => inYear(m.startsAt, ay)).length}</b></div>
        <div><span>المستفيدون{ay ? ` ${ay.year}` : ''}</span><b>{meetings.filter(m => m.phase !== 'after' || inYear(m.startsAt, ay)).reduce((a, m) => a + (m.guestCount || 0), 0)}</b></div>
        {scope === 'admin'
          ? <div><span>متوسط التقييم</span><b>{avgOf(data?.hosts)}</b><small>{countOf(data?.hosts)} تقييمًا</small></div>
          : <div className={mine?.count ? 'gold' : ''}><span>تقييمك</span><b>{mine?.avg != null ? `${mine.avg} من 5` : '—'}</b><small>{mine?.count ? `${stars(mine.avg)} · ${mine.count} تقييمًا` : 'لا توجد تقييمات بعد'}</small></div>}
      </div>

      <KitFilters value={filter} onChange={setFilter} options={[
        { key: 'upcoming', label: 'القادمة', count: upcoming.length },
        { key: 'past', label: 'المنعقدة', count: past.length },
        { key: 'cancelled', label: 'الملغاة', count: cancelled.length },
        { key: 'all', label: 'الكل', count: meetings.length }
      ]} />

      {!data ? <div className="tk-doc-loading">جارٍ التحميل…</div> : shown.length === 0 ? (
        <div className="tk-blank">
          <span className="big">🎥</span>
          <b>{filter === 'upcoming' ? 'لا توجد اجتماعات قادمة' : 'لا توجد اجتماعات هنا'}</b>
          {filter === 'upcoming' && <span>أنشئ اجتماعًا، ثم أضف المستفيدين وأرسل لكل منهم رابطه.</span>}
          {filter === 'upcoming' && <button type="button" className="tk-btn primary" onClick={newMeeting}>＋ اجتماع جديد</button>}
        </div>
      ) : (
        <div className="om-list">
          {shown.map(m => (
            <button type="button" key={m.id} className={`om-card ${m.phase}`} onClick={() => setOpenId(m.id)}>
              <div className="om-date"><b>{dayText(m.startsAt)}</b><span>{timeText(m.startsAt)}</span></div>
              <div className="om-main">
                <div className="om-row"><span className="mono om-no">{m.no}</span><span className={`tk-pill ${PHASE[m.phase].tone}`}>{PHASE[m.phase].label}</span>{SOURCE_AR[m.source?.kind] && <span className="tk-pill" title="جُدول تلقائيًا">{SOURCE_AR[m.source.kind]}</span>}</div>
                <h4>{m.title}</h4>
                <div className="om-meta">
                  <span>👤 {m.hostName}</span>
                  <span>⏱ {durText(m.durationMin)}</span>
                  <span>👥 {m.guestCount} مدعو{m.joined ? ` · ${m.joined} انضم` : ''}</span>
                  {(m.recording || m.recordingUrl) && <span>🎬 التسجيل</span>}
                  {m.rating?.count > 0 && <span className="om-stars" title={`${m.rating.avg} من 5`}>{stars(m.rating.avg)} <small>({m.rating.count})</small></span>}
                </div>
              </div>
              <span className="om-go" aria-hidden="true">←</span>
            </button>
          ))}
        </div>
      )}

      {scope === 'admin' && data?.hosts?.some(h => h.rating.count) && (
        <div className="tk-panel om-hosts">
          <h4 className="tk-panel-title">تقييم المستفيدين لكل مسؤول</h4>
          <table>
            <thead><tr><th>المسؤول</th><th>الاجتماعات</th><th>التقييمات</th><th>المتوسط</th></tr></thead>
            <tbody>
              {data.hosts.map(h => (
                <tr key={h.hostEmployeeId || h.hostName}>
                  <td><b>{h.hostName}</b></td><td>{h.meetings}</td><td>{h.rating.count}</td>
                  <td>{h.rating.avg != null ? <span className="om-stars">{stars(h.rating.avg)} <b>{h.rating.avg}</b></span> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {form && <MeetingForm api={api} base={base} scope={scope} hosts={hosts} value={form} onClose={() => setForm(null)} onSaved={saved} />}
    </div>
  );
};

const avgOf = (hosts) => {
  const all = (hosts || []).filter(h => h.rating.count);
  const n = all.reduce((a, h) => a + h.rating.count, 0);
  return n ? `${Math.round((all.reduce((a, h) => a + h.rating.avg * h.rating.count, 0) / n) * 10) / 10} من 5` : '—';
};
const countOf = (hosts) => (hosts || []).reduce((a, h) => a + h.rating.count, 0);

// Create / edit a meeting.
const MeetingForm = ({ api, base, scope, hosts, value, onClose, onSaved }) => {
  const editing = !!value.id;
  const [v, setV] = useState(() => ({
    title: value.title || '', description: value.description || '', at: toLocalInput(value.startsAt),
    durationMin: value.durationMin || 60, hostEmployeeId: value.hostEmployeeId || '', hostName: value.hostEmployeeId ? '' : (value.hostName || '')
  }));
  const [busy, setBusy] = useState(false);
  const set = (k, x) => setV(s => ({ ...s, [k]: x }));
  const custom = !DURATIONS.includes(Number(v.durationMin));
  const save = async () => {
    if (!v.title.trim()) { toast.error('اكتب عنوان الاجتماع'); return; }
    if (!v.at) { toast.error('حدد تاريخ الاجتماع ووقته'); return; }
    if (scope === 'admin' && !v.hostEmployeeId && !v.hostName.trim()) { toast.error('اختر المسؤول عن الاجتماع'); return; }
    setBusy(true);
    try {
      const body = { title: v.title, description: v.description, startsAt: fromLocalInput(v.at), durationMin: Number(v.durationMin) };
      if (scope === 'admin') Object.assign(body, { hostEmployeeId: v.hostEmployeeId || null, hostName: v.hostName });
      const { data } = editing ? await api.put(`${base}/${value.id}`, body) : await api.post(base, body);
      toast.success(editing ? 'حُفظ الاجتماع' : 'أُنشئ الاجتماع — أضف المستفيدين وأرسل لهم الروابط');
      onSaved(data, !editing);
    } catch (err) {
      toast.error(errMsg(err, 'تعذّر حفظ الاجتماع'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal onClose={() => !busy && onClose()} labelledBy="om-form-title">
      <h3 id="om-form-title">{editing ? 'تعديل الاجتماع' : 'اجتماع أونلاين جديد'}</h3>
      <div className="om-form">
        <div className="tk-field">
          <label className="tk-lbl" htmlFor="om-f-title">عنوان الاجتماع <span className="tk-req">*</span></label>
          <input id="om-f-title" className="tk-in" value={v.title} onChange={(e) => set('title', e.target.value)} placeholder="مثال: استشارة مشروع التخرج — الذراع الآلية" autoComplete="off" />
        </div>
        <div className="om-two">
          <div className="tk-field">
            <label className="tk-lbl" htmlFor="om-f-at">التاريخ والوقت <span className="tk-req">*</span></label>
            <input id="om-f-at" className="tk-in" type="datetime-local" value={v.at} onChange={(e) => set('at', e.target.value)} />
            <p className="tk-hint">بتوقيت السعودية.</p>
          </div>
          <div className="tk-field">
            <label className="tk-lbl" htmlFor="om-f-dur">المدة</label>
            <div className="om-dur">
              <select id="om-f-dur" className="tk-in" value={custom ? 'x' : v.durationMin} onChange={(e) => set('durationMin', e.target.value === 'x' ? 75 : Number(e.target.value))}>
                {DURATIONS.map(d => <option key={d} value={d}>{durText(d)}</option>)}
                <option value="x">مدة أخرى…</option>
              </select>
              {custom && <span className="tk-affix" style={{ '--sfx': '52px' }}><input className="tk-in num" type="number" min={10} max={600} value={v.durationMin} onChange={(e) => set('durationMin', e.target.value)} aria-label="المدة بالدقائق" /><span className="sfx">دقيقة</span></span>}
            </div>
          </div>
        </div>
        {scope === 'admin' && (
          <div className="tk-field">
            <label className="tk-lbl" htmlFor="om-f-host">المسؤول عن الاجتماع (المهندس) <span className="tk-req">*</span></label>
            <select id="om-f-host" className="tk-in" value={v.hostEmployeeId} onChange={(e) => set('hostEmployeeId', e.target.value)}>
              <option value="">— شخص من خارج الموظفين —</option>
              {hosts.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
            {!v.hostEmployeeId && <input className="tk-in" style={{ marginTop: 8 }} value={v.hostName} onChange={(e) => set('hostName', e.target.value)} placeholder="اسم المسؤول" aria-label="اسم المسؤول" />}
            <p className="tk-hint">يقيّمه المستفيدون بعد الاجتماع، ويظهر الاجتماع في لوحته.</p>
          </div>
        )}
        <div className="tk-field">
          <label className="tk-lbl" htmlFor="om-f-desc">نبذة أو جدول أعمال (اختياري)</label>
          <AutoArea id="om-f-desc" rows={3} value={v.description} onChange={(x) => set('description', x)} placeholder="تظهر في الدعوة وفي صفحة المستفيد" />
        </div>
      </div>
      <div className="tk-modal-actions">
        <button type="button" className="tk-btn ghost" onClick={onClose} disabled={busy}>إلغاء</button>
        <button type="button" className="tk-btn primary" onClick={save} disabled={busy}>{busy ? 'جارٍ الحفظ…' : editing ? 'حفظ' : 'إنشاء الاجتماع'}</button>
      </div>
    </Modal>
  );
};

export default OnlineMeetings;
