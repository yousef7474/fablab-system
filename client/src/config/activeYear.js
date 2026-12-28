import { useEffect, useState } from 'react';
import axios from 'axios';

// The platform's active year (started by the manager from «العام والأرشيف»).
// Every board's statistics count only what falls inside it, so a new year
// starts all the numbers from zero — the lists themselves stay complete
// (old requests, approvals, kits in review and success stories remain).
//
//   const ay = useActiveYear();             // { year, start, end } | null
//   rows.filter(r => inYear(r.createdAt, ay)).length
//
// Until it loads, inYear() lets everything through (the old behaviour).

const API_URL = process.env.NODE_ENV === 'production'
  ? '/api'
  : (process.env.REACT_APP_API_URL || 'http://localhost:5000/api');

let cached = null;
let pending = null;
const fallback = () => {
  const y = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric' }).format(new Date()));
  return { year: y, start: `${y}-01-01`, end: `${y + 1}-01-01` };
};

export const fetchActiveYear = () => {
  if (cached) return Promise.resolve(cached);
  if (!pending) {
    pending = axios.get(`${API_URL}/platform-years/active`)
      .then(({ data }) => (data && data.year ? data : fallback()))
      .catch(() => fallback())
      .then((v) => { cached = v; pending = null; setTimeout(() => { cached = null; }, 5 * 60 * 1000); return v; });
  }
  return pending;
};

export const useActiveYear = () => {
  const [ay, setAy] = useState(cached);
  useEffect(() => {
    let live = true;
    fetchActiveYear().then((v) => { if (live) setAy(v); });
    return () => { live = false; };
  }, []);
  return ay;
};

// The Riyadh day ('YYYY-MM-DD') of a date / timestamp.
const dayOf = (v) => {
  if (!v) return null;
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const t = new Date(v);
  if (Number.isNaN(t.getTime())) return null;
  return new Date(t.getTime() + 3 * 3600e3).toISOString().slice(0, 10);
};

// Is the value inside the active year? Takes the first non-empty of
// several candidates (e.g. inYear([r.completedAt, r.createdAt], ay)).
export const inYear = (v, ay) => {
  if (!ay) return true;
  const val = Array.isArray(v) ? v.find(Boolean) : v;
  const d = dayOf(val);
  return !!d && d >= ay.start && d < ay.end;
};

// «عام 2027» label for a stats strip.
export const yearLabel = (ay) => (ay ? `عام ${ay.year}` : '');
