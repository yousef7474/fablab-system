// Small dependency-free helpers shared by the kit model and the request
// models it embeds (finance / media forms). Kept in a leaf module so
// kitModel → kitForms → frModel / mediaForm → helpers has no import cycle.
export const uid = () => Math.random().toString(36).slice(2, 10);
export const has = (v) => (Array.isArray(v) ? v.length > 0 : String(v == null ? '' : v).trim() !== '');
export const num = (v) => (v === '' || v == null || !isFinite(+v) ? null : +v);
export const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
export const setPath = (o, p, v) => {
  const ks = p.split('.');
  const last = ks.pop();
  ks.reduce((a, k) => a[k], o)[last] = v;
};
