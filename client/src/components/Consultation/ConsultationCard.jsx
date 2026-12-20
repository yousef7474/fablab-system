import React, { useRef, useState } from 'react';
import QRCode from 'react-qr-code';
import { Avatar } from './ConsultationBooking';
import { dayMid, slotText, photoUrl, MODES } from './consultShared';

const FONT = '"Readex Pro", "IBM Plex Sans Arabic", Tahoma, sans-serif';
const loadImg = (src, cors) => new Promise((resolve, reject) => {
  const img = new Image();
  if (cors) img.crossOrigin = 'anonymous';
  img.onload = () => resolve(img);
  img.onerror = reject;
  img.src = src;
});
const rounded = (ctx, x, y, w, h, r) => {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
};
// Fits text on one line: shrinks the font down to min, then cuts with «…».
const fitText = (ctx, text, x, y, maxW, weight, size, min = 11) => {
  let s = size;
  ctx.font = `${weight} ${s}px ${FONT}`;
  while (ctx.measureText(text).width > maxW && s > min) { s -= 1; ctx.font = `${weight} ${s}px ${FONT}`; }
  let t = text;
  while (ctx.measureText(t).width > maxW && t.length > 2) t = `${t.slice(0, -2)}…`;
  ctx.fillText(t, x, y);
};

// The card drawn on a canvas (360×560 at 3×) → PNG, for the phone's photos.
const drawCard = async (d, qrSvg) => {
  const S = 3; const W = 360; const H = 560;
  const cv = document.createElement('canvas');
  cv.width = W * S; cv.height = H * S;
  const ctx = cv.getContext('2d');
  ctx.scale(S, S);
  try { await document.fonts?.ready; } catch { /* ignore */ }
  ctx.fillStyle = '#eef1f7'; ctx.fillRect(0, 0, W, H);
  rounded(ctx, 8, 8, W - 16, H - 16, 22); ctx.save(); ctx.clip();
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  const g = ctx.createLinearGradient(W, 0, 0, 110);
  g.addColorStop(0, '#10203a'); g.addColorStop(0.65, '#1f3d63'); g.addColorStop(1, '#2A4F7C');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, 104);
  ctx.fillStyle = '#EE2329'; ctx.fillRect(0, 104, W, 4);
  let hx = W - 28;
  try {
    const logo = await loadImg('/fablab.png');
    const lh = 40; const lw = Math.min(90, (logo.width / logo.height) * lh);
    ctx.save(); ctx.filter = 'brightness(0) invert(1)'; ctx.drawImage(logo, W - 26 - lw, 32, lw, lh); ctx.restore();
    hx = W - 26 - lw - 14;
  } catch { /* no logo */ }
  ctx.direction = 'rtl'; ctx.textAlign = 'right'; ctx.fillStyle = '#fff';
  ctx.font = `700 19px ${FONT}`; ctx.fillText('بطاقة استشارة', hx, 50);
  ctx.font = `400 12px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.fillText(`فاب لاب الأحساء · ${d.no}`, hx, 72);
  // consultant
  let px = W - 28;
  if (d.consultant.photo) {
    try {
      const ph = await loadImg(photoUrl(d.consultant.photo), true);
      ctx.save(); ctx.beginPath(); ctx.arc(W - 28 - 26, 150, 26, 0, Math.PI * 2); ctx.clip();
      const s = Math.min(ph.width, ph.height);
      ctx.drawImage(ph, (ph.width - s) / 2, (ph.height - s) / 2, s, s, W - 28 - 52, 124, 52, 52); ctx.restore();
      px = W - 28 - 64;
    } catch { /* photo not drawable */ }
  }
  ctx.fillStyle = '#8f9cb3'; ctx.font = `400 11.5px ${FONT}`; ctx.fillText('استشارة مع', px, 138);
  ctx.fillStyle = '#0f1b2d'; fitText(ctx, d.consultant.name, px, 160, px - 28, 700, 16);
  ctx.fillStyle = '#5f6c82'; fitText(ctx, d.consultant.title || '', px, 178, px - 28, 400, 11.5);
  // beneficiary + when
  ctx.fillStyle = '#f6f8fc'; rounded(ctx, 24, 196, W - 48, 132, 14); ctx.fill();
  ctx.fillStyle = '#8f9cb3'; ctx.font = `400 11.5px ${FONT}`; ctx.fillText('المستفيد', W - 38, 220);
  ctx.fillStyle = '#0f1b2d'; fitText(ctx, d.name, W - 38, 245, W - 76, 700, 19, 13);
  ctx.fillStyle = '#8f9cb3'; ctx.font = `400 11.5px ${FONT}`; ctx.fillText('الموعد', W - 38, 274);
  ctx.fillStyle = '#0f1b2d'; fitText(ctx, dayMid(d.date), W - 38, 296, W - 76, 700, 15);
  ctx.fillStyle = '#1f3d63'; fitText(ctx, `${slotText(d)} · ${MODES[d.mode].label}`, W - 38, 316, W - 76, 600, 13.5);
  // QR
  const qrS = 136; const qx = (W - qrS) / 2; const qy = 342;
  try {
    const svg = new XMLSerializer().serializeToString(qrSvg);
    const img = await loadImg(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    ctx.drawImage(img, qx, qy, qrS, qrS);
  } catch { /* no qr */ }
  ctx.textAlign = 'center'; ctx.direction = 'ltr'; ctx.fillStyle = '#0f1b2d';
  ctx.font = `600 14px "JetBrains Mono", ui-monospace, monospace`; ctx.fillText(d.card.code, W / 2, qy + qrS + 21);
  ctx.direction = 'rtl'; ctx.fillStyle = '#5f6c82'; ctx.font = `400 11.5px ${FONT}`;
  ctx.fillText('أبرز البطاقة عند الدخول — على الجوال أو مطبوعة', W / 2, H - 24);
  ctx.restore();
  return new Promise(resolve => cv.toBlob(resolve, 'image/png'));
};

/**
 * The consultation card of an accepted in-person consultation: shown on the
 * phone or printed, its QR is scanned at the attendance station.
 */
const ConsultationCard = ({ data }) => {
  const qrRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const save = async () => {
    setBusy(true); setMsg('');
    try {
      const blob = await drawCard(data, qrRef.current?.querySelector('svg'));
      if (!blob) throw new Error('no image');
      const file = new File([blob], `بطاقة-استشارة-${data.no}.png`, { type: 'image/png' });
      const phone = window.matchMedia?.('(pointer: coarse)').matches;
      if (phone && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'بطاقة الاستشارة' }).catch(() => {});
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = file.name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        setMsg('حُفظت البطاقة في التنزيلات');
      }
    } catch {
      setMsg('تعذّر حفظ الصورة — التقط لقطة شاشة للبطاقة بدلًا من ذلك');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="cn-print" aria-label="بطاقة الاستشارة">
      <div className="cnx">
        <div className="cnx-band">
          <img src="/fablab.png" alt="فاب لاب" className="cnx-logo" />
          <div className="cnx-head"><b>بطاقة استشارة</b><small>فاب لاب الأحساء · <span className="mono">{data.no}</span></small></div>
        </div>
        <div className="cnx-body">
          <div className="cnx-with">
            <Avatar photo={data.consultant.photo} name={data.consultant.name} size={52} />
            <div><small>استشارة مع</small><b>{data.consultant.name}</b><small>{data.consultant.title}</small></div>
          </div>
          <div className="cnx-box">
            <small>المستفيد</small><b className="cnx-name">{data.name}</b>
            <small>الموعد</small><b>{dayMid(data.date)}</b><span className="cnx-slot">{slotText(data)} · {MODES[data.mode].label}</span>
          </div>
          <div className="cnx-qr" ref={qrRef}>
            <QRCode value={data.card.code} size={150} level="M" />
            <span className="mono" dir="ltr">{data.card.code}</span>
          </div>
          <p className="cnx-foot">أبرز البطاقة عند الدخول — على الجوال أو مطبوعة</p>
        </div>
      </div>
      <div className="cn-card-actions">
        <button type="button" className="cn-btn" onClick={save} disabled={busy}>{busy ? 'جارٍ التجهيز…' : '⬇ حفظ البطاقة صورة'}</button>
        <button type="button" className="cn-btn ghost" onClick={() => window.print()}>🖨 طباعة</button>
      </div>
      {msg && <p className="cn-muted small" role="status">{msg}</p>}
    </section>
  );
};

export default ConsultationCard;
