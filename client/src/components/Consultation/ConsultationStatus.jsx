import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api from '../../config/api';
import ConsultationCard from './ConsultationCard';
import { Avatar } from './ConsultationBooking';
import { MODES, TOPIC_AR, errMsg, dayMid, slotText, durText, shortAt } from './consultShared';
import './Consultation.css';

const HEAD = {
  pending: { icon: '⏳', title: 'طلبك قيد المراجعة' },
  accepted: { icon: '✓', title: 'تم قبول طلبك' },
  rejected: { icon: '✕', title: 'لم يُقبل طلبك' },
  cancelled: { icon: '✕', title: 'أُلغيت الاستشارة' }
};

/**
 * /consultation/:token — the beneficiary's page of a consultation request:
 * its state, the engineer's note or reason, the meeting link (remote) or the
 * consultation card to show at the entrance (in person).
 */
const ConsultationStatus = () => {
  const { token } = useParams();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get(`/consultations/public/request/${encodeURIComponent(token)}`)
      .then(r => setD(r.data))
      .catch(err => setError(errMsg(err, 'تعذّر تحميل الطلب')));
  }, [token]);
  useEffect(() => { document.title = d ? `طلب الاستشارة ${d.no} — فاب لاب الأحساء` : 'طلب استشارة — فاب لاب الأحساء'; }, [d]);

  const top = (
    <header className="cn-top">
      <Link to="/" className="cn-brand"><img src="/fablab.png" alt="" /><span>فاب لاب الأحساء</span></Link>
    </header>
  );
  if (error) return <div className="cn" dir="rtl" lang="ar">{top}<main className="cn-wrap"><section className="cn-card cn-center"><span className="cn-big" aria-hidden="true">🔗</span><h1>الرابط غير صالح</h1><p>{error}</p><Link className="cn-btn ghost" to="/consultation">صفحة الاستشارات</Link></section></main></div>;
  if (!d) return <div className="cn" dir="rtl">{top}<main className="cn-wrap"><div className="cn-spin" aria-label="جارٍ التحميل" /></main></div>;

  const h = HEAD[d.status] || HEAD.pending;
  const accepted = d.status === 'accepted';
  const changed = accepted && d.mode !== d.requestedMode;
  const sub = {
    pending: `يُراجع ${d.consultant.name} طلبك خلال 3 أيام عمل من تاريخه (${shortAt(d.createdAt)})، ويصلك الرد بالقبول أو الرفض على بريدك.`,
    accepted: d.mode === 'remote' ? 'الاستشارة عن بعد — ادخل من رابط الاجتماع في الموعد.' : 'يرجى الحضور في الموعد إلى فاب لاب الأحساء، وإبراز بطاقة الاستشارة أدناه عند الدخول.',
    rejected: 'يمكنك تسجيل طلب جديد في موعد آخر.',
    cancelled: 'يمكنك تسجيل طلب جديد في موعد آخر.'
  }[d.status];
  return (
    <div className="cn" dir="rtl" lang="ar">{top}
      <main className="cn-wrap">
        <section className="cn-card cn-status-card">
          <div className="cn-person sm">
            <Avatar photo={d.consultant.photo} name={d.consultant.name} size={64} />
            <div>
              <p className="cn-eyebrow">طلب استشارة · <span className="mono">{d.no}</span></p>
              <h1>استشارة مع {d.consultant.name}</h1>
              <p className="cn-title">{d.consultant.title}</p>
            </div>
          </div>
          <div className={`cn-state ${d.status}`} role="status">
            <span className="cn-state-ico" aria-hidden="true">{h.icon}</span>
            <div><b>{h.title}</b><span>{sub}</span></div>
          </div>
          {d.reason && <div className="cn-note red"><b>السبب</b><p>{d.reason}</p></div>}
          <ul className="cn-facts">
            <li><span>المستفيد</span><b>{d.name}</b></li>
            <li><span>الموعد</span><b>{dayMid(d.date)} · {slotText(d)}</b></li>
            <li><span>المدة</span><b>{durText(d.durationMin)}</b></li>
            <li><span>نوع الاستشارة</span><b>{MODES[d.mode].icon} {MODES[d.mode].long}</b></li>
            <li><span>الموضوع</span><b>{TOPIC_AR[d.topic]}</b></li>
            <li><span>الفكرة</span><b>{d.ideaTitle}</b></li>
          </ul>
          {changed && <div className="cn-note amber"><b>تغيير نوع الاستشارة</b><p>غيّر المهندس نوع الاستشارة من «{MODES[d.requestedMode].label}» إلى «{MODES[d.mode].label}».</p></div>}
          {d.note && <div className="cn-note"><b>ملاحظة {d.consultant.name}</b><p>{d.note}</p></div>}
          {accepted && d.mode === 'remote' && d.meetLink && (
            <div className="cn-meet">
              <a className="cn-btn big" href={d.meetLink}>🎥 صفحة الاجتماع والانضمام</a>
              <p className="cn-muted small">يُفتح زر الانضمام قبل الموعد بنصف ساعة، ويعمل من المتصفح أو تطبيق Jitsi Meet دون حساب. بعد الاجتماع يمكنك تقييمه من الصفحة نفسها.</p>
            </div>
          )}
          {['rejected', 'cancelled'].includes(d.status) && <Link className="cn-btn" to="/consultation">تسجيل طلب جديد</Link>}
          {accepted && d.checkInAt && <p className="cn-muted small">✓ سُجّل حضورك {shortAt(d.checkInAt)}</p>}
        </section>
        {d.card && <ConsultationCard data={d} />}
      </main>
      <footer className="cn-foot">فاب لاب الأحساء — مؤسسة عبدالمنعم الراشد الإنسانية</footer>
    </div>
  );
};

export default ConsultationStatus;
