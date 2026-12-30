import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api from '../../config/api';
import { Avatar } from '../Consultation/ConsultationBooking';
import { TOPICS, errMsg, timeAr, dayMid, weekdayShort, dayNum, monthShort } from './msShared';
import '../Consultation/Consultation.css';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const digits = (v) => String(v || '').replace(/[٠-٩]/g, ch => '٠١٢٣٤٥٦٧٨٩'.indexOf(ch)).replace(/\D/g, '');
const blank = { topic: '', subject: '', details: '', attendees: 1, date: '', startTime: '', name: '', nationalId: '', phone: '', email: '', entity: '', jobTitle: '', ack: false };
const arSlots = (n) => (n === 1 ? 'موعد' : n === 2 ? 'موعدان' : n <= 10 ? 'مواعيد' : 'موعدًا');

/**
 * /manager-session/:key — the private link to book an in-person session
 * with the manager (30 minutes): the person's details, the request, a free
 * slot (held at once). The answer comes by email within 3 days.
 */
const ManagerSessionBooking = () => {
  const { key } = useParams();
  const [info, setInfo] = useState(null);
  const [v, setV] = useState(blank);
  const [error, setError] = useState(null); // { text, at }
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(null);
  const refs = { you: useRef(null), topic: useRef(null), req: useRef(null), slot: useRef(null), ack: useRef(null) };

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/manager-sessions/public/link/${encodeURIComponent(key)}`);
      setInfo(data);
      return data;
    } catch (err) {
      setInfo({ available: false, notFound: err?.response?.status === 404 });
      return null;
    }
  }, [key]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { document.title = 'حجز جلسة مع المدير — فاب لاب الأحساء'; }, []);

  const set = (k, x) => { setV(s => ({ ...s, [k]: x })); if (error) setError(null); };
  const day = useMemo(() => (info?.days || []).find(d => d.date === v.date), [info, v.date]);
  const detailsLen = v.details.trim().length;

  const check = () => {
    if (v.name.trim().split(/\s+/).length < 2) return ['اكتب اسمك الكامل (الاسم الأول واسم العائلة)', 'you'];
    if (!/^\d{7,15}$/.test(digits(v.nationalId))) return ['رقم الهوية أو الإقامة غير صحيح', 'you'];
    if (digits(v.phone).length < 9) return ['رقم الجوال غير صحيح', 'you'];
    if (!EMAIL_RE.test(v.email.trim())) return ['البريد الإلكتروني غير صحيح — عليه يصلك الرد', 'you'];
    if (!v.topic) return ['اختر موضوع الجلسة', 'topic'];
    if (v.subject.trim().length < 3) return ['اكتب عنوان طلبك', 'req'];
    if (detailsLen < 20) return ['اكتب تفاصيل طلبك (20 حرفًا على الأقل)', 'req'];
    if (!v.date || !v.startTime) return ['اختر يوم الجلسة ووقتها', 'slot'];
    if (!v.ack) return ['أكّد أن الجلسة حضورية وأنك ستحضر في موعدها', 'ack'];
    return null;
  };
  const submit = async (e) => {
    e.preventDefault();
    const bad = check();
    if (bad) {
      setError({ text: bad[0], at: bad[1] });
      refs[bad[1]].current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setSending(true);
    try {
      const { data } = await api.post(`/manager-sessions/public/link/${encodeURIComponent(key)}`, {
        ...v, nationalId: digits(v.nationalId), email: v.email.trim(), attendees: Number(v.attendees) || 1
      });
      setDone(data);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      const text = errMsg(err, 'تعذّر إرسال الطلب — حاول مرة أخرى');
      if (err?.response?.status === 409 && /الموعد/.test(text)) {
        const fresh = await load();
        if (!fresh?.days?.some(d => d.date === v.date && d.slots.some(s => s.start === v.startTime))) setV(s => ({ ...s, startTime: '' }));
        setError({ text, at: 'slot' });
        refs.slot.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else setError({ text, at: 'ack' });
    } finally {
      setSending(false);
    }
  };

  const top = (
    <header className="cn-top">
      <span className="cn-brand"><img src="/fablab.png" alt="" /><span>فاب لاب الأحساء</span></span>
    </header>
  );
  if (!info) return <div className="cn" dir="rtl">{top}<main className="cn-wrap"><div className="cn-spin" aria-label="جارٍ التحميل" /></main></div>;
  if (!info.available) {
    return (
      <div className="cn" dir="rtl" lang="ar">{top}
        <main className="cn-wrap"><section className="cn-card cn-center">
          <span className="cn-big" aria-hidden="true">🔗</span>
          <h1>{info.notFound ? 'الرابط غير صالح' : 'تعذّر تحميل الصفحة'}</h1>
          <p>{info.notFound ? 'الرابط غير صحيح أو تغيّر — اطلب الرابط الصحيح من إدارة فاب لاب الأحساء.' : 'تحقق من اتصالك وحاول مرة أخرى.'}</p>
        </section></main>
      </div>
    );
  }
  const m = info.manager;

  if (done) {
    return (
      <div className="cn" dir="rtl" lang="ar">{top}
        <main className="cn-wrap">
          <section className="cn-card cn-done" role="status">
            <span className="cn-check" aria-hidden="true">✓</span>
            <h1>تم رفع طلبك</h1>
            <p className="cn-no">رقم الطلب <b className="mono">{done.no}</b></p>
            <p>الموعد محجوز لك، و<b>سيتم الرد على طلبك خلال 3 أيام</b> على بريدك <b dir="ltr">{v.email.trim()}</b>{done.emailed ? '' : ' (إن لم تصلك رسالة الاستلام فتابع الطلب من الرابط أدناه)'}.</p>
            <ul className="cn-done-list">
              <li>📅 {dayMid(v.date)} · {timeAr(v.startTime)}</li>
              <li>🏢 جلسة حضورية مع {m.name} — نصف ساعة</li>
            </ul>
            <p className="cn-muted">عند الموافقة يصلك بريد بتفاصيل الجلسة ورمز QR تُبرزه من جوالك عند الدخول — لا حاجة للطباعة.</p>
            <Link className="cn-btn" to={`/manager-session/request/${done.token}`}>متابعة طلبك</Link>
            <p className="cn-muted small">احتفظ برابط المتابعة — وصلك أيضًا على بريدك.</p>
          </section>
        </main>
      </div>
    );
  }

  const Err = ({ at }) => (error?.at === at ? <p className="cn-err" role="alert">{error.text}</p> : null);
  return (
    <div className="cn" dir="rtl" lang="ar">{top}
      <main className="cn-wrap">
        <section className="cn-card cn-hero">
          <div className="cn-person">
            <Avatar photo={null} name={m.name} size={96} />
            <div>
              <p className="cn-eyebrow">حجز جلسة</p>
              <h1>جلسة مع {m.name}</h1>
              <p className="cn-title">{m.title}</p>
            </div>
          </div>
          {m.intro && <p className="cn-bio">{m.intro}</p>}
          <ul className="cn-chips">
            <li>⏱ مدة الجلسة: نصف ساعة</li>
            <li>🏢 حضوري في فاب لاب الأحساء</li>
            <li>📅 الرد خلال 3 أيام</li>
          </ul>
        </section>

        <form className="cn-form" onSubmit={submit} noValidate>
          <section className="cn-card" ref={refs.you} aria-labelledby="ms-h-you">
            <h2 id="ms-h-you"><span className="cn-n">1</span> بياناتك</h2>
            <div className="cn-grid">
              <div className="cn-field wide">
                <label htmlFor="ms-name">الاسم الكامل</label>
                <input id="ms-name" value={v.name} onChange={(e) => set('name', e.target.value)} autoComplete="name" maxLength={120} />
              </div>
              <div className="cn-field">
                <label htmlFor="ms-nid">رقم الهوية أو الإقامة</label>
                <input id="ms-nid" dir="ltr" inputMode="numeric" value={v.nationalId} onChange={(e) => set('nationalId', e.target.value)} maxLength={15} autoComplete="off" />
              </div>
              <div className="cn-field">
                <label htmlFor="ms-phone">رقم الجوال</label>
                <input id="ms-phone" dir="ltr" inputMode="tel" placeholder="05xxxxxxxx" value={v.phone} onChange={(e) => set('phone', e.target.value)} autoComplete="tel" maxLength={16} />
              </div>
              <div className="cn-field">
                <label htmlFor="ms-email">البريد الإلكتروني</label>
                <input id="ms-email" dir="ltr" type="email" value={v.email} onChange={(e) => set('email', e.target.value)} autoComplete="email" maxLength={200} />
              </div>
              <div className="cn-field">
                <label htmlFor="ms-entity">الجهة أو المنشأة (اختياري)</label>
                <input id="ms-entity" value={v.entity} onChange={(e) => set('entity', e.target.value)} placeholder="جامعة، شركة، جهة حكومية…" maxLength={200} />
              </div>
              <div className="cn-field">
                <label htmlFor="ms-job">الصفة أو المسمى (اختياري)</label>
                <input id="ms-job" value={v.jobTitle} onChange={(e) => set('jobTitle', e.target.value)} placeholder="مدير إدارة، طالب، رائد أعمال…" maxLength={120} />
              </div>
            </div>
            <Err at="you" />
          </section>

          <section className="cn-card" ref={refs.topic} aria-labelledby="ms-h-topic">
            <h2 id="ms-h-topic"><span className="cn-n">2</span> موضوع الجلسة</h2>
            <div className="cn-options" role="radiogroup" aria-labelledby="ms-h-topic">
              {TOPICS.map(t => (
                <label key={t.key} className={`cn-option${v.topic === t.key ? ' on' : ''}`}>
                  <input type="radio" name="topic" value={t.key} checked={v.topic === t.key} onChange={() => set('topic', t.key)} />
                  <span className="cn-o-ico" aria-hidden="true">{t.icon}</span>
                  <span><b>{t.label}</b><small>{t.hint}</small></span>
                </label>
              ))}
            </div>
            <Err at="topic" />
          </section>

          <section className="cn-card" ref={refs.req} aria-labelledby="ms-h-req">
            <h2 id="ms-h-req"><span className="cn-n">3</span> تفاصيل الطلب</h2>
            <div className="cn-field">
              <label htmlFor="ms-subject">عنوان الطلب</label>
              <input id="ms-subject" value={v.subject} onChange={(e) => set('subject', e.target.value)} placeholder="مثال: مقترح شراكة لتدريب طلاب الجامعة" maxLength={200} />
            </div>
            <div className="cn-field">
              <label htmlFor="ms-details">ما الذي تحتاجه من الجلسة؟</label>
              <textarea id="ms-details" rows={6} value={v.details} onChange={(e) => set('details', e.target.value)} maxLength={3000}
                placeholder="اشرح طلبك باختصار: الخلفية، وما تريد مناقشته، والنتيجة التي تتطلع إليها." />
              <div className="cn-sub"><span>كلما كانت التفاصيل أوضح كانت المراجعة أسرع.</span><span className={detailsLen && detailsLen < 20 ? 'warn' : ''}>{detailsLen} / 3000</span></div>
            </div>
            <div className="cn-field" style={{ maxWidth: 260 }}>
              <label htmlFor="ms-att">عدد الحضور معك (بما فيهم أنت)</label>
              <select id="ms-att" value={v.attendees} onChange={(e) => set('attendees', Number(e.target.value))}>
                {[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n === 1 ? 'شخص واحد' : n === 2 ? 'شخصان' : `${n} أشخاص`}</option>)}
              </select>
            </div>
            <Err at="req" />
          </section>

          <section className="cn-card" ref={refs.slot} aria-labelledby="ms-h-slot">
            <h2 id="ms-h-slot"><span className="cn-n">4</span> الموعد</h2>
            {!info.days?.length ? (
              <p className="cn-empty">لا توجد مواعيد متاحة حاليًا — عُد لاحقًا.</p>
            ) : (
              <>
                <p className="cn-muted">اختر اليوم ثم الوقت — المواعيد بتوقيت السعودية، ومدة الجلسة نصف ساعة.</p>
                <div className="cn-days" role="listbox" aria-label="اليوم">
                  {info.days.map(d => (
                    <button key={d.date} type="button" role="option" aria-selected={v.date === d.date} className={`cn-day${v.date === d.date ? ' on' : ''}`}
                      onClick={() => setV(s => ({ ...s, date: d.date, startTime: d.slots.some(x => x.start === s.startTime) ? s.startTime : '' }))}>
                      <small>{weekdayShort(d.date)}</small><b>{dayNum(d.date)}</b><small>{monthShort(d.date)}</small>
                      <em>{d.slots.length} {arSlots(d.slots.length)}</em>
                    </button>
                  ))}
                </div>
                {day && (
                  <div className="cn-times" role="listbox" aria-label={`الأوقات المتاحة ${dayMid(day.date)}`}>
                    {day.slots.map(s => (
                      <button key={s.start} type="button" role="option" aria-selected={v.startTime === s.start} className={`cn-time${v.startTime === s.start ? ' on' : ''}`} onClick={() => set('startTime', s.start)}>
                        {timeAr(s.start)}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
            <Err at="slot" />
          </section>

          <section className="cn-card cn-submit" ref={refs.ack}>
            {v.date && v.startTime && (
              <div className="cn-summary">
                <span>طلبك:</span>
                <b>{dayMid(v.date)} · {timeAr(v.startTime)}</b>
                <span>🏢 حضوري</span>
              </div>
            )}
            <label className="cn-ack">
              <input type="checkbox" checked={v.ack} onChange={(e) => set('ack', e.target.checked)} />
              <span>أعلم أن الجلسة <b>حضورية في فاب لاب الأحساء</b> ومدتها نصف ساعة، وأتعهد بالحضور في الموعد، وأن الطلب يُراجع ويصلني الرد على بريدي خلال 3 أيام.</span>
            </label>
            <Err at="ack" />
            <button type="submit" className="cn-btn big" disabled={sending}>{sending ? 'جارٍ الإرسال…' : 'إرسال الطلب'}</button>
          </section>
        </form>
      </main>
      <footer className="cn-foot">فاب لاب الأحساء — مؤسسة عبدالمنعم الراشد الإنسانية</footer>
    </div>
  );
};

export default ManagerSessionBooking;
