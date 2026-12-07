import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

// Full-screen layer in the board's theme, rendered at `target` (the
// employee dashboard root on the PM board, else <body>).
export const Layer = ({ target, theme, onClose, wide = true, labelledBy, children }) => {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  return createPortal(
    <div className="tk cu" data-theme={theme} dir="rtl">
      <div className="tk-modal-scrim" onClick={onClose}>
        <div className={`tk-modal${wide ? ' cu-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy} onClick={(e) => e.stopPropagation()}>
          {children}
        </div>
      </div>
    </div>,
    target || document.body
  );
};

// Photos need the bearer token, so they are fetched as blobs (cached for
// the session). Clicking opens the full-size photo.
const cache = new Map();
export const Photo = ({ api, url, alt, onRemove, file, still = false }) => {
  const [src, setSrc] = useState(() => (file ? '' : cache.get(url) || ''));
  const [big, setBig] = useState(false);
  useEffect(() => {
    if (file) {
      const u = URL.createObjectURL(file);
      setSrc(u);
      return () => URL.revokeObjectURL(u);
    }
    let live = true;
    if (!url) return undefined;
    if (cache.has(url)) { setSrc(cache.get(url)); return undefined; }
    api.get(url, { responseType: 'blob' })
      .then(res => { const u = URL.createObjectURL(res.data); cache.set(url, u); if (live) setSrc(u); })
      .catch(() => {});
    return () => { live = false; };
  }, [api, url, file]);
  return (
    <span className={`cu-photo${file ? ' new' : ''}`}>
      {!src ? <span className="cu-photo-wait">…</span>
        : still ? <img src={src} alt={alt || ''} />
        : <button type="button" onClick={() => setBig(true)} aria-label="عرض الصورة"><img src={src} alt={alt || ''} /></button>}
      {onRemove && <button type="button" className="x" onClick={onRemove} aria-label="حذف الصورة" title="حذف الصورة">×</button>}
      {big && src && createPortal(
        <div className="cu-lightbox" onClick={() => setBig(false)} role="dialog" aria-label="الصورة">
          <img src={src} alt={alt || ''} />
        </div>,
        document.body
      )}
    </span>
  );
};

// "📷 Add photos" — camera on phones, files elsewhere.
export const AddPhotos = ({ onPick, label = '📷 إضافة صورة', disabled }) => (
  <label className={`tk-btn sm cu-add-photo${disabled ? ' off' : ''}`}>
    {label}
    <input type="file" accept="image/*" multiple disabled={disabled} onChange={(e) => { const f = [...(e.target.files || [])]; e.target.value = ''; if (f.length) onPick(f); }} />
  </label>
);
