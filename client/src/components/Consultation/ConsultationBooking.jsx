import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../config/api';
import {
  TOPICS, MODES, photoUrl, errMsg, durText, timeAr, dayMid, weekdayShort, dayNum, monthShort
} from './consultShared';
import './Consultation.css';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const digits = (v) => String(v || '').replace(/[٠-٩]/g, ch => '٠١٢٣٤٥٦٧٨٩'.indexOf(ch)).replace(/\D/g, '');
const blank = { topic: '', patentNumber: '', ideaTitle: '', ideaSummary: '', mode: '', date: '', startTime: '', name: '', nationalId: '', phone: '', email: '', entity: '', ack: false };

export const Avatar = ({ photo, name, size = 96 }) => {
  const [broken, setBroken] = useState(false);
  const letters = String(name || '').replace(/^(م|د|أ)\.\s*/, '').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join(' ');
  return photo && !broken
    ? <img className="cn-avatar" src={photoUrl(photo)} alt={name} width={size} height={size} style={{ width: size, height: size }} onError={() => setBroken(true)} />
    : <span className="cn-avatar cn-initials" style={{ width: size, height: size, fontSize: size / 3 }} aria-hidden="true">{letters}</span>;
};

/**
 * /consultation — book a consultation with the consultation engineer
 * (براءات الاختراع وأصالة الفكرة): topic, the idea, in person or remote, a
 * free slot from his schedule, then the person's details. The request is
 * reviewed within 3 working days; the answer comes by email.
 */
const ConsultationBooking = () => {
  const [info, setInfo] = useState(null);
  const [v, setV] = useState(blank);
  const [error, setError] = useState(null); // { text, at }
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(null);
  const refs = { topic: useRef(null), idea: useRef(null), mode: useRef(null), slot: useRef(null), you: useRef(null), ack: useRef(null) };

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/consultations/public/info');
      setInfo(data);
      return data;
    } catch (err) {
      setInfo({ available: false, failed: true });
      return null;
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { document.title = 'استشارة براءات الاختراع وأصالة الأفكار — فاب لاب الأحساء'; }, []);

  const set = (k, x) => { setV(s => ({ ...s, [k]: x })); if (error) setError(null); };
  const day = useMemo(() => (info?.days || []).find(d => d.date === v.date), [info, v.date]);
  const summaryLen = v.ideaSummary.trim().length;

  const check = () => {
    if (!v.topic) return ['اختر موضوع الاستشارة', 'topic'];
    if (v.ideaTitle.trim().length < 3) return ['اكتب عنوان فكرتك أو ابتكارك', 'idea'];
    if (summaryLen < 20) return ['صف فكرتك باختصار (20 حرفًا على الأقل)', 'idea'];
    if (!v.mode) return ['اختر نوع الاستشارة: حضوري أو عن بعد', 'mode'];
    if (!v.date || !v.startTime) return ['اختر يوم الاستشارة ووقتها', 'slot'];
    if (v.name.trim().split(/\s+/).length < 2) return ['اكتب اسمك الكامل (الاسم الأول واسم العائلة)', 'you'];
    if (!/^\d{7,15}$/.test(digits(v.nationalId))) return ['رقم الهوية أو الإقامة غير صحيح', 'you'];
    if (digits(v.phone).length < 9) return ['رقم الجوال غير صحيح', 'you'];
    if (!EMAIL_RE.test(v.email.trim())) return ['البريد الإلكتروني غير صحيح — عليه يصلك الرد', 'you'];
    if (!v.ack) return ['أكّد أن طلبك يخص براءات الاختراع أو أصالة الفكرة', 'ack'];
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
      const { data } = await api.post('/consultations/public', { ...v, nationalId: digits(v.nationalId), email: v.email.trim() });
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
      <Link to="/" className="cn-brand"><img src="/fablab.png" alt="" /><span>فاب لاب الأحساء</span></Link>
      <Link to="/" className="cn-back">→ صفحة التسجيل</Link>
    </header>
  );
  if (!info) return <div className="cn" dir="rtl">{top}<main className="cn-wrap"><div className="cn-spin" aria-label="جارٍ التحميل" /></main></div>;
  if (!info.available) {
    return (
      <div className="cn" dir="rtl" lang="ar">{top}
        <main className="cn-wrap"><section className="cn-card cn-center">
          <span className="cn-big" aria-hidden="true">💡</span>
          <h1>خدمة الاستشارات غير متاحة حاليًا</h1>
          <p>{info.failed ? 'تعذّر تحميل الصفحة — تحقق من اتصالك وحاول مرة أخرى.' : 'نعمل على تجهيز مواعيد الاستشارات — عُد قريبًا.'}</p>
          <Link className="cn-btn ghost" to="/">العودة إلى صفحة التسجيل</Link>
        </section></main>
      </div>
    );
  }
  const c = info.consultant;

  if (done) {
    return (
      <div className="cn" dir="rtl" lang="ar">{top}
        <main className="cn-wrap">
          <section className="cn-card cn-done" role="status">
            <span className="cn-check" aria-hidden="true">✓</span>
            <h1>استلمنا طلبك</h1>
            <p className="cn-no">رقم الطلب <b className="mono">{done.no}</b></p>
            <p>سيُراجع {c.name} طلبك <b>خلال 3 أيام عمل</b>، ويصلك الرد بالقبول أو الرفض على بريدك <b dir="ltr">{v.email.trim()}</b>{done.emailed ? '' : ' (إن لم تصلك رسالة الاستلام فتابع الطلب من الرابط أدناه)'}.</p>
            <ul className="cn-done-list">
              <li>📅 {dayMid(v.date)} · {timeAr(v.startTime)}</li>
              <li>{MODES[v.mode].icon} {MODES[v.mode].long}</li>
            </ul>
            <p className="cn-muted">عند القبول: {v.mode === 'remote' ? 'يصلك رابط الاجتماع الأونلاين.' : 'تصلك بطاقة الاستشارة لتُبرزها عند الدخول.'}</p>
            <Link className="cn-btn" to={`/consultation/${done.token}`}>متابعة طلبك</Link>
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
            <Avatar photo={c.photo} name={c.name} size={104} />
            <div>
              <p className="cn-eyebrow">استشارة متخصصة</p>
              <h1>استشارة مع {c.name}</h1>
              <p className="cn-title">{c.title}</p>
            </div>
          </div>
          {c.bio && <p className="cn-bio">{c.bio}</p>}
          <div className="cn-scope">
            <b>لمن هذه الخدمة؟</b>
            <p>هذه الاستشارة مخصصة لأصالة الابتكارات وأفكار المشاريع: <b>لأصحاب براءات الاختراع، والراغبين في التقديم عليها، ولمناقشة أصالة الفكرة</b> وما يميّزها عن الموجود.</p>
            <p className="cn-scope-alt">للاستشارات التقنية العامة أو حجز الأجهزة اختر «استشارة تقنية وحجز الأجهزة» من <Link to="/">صفحة التسجيل</Link>.</p>
          </div>
          <ul className="cn-chips">
            <li>⏱ مدة الاستشارة: {durText(info.slotMin)}</li>
            <li>📅 الرد خلال 3 أيام عمل</li>
            <li>🏢 حضوري أو 💻 عن بعد</li>
          </ul>
        </section>

        <form className="cn-form" onSubmit={submit} noValidate>
          <section className="cn-card" ref={refs.topic} aria-labelledby="cn-h-topic">
            <h2 id="cn-h-topic"><span className="cn-n">1</span> موضوع الاستشارة</h2>
            <div className="cn-options" role="radiogroup" aria-labelledby="cn-h-topic">
              {TOPICS.map(t => (
                <label key={t.key} className={`cn-option${v.topic === t.key ? ' on' : ''}`}>
                  <input type="radio" name="topic" value={t.key} checked={v.topic === t.key} onChange={() => set('topic', t.key)} />
                  <span className="cn-o-ico" aria-hidden="true">{t.icon}</span>
                  <span><b>{t.label}</b><small>{t.hint}</small></span>
                </label>
              ))}
            </div>
            {v.topic === 'patent_holder' && (
              <div className="cn-field">
                <label htmlFor="cn-patent">رقم البراءة أو رقم الطلب (اختياري)</label>
                <input id="cn-patent" dir="ltr" value={v.patentNumber} onChange={(e) => set('patentNumber', e.target.value)} placeholder="SA…" autoComplete="off" />
              </div>
            )}
            <Err at="topic" />
          </section>

          <section className="cn-card" ref={refs.idea} aria-labelledby="cn-h-idea">
            <h2 id="cn-h-idea"><span className="cn-n">2</span> فكرتك</h2>
            <div className="cn-field">
              <label htmlFor="cn-idea-title">عنوان الفكرة أو الابتكار</label>
              <input id="cn-idea-title" value={v.ideaTitle} onChange={(e) => set('ideaTitle', e.target.value)} placeholder="مثال: نظام ري ذكي يعمل بالطاقة الشمسية" maxLength={200} />
            </div>
            <div className="cn-field">
              <label htmlFor="cn-idea-sum">وصف مختصر للفكرة</label>
              <textarea id="cn-idea-sum" rows={5} value={v.ideaSummary} onChange={(e) => set('ideaSummary', e.target.value)} maxLength={2000}
                placeholder="ما المشكلة التي تحلها فكرتك؟ وكيف تعمل باختصار؟ وما الذي يميّزها؟" />
              <div className="cn-sub"><span>💡 يكفي وصف عام لفهم الفكرة — التفاصيل السرية تُناقش في الاستشارة.</span><span className={summaryLen && summaryLen < 20 ? 'warn' : ''}>{summaryLen} / 2000</span></div>
            </div>
            <Err at="idea" />
          </section>

          <section className="cn-card" ref={refs.mode} aria-labelledby="cn-h-mode">
            <h2 id="cn-h-mode"><span className="cn-n">3</span> نوع الاستشارة</h2>
            <div className="cn-options two" role="radiogroup" aria-labelledby="cn-h-mode">
              {['onsite', 'remote'].map(k => (
                <label key={k} className={`cn-option${v.mode === k ? ' on' : ''}`}>
                  <input type="radio" name="mode" value={k} checked={v.mode === k} onChange={() => set('mode', k)} />
                  <span className="cn-o-ico" aria-hidden="true">{MODES[k].icon}</span>
                  <span><b>{MODES[k].label}</b><small>{MODES[k].hint}</small></span>
                </label>
              ))}
            </div>
            <Err at="mode" />
          </section>

          <section className="cn-card" ref={refs.slot} aria-labelledby="cn-h-slot">
            <h2 id="cn-h-slot"><span className="cn-n">4</span> الموعد</h2>
            {!info.days?.length ? (
              <p className="cn-empty">لا توجد مواعيد متاحة حاليًا — يحدد المهندس مواعيده قريبًا، عُد لاحقًا.</p>
            ) : (
              <>
                <p className="cn-muted">اختر اليوم ثم الوقت — المواعيد بتوقيت السعودية.</p>
                <div className="cn-days" role="listbox" aria-label="اليوم">
                  {info.days.map(d => (
                    <button key={d.date} type="button" role="option" aria-selected={v.date === d.date} className={`cn-day${v.date === d.date ? ' on' : ''}`}
                      onClick={() => setV(s => ({ ...s, date: d.date, startTime: d.slots.some(x => x.start === s.startTime) ? s.startTime : '' }))}>
                      <small>{weekdayShort(d.date)}</small><b>{dayNum(d.date)}</b><small>{monthShort(d.date)}</small>
                      <em>{d.slots.length} {d.slots.length === 1 ? 'موعد' : d.slots.length === 2 ? 'موعدان' : d.slots.length <= 10 ? 'مواعيد' : 'موعدًا'}</em>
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

          <section className="cn-card" ref={refs.you} aria-labelledby="cn-h-you">
            <h2 id="cn-h-you"><span className="cn-n">5</span> بياناتك</h2>
            <div className="cn-grid">
              <div className="cn-field wide">
                <label htmlFor="cn-name">الاسم الكامل</label>
                <input id="cn-name" value={v.name} onChange={(e) => set('name', e.target.value)} autoComplete="name" maxLength={120} />
              </div>
              <div className="cn-field">
                <label htmlFor="cn-nid">رقم الهوية أو الإقامة</label>
                <input id="cn-nid" dir="ltr" inputMode="numeric" value={v.nationalId} onChange={(e) => set('nationalId', e.target.value)} maxLength={15} autoComplete="off" />
              </div>
              <div className="cn-field">
                <label htmlFor="cn-phone">رقم الجوال</label>
                <input id="cn-phone" dir="ltr" inputMode="tel" placeholder="05xxxxxxxx" value={v.phone} onChange={(e) => set('phone', e.target.value)} autoComplete="tel" maxLength={16} />
              </div>
              <div className="cn-field">
                <label htmlFor="cn-email">البريد الإلكتروني</label>
                <input id="cn-email" dir="ltr" type="email" value={v.email} onChange={(e) => set('email', e.target.value)} autoComplete="email" maxLength={200} />
              </div>
              <div className="cn-field">
                <label htmlFor="cn-entity">الجهة أو التخصص (اختياري)</label>
                <input id="cn-entity" value={v.entity} onChange={(e) => set('entity', e.target.value)} placeholder="طالب هندسة، شركة ناشئة…" maxLength={200} />
              </div>
            </div>
            <Err at="you" />
          </section>

          <section className="cn-card cn-submit" ref={refs.ack}>
            {v.date && v.startTime && v.mode && (
              <div className="cn-summary">
                <span>طلبك:</span>
                <b>{dayMid(v.date)} · {timeAr(v.startTime)}</b>
                <span>{MODES[v.mode].icon} {MODES[v.mode].label}</span>
              </div>
            )}
            <label className="cn-ack">
              <input type="checkbox" checked={v.ack} onChange={(e) => set('ack', e.target.checked)} />
              <span>أؤكد أن طلبي يخص <b>براءة اختراع أو أصالة فكرة أو ابتكار</b>، وأعلم أن الطلب يُراجع خلال 3 أيام عمل وقد يُقبل أو يُرفض، ويصلني الرد على بريدي.</span>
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

export default ConsultationBooking;
