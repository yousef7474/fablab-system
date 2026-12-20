import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import api from '../../config/api';
import { errMsg, whenText, durText, sizeText, arCount } from './meetShared';
import './MeetPage.css';

const API_URL = process.env.NODE_ENV === 'production' ? '/api' : (process.env.REACT_APP_API_URL || 'http://localhost:5000/api');
const LABELS = ['', 'ضعيف', 'مقبول', 'جيد', 'جيد جدًا', 'ممتاز'];
const JOIN_EARLY = 30 * 60e3;
const AFTER = 60 * 60e3;

const left = (ms) => {
  const m = Math.max(0, Math.round(ms / 60e3));
  const d = Math.floor(m / 1440); const h = Math.floor((m % 1440) / 60); const mm = m % 60;
  const D = d ? arCount(d, ['يوم', 'يومين', 'أيام', 'يومًا']) : '';
  const H = h ? arCount(h, ['ساعة', 'ساعتين', 'ساعات', 'ساعة']) : '';
  const M = mm ? arCount(mm, ['دقيقة', 'دقيقتين', 'دقائق', 'دقيقة']) : '';
  return [D, H, d ? '' : M].filter(Boolean).join(' و') || 'أقل من دقيقة';
};

/**
 * /meet/:token — a beneficiary's own page for an online meeting: when it
 * is, who hosts it, the «join» button (from half an hour before), then
 * the rating of the host and — when shared — the recording.
 */
const MeetPage = () => {
  const { token } = useParams();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [skew, setSkew] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [joining, setJoining] = useState(false);
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/online-meetings/guest/${encodeURIComponent(token)}`);
      setInfo(data);
      setSkew(new Date(data.now).getTime() - Date.now());
    } catch (err) {
      setError(errMsg(err, 'تعذّر تحميل الاجتماع — تحقق من الرابط'));
    }
  }, [token]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t); }, []);
  useEffect(() => { document.title = info ? `${info.meeting.title} — فاب لاب الأحساء` : 'اجتماع أونلاين — فاب لاب الأحساء'; }, [info]);

  // The phase from the clock (the server's time), so the page moves on by itself.
  const phase = useMemo(() => {
    if (!info) return null;
    const m = info.meeting;
    if (m.status === 'cancelled') return 'cancelled';
    if (m.phase === 'after') return 'after';
    const t = now + skew; const start = new Date(m.startsAt).getTime(); const end = start + m.durationMin * 60e3;
    if (t < start - JOIN_EARLY) return 'before';
    if (t > end + AFTER) return 'after';
    return t >= end ? 'after' : 'live';
  }, [info, now, skew]);
  const canRate = info && (info.canRate || (phase !== 'before' && phase !== 'cancelled' && now + skew >= new Date(info.meeting.startsAt).getTime()));

  const join = async () => {
    setJoining(true); setMsg('');
    const w = window.open('', '_blank');
    try {
      const { data } = await api.post(`/online-meetings/guest/${encodeURIComponent(token)}/join`);
      if (w) w.location.href = data.url; else window.location.href = data.url;
      setInfo(i => ({ ...i, joinedAt: i.joinedAt || new Date().toISOString() }));
    } catch (err) {
      if (w) w.close();
      setMsg(errMsg(err, 'تعذّر الانضمام'));
    } finally {
      setJoining(false);
    }
  };
  const rate = async () => {
    if (!rating) { setMsg('اختر عدد النجوم أولًا'); return; }
    setSending(true); setMsg('');
    try {
      const { data } = await api.post(`/online-meetings/guest/${encodeURIComponent(token)}/rate`, { rating, comment });
      setInfo(i => ({ ...i, ...data }));
    } catch (err) {
      setMsg(errMsg(err, 'تعذّر حفظ التقييم'));
    } finally {
      setSending(false);
    }
  };

  if (error) {
    return (
      <div className="mp" dir="rtl" lang="ar">
        <main className="mp-card mp-center"><img src="/fablab.png" alt="فاب لاب" className="mp-logo dark" /><h1>الرابط غير صالح</h1><p>{error}</p></main>
      </div>
    );
  }
  if (!info) return <div className="mp" dir="rtl"><main className="mp-card mp-center"><div className="mp-spin" aria-label="جارٍ التحميل" /></main></div>;

  const m = info.meeting;
  const start = new Date(m.startsAt).getTime();
  const rec = info.recording;
  const recUrl = `${API_URL}/online-meetings/guest/${encodeURIComponent(token)}/recording`;
  const shown = hover || rating;
  return (
    <div className="mp" dir="rtl" lang="ar">
      <main className="mp-card">
        <header className="mp-head">
          <img src="/fablab.png" alt="فاب لاب" className="mp-logo" />
          <span>اجتماع أونلاين · <span className="mono">{m.no}</span></span>
        </header>
        <div className="mp-body">
          <p className="mp-hello">مرحبًا {info.name} 👋</p>
          <h1>{m.title}</h1>
          <ul className="mp-facts">
            <li><span>📅</span><div><small>الموعد</small><b>{whenText(m.startsAt)}</b></div></li>
            <li><span>⏱</span><div><small>المدة</small><b>{durText(m.durationMin)}</b></div></li>
            <li><span>👤</span><div><small>المسؤول</small><b>{m.hostName}</b></div></li>
          </ul>
          {m.description && <p className="mp-desc">{m.description}</p>}

          {phase === 'cancelled' && <div className="mp-box red"><b>أُلغي هذا الاجتماع</b><span>نعتذر — سيتواصل معك فاب لاب لتحديد موعد آخر إن لزم.</span></div>}

          {phase === 'before' && (
            <div className="mp-box">
              <b>يبدأ الاجتماع بعد {left(start - (now + skew))}</b>
              <span>يُفتح زر الدخول قبل الموعد بنصف ساعة. احتفظ بهذا الرابط وعُد إليه في الموعد.</span>
              <button type="button" className="mp-join" disabled>🎥 انضم إلى الاجتماع</button>
            </div>
          )}

          {phase === 'live' && (
            <div className="mp-box go">
              <b>{now + skew < start ? `يبدأ بعد ${left(start - (now + skew))} — يمكنك الدخول الآن` : 'الاجتماع منعقد الآن'}</b>
              <button type="button" className="mp-join" onClick={join} disabled={joining}>{joining ? 'جارٍ الفتح…' : '🎥 انضم إلى الاجتماع'}</button>
              <ul className="mp-tips">
                <li>يُفتح الاجتماع في Jitsi Meet من المتصفح مباشرة، أو من تطبيق Jitsi Meet على الجوال — دون حساب.</li>
                <li>اسمح للمتصفح باستخدام الميكروفون والكاميرا.</li>
                <li>إن ظهرت رسالة انتظار، فالمسؤول سيسمح لك بالدخول خلال لحظات.</li>
              </ul>
            </div>
          )}

          {canRate && (
            <section className="mp-rate" aria-labelledby="mp-rate-title">
              {info.rating ? (
                <div className="mp-thanks">
                  <span className="mp-stars big" aria-label={`${info.rating} من 5`}>{'★★★★★'.slice(0, info.rating)}<i>{'★★★★★'.slice(info.rating)}</i></span>
                  <b>شكرًا لتقييمك!</b>
                  <span>رأيك يساعدنا على تحسين اجتماعاتنا.</span>
                  {info.comment && <q>{info.comment}</q>}
                </div>
              ) : (
                <>
                  <h2 id="mp-rate-title">كيف كان الاجتماع مع {m.hostName}؟</h2>
                  <div className="mp-starbar" role="radiogroup" aria-label="التقييم" onMouseLeave={() => setHover(0)}>
                    {[1, 2, 3, 4, 5].map(n => (
                      <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} — ${LABELS[n]}`}
                        className={n <= shown ? 'on' : ''} onMouseEnter={() => setHover(n)} onFocus={() => setHover(n)} onBlur={() => setHover(0)} onClick={() => setRating(n)}>★</button>
                    ))}
                  </div>
                  <p className="mp-label">{shown ? LABELS[shown] : 'اختر من 1 إلى 5 نجوم'}</p>
                  <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="ملاحظاتك (اختياري): ما الذي أعجبك؟ وما الذي يمكن تحسينه؟" aria-label="ملاحظاتك" maxLength={2000} />
                  <button type="button" className="mp-send" onClick={rate} disabled={sending || !rating}>{sending ? 'جارٍ الإرسال…' : 'إرسال التقييم'}</button>
                </>
              )}
            </section>
          )}

          {rec && (rec.file || rec.url) && (
            <section className="mp-rec">
              <h2>🎬 تسجيل الاجتماع</h2>
              <div className="mp-rec-row">
                {rec.file && <a className="mp-btn" href={`${recUrl}?inline=1`} target="_blank" rel="noopener noreferrer">▶ مشاهدة</a>}
                {rec.file && <a className="mp-btn ghost" href={recUrl}>⬇ تنزيل{rec.size ? ` (${sizeText(rec.size)})` : ''}</a>}
                {rec.url && <a className="mp-btn ghost" href={rec.url} target="_blank" rel="noopener noreferrer">↗ رابط التسجيل</a>}
              </div>
            </section>
          )}

          {msg && <p className="mp-msg" role="alert">{msg}</p>}
        </div>
        <footer className="mp-foot">فاب لاب الأحساء — مؤسسة عبدالمنعم الراشد الإنسانية</footer>
      </main>
    </div>
  );
};

export default MeetPage;
