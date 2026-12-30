import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import QRCode from 'react-qr-code';
import api from '../../config/api';
import { Avatar } from '../Consultation/ConsultationBooking';
import { errMsg, dayMid, timeAr, shortAt } from './msShared';
import '../Consultation/Consultation.css';

const HEAD = {
  review: { icon: '⏳', title: 'طلبك قيد المراجعة' },
  approved: { icon: '✓', title: 'تم قبول طلبك' },
  rejected: { icon: '✕', title: 'لم يُقبل طلبك' },
  cancelled: { icon: '✕', title: 'أُلغيت الجلسة' }
};
const STATE_CLASS = { review: 'pending', approved: 'accepted', rejected: 'rejected', cancelled: 'cancelled' };

/**
 * /manager-session/request/:token — the beneficiary's page of a session
 * request: its state, the manager's note or the reason, and when approved
 * the QR code shown at the entrance (the same as in the email).
 */
const ManagerSessionStatus = () => {
  const { token } = useParams();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get(`/manager-sessions/public/request/${encodeURIComponent(token)}`)
      .then(r => setD(r.data))
      .catch(err => setError(errMsg(err, 'تعذّر تحميل الطلب')));
  }, [token]);
  useEffect(() => { document.title = d ? `طلب الجلسة ${d.no} — فاب لاب الأحساء` : 'طلب جلسة — فاب لاب الأحساء'; }, [d]);

  const top = (
    <header className="cn-top">
      <span className="cn-brand"><img src="/fablab.png" alt="" /><span>فاب لاب الأحساء</span></span>
    </header>
  );
  if (error) return <div className="cn" dir="rtl" lang="ar">{top}<main className="cn-wrap"><section className="cn-card cn-center"><span className="cn-big" aria-hidden="true">🔗</span><h1>الرابط غير صالح</h1><p>{error}</p></section></main></div>;
  if (!d) return <div className="cn" dir="rtl">{top}<main className="cn-wrap"><div className="cn-spin" aria-label="جارٍ التحميل" /></main></div>;

  const h = HEAD[d.status] || HEAD.review;
  const sub = {
    review: `يُراجع طلبك ويصلك الرد على بريدك خلال 3 أيام من تاريخه (${shortAt(d.createdAt)}). الموعد محجوز لك حتى يصدر القرار.`,
    approved: 'يرجى الحضور في الموعد إلى فاب لاب الأحساء، وإبراز رمز QR أدناه (أو في البريد) من جوالك عند الدخول — لا حاجة للطباعة.',
    rejected: 'يمكنك طلب موعد آخر.',
    cancelled: 'يمكنك طلب موعد آخر.'
  }[d.status];
  return (
    <div className="cn" dir="rtl" lang="ar">{top}
      <main className="cn-wrap">
        <section className="cn-card cn-status-card">
          <div className="cn-person sm">
            <Avatar photo={null} name={d.manager.name} size={64} />
            <div>
              <p className="cn-eyebrow">طلب جلسة · <span className="mono">{d.no}</span></p>
              <h1>جلسة مع {d.manager.name}</h1>
              <p className="cn-title">{d.manager.title}</p>
            </div>
          </div>
          <div className={`cn-state ${STATE_CLASS[d.status] || 'pending'}`} role="status">
            <span className="cn-state-ico" aria-hidden="true">{h.icon}</span>
            <div><b>{h.title}</b><span>{sub}</span></div>
          </div>
          {d.reason && <div className="cn-note red"><b>السبب</b><p>{d.reason}</p></div>}
          <ul className="cn-facts">
            <li><span>المستفيد</span><b>{d.name}</b></li>
            <li><span>الموعد</span><b>{dayMid(d.date)} · {timeAr(d.startTime)} – {timeAr(d.endTime)}</b></li>
            <li><span>المدة</span><b>نصف ساعة — حضوري</b></li>
            <li><span>الموضوع</span><b>{d.topicLabel}</b></li>
            <li><span>عنوان الطلب</span><b>{d.subject}</b></li>
            {d.attendees > 1 && <li><span>عدد الحضور</span><b>{d.attendees}</b></li>}
          </ul>
          {d.note && <div className="cn-note"><b>ملاحظة {d.manager.name}</b><p>{d.note}</p></div>}
          {d.card && (
            <div className="cn-meet" style={{ textAlign: 'center' }}>
              <div style={{ display: 'inline-block', background: '#fff', padding: 14, borderRadius: 16 }}>
                <QRCode value={d.card.code} size={190} level="M" />
              </div>
              <p className="mono" dir="ltr" style={{ margin: '8px 0 0', fontSize: 16 }}>{d.card.code}</p>
              <p className="cn-muted small">رمز الدخول لجلستك — أبرزه عند الدخول ليُسجَّل حضورك.</p>
            </div>
          )}
          {d.bookLink && <a className="cn-btn" href={d.bookLink}>طلب موعد آخر</a>}
          {d.checkInAt && <p className="cn-muted small">✓ سُجّل حضورك {shortAt(d.checkInAt)}</p>}
        </section>
      </main>
      <footer className="cn-foot">فاب لاب الأحساء — مؤسسة عبدالمنعم الراشد الإنسانية</footer>
    </div>
  );
};

export default ManagerSessionStatus;
