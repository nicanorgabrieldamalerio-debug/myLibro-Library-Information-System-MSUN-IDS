import { useEffect, useState, useCallback } from 'react';
import { request } from './mock/server.js';

// All data comes from the in-browser mock API (src/mock). No backend, no localhost calls.
async function call(path, opts) {
  try { return await request(path, { ...opts, token: localStorage.getItem('token') }); }
  catch (e) {
    if (e.status === 401 && localStorage.getItem('token')) { localStorage.clear(); location.assign('/login'); }
    throw new Error(e.message || 'Request failed');
  }
}
export const api = (path, { method = 'GET', body } = {}) => call(path, { method, body });
export const apiBlob = path => call(path, { method: 'GET' });

export function useLoad(path) {
  const [data, setData] = useState(null), [err, setErr] = useState('');
  const reload = useCallback(() => api(path).then(setData).catch(e => setErr(e.message)), [path]);
  useEffect(() => { reload(); }, [reload]);
  return { data, err, reload };
}
