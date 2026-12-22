import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import api from '../../../config/api';
import { errMsg, useArt } from './certShared';
import './Certificates.css';

// Choosing a certificate's design, as a gallery of the designs' images:
// the added designs newest first («الأحدث» on the last uploaded), then the
// built-in FabLab design. The list refreshes on «تحديث» and whenever the
// page regains focus — a design uploaded in another tab shows up.
//   templates — [{ templateId, name, orientation, artUrl, builtIn, createdAt }]
//   onTemplates(list) — the refreshed list
//   extra — an option before the designs, e.g. { templateId: '', name, note }

// The design a new set of certificates starts with: the last uploaded.
export const newestDesign = (templates) => (templates || [])
  .filter(t => !t.builtIn && t.createdAt)
  .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] || null;

const Thumb = ({ t }) => {
  const src = useArt(t.artUrl || '');
  return (
    <span className={`crt-thumb${t.orientation === 'portrait' ? ' portrait' : ''}`}>
      {src ? <img src={src} alt="" /> : <span className="crt-pick-ph" aria-hidden="true">{t.icon || '🎓'}</span>}
    </span>
  );
};

export default function CertDesignPicker({ value, onChange, templates, onTemplates, label = 'تصميم الشهادة', hint, extra, disabled = false }) {
  const [busy, setBusy] = useState(false);
  const lid = useId();
  const refresh = useCallback(async (quiet) => {
    if (!onTemplates) return;
    if (!quiet) setBusy(true);
    try {
      const { data } = await api.get('/certificates/meta');
      onTemplates(data.templates || []);
      if (!quiet) toast.success('حُدّثت قائمة التصاميم');
    } catch (err) {
      if (!quiet) toast.error(errMsg(err, 'تعذّر تحديث التصاميم'));
    } finally { if (!quiet) setBusy(false); }
  }, [onTemplates]);
  useEffect(() => {
    const onFocus = () => refresh(true);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);

  const newest = newestDesign(templates);
  const list = useMemo(() => {
    const added = (templates || []).filter(t => !t.builtIn).sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    return [...(extra ? [{ ...extra, isExtra: true }] : []), ...added, ...(templates || []).filter(t => t.builtIn)];
  }, [templates, extra]);
  const known = list.some(t => t.templateId === (value ?? ''));

  return (
    <div className="crt-pick">
      <div className="crt-pick-head">
        <span id={lid}>{label}</span>
        {onTemplates && (
          <button type="button" className="crt-pick-refresh" onClick={() => refresh(false)} disabled={busy} title="إن رفعت تصميمًا للتو ولم يظهر">
            {busy ? 'جارٍ التحديث…' : '↻ تحديث القائمة'}
          </button>
        )}
      </div>
      <div className="crt-pick-list" role="radiogroup" aria-labelledby={lid}>
        {list.map(t => {
          const on = t.templateId === (value ?? '');
          return (
            <button key={t.templateId || 'extra'} type="button" role="radio" aria-checked={on} disabled={disabled}
              className={`crt-pick-item${on ? ' on' : ''}`} onClick={() => onChange(t.templateId)} title={t.name}>
              <Thumb t={t} />
              <b>{t.name}</b>
              <small>
                {newest && t.templateId === newest.templateId && <em>الأحدث</em>}
                {t.isExtra ? (t.note || '') : t.builtIn ? 'أساسي' : t.orientation === 'portrait' ? 'A4 طولي' : 'A4 أفقي'}
              </small>
            </button>
          );
        })}
      </div>
      {!known && <p className="crt-pick-warn">⚠️ التصميم المحفوظ حُذف — ستُطبع الشهادات بالتصميم الأساسي حتى تختار غيره.</p>}
      {hint && <small className="crt-pick-hint">{hint}</small>}
    </div>
  );
}
