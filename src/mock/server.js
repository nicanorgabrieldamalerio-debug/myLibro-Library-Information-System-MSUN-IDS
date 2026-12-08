// Mock API: the same endpoints the Express backend had, running in the browser (no server, no database).
import { db, save, nid, today, stamp, addDays, bookOf, userOf, accOf, log, addBook, addAccessions } from './db.js';

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (s, m) => { throw new HttpError(s, m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clone = v => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const pub = u => ({ id: u.id, role: u.role, school_id: u.school_id, full_name: u.full_name, email: u.email, status: u.status });
const sign = u => btoa(`${u.id}:${u.role}:${Date.now()}`);
const copiesLeft = id => db.accessions.filter(a => a.book_id === id && a.status === 'Available').length;
const isOverdue = l => l.status === 'Approved' && !!l.due_date && l.due_date < today();
const tally = keys => { const m = new Map(); keys.forEach(k => m.set(k, (m.get(k) || 0) + 1)); return [...m].sort((a, b) => b[1] - a[1]); };
const ym = s => (s || '').slice(0, 7);
const userFromToken = t => { try { const u = userOf(atob(t).split(':')[0]); return u && u.status === 'Active' ? u : null; } catch { return null; } };

const MAX_PDF = 25 * 1024 * 1024;
const okPdf = f => f && typeof f === 'object' && f.size > 0 && f.size <= MAX_PDF && f.type === 'application/pdf';
async function toDataUrl(file) {
  const buf = new Uint8Array(await file.arrayBuffer()); let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return 'data:application/pdf;base64,' + btoa(s);
}
const fromDataUrl = u => { const b = atob(u.split(',')[1]); const a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return new Blob([a], { type: 'application/pdf' }); };
const eb = b => (typeof FormData !== 'undefined' && b instanceof FormData ? { title: b.get('title'), author: b.get('author'), file: b.get('file') } : b);

/* roles: null = public · [] = any signed-in user · ['admin'] = those roles */
const routes = [];
const route = (method, path, roles, fn, opts = {}) => routes.push({ method, re: new RegExp('^' + path.replace(/:\w+/g, '([^/]+)') + '$'), roles, fn, ...opts });

/* ---- AUTH ---- */
route('POST', '/auth/admin-login', null, ({ body }) => {
  const u = db.users.find(x => x.role === 'admin' && (x.school_id === body.username || x.email === body.username));
  if (!u || u.password !== (body.password || '')) fail(401, 'Incorrect ID or password. Try again.');
  return { token: sign(u), user: pub(u) };
});
route('POST', '/auth/login', null, ({ body }) => {
  const u = ['student', 'faculty'].includes(body.role) && db.users.find(x => x.role === body.role && x.email === body.email);
  if (!u || u.password !== (body.password || '') || u.status !== 'Active') fail(401, 'Wrong credentials, or the account is Pending or Deactivated.');
  return { token: sign(u), user: pub(u) };
});
route('POST', '/auth/signup', null, ({ body: b }) => {
  const bad = 'A field is empty, the data is invalid, or the ID already has an account.';
  if (!['student', 'faculty'].includes(b.role) || ![b.school_id, b.full_name, b.email, b.password].every(v => v && String(v).trim()) || !/^\S+@\S+\.\S+$/.test(b.email)) fail(400, bad);
  if (db.users.some(u => u.school_id === b.school_id || u.email === b.email)) fail(409, bad);
  db.users.push({ id: nid('user'), role: b.role, school_id: b.school_id, full_name: b.full_name, email: b.email, password: b.password, status: 'Pending', created_at: stamp() });
  return { message: 'Application submitted. Your account stays Pending until the Admin approves it.' };
});

/* ---- ACCOUNTS ---- */
route('GET', '/accounts', ['admin'], () => db.users.filter(u => u.role !== 'admin').map(pub).sort((a, b) => (b.status === 'Pending') - (a.status === 'Pending') || a.id - b.id));
route('PATCH', '/accounts/:id/status', ['admin'], ({ params, body, user }) => {
  const u = userOf(params[0]), bad = 'Invalid data. The changes were not saved.';
  if (!['Active', 'Deactivated'].includes(body.status)) fail(400, bad);
  if (!u || u.role === 'admin') fail(404, bad);
  u.status = body.status; log(user.id, 'Updated', `Account U-${u.id}`);
  return { message: 'Changes saved successfully.' };
});

/* ---- BOOKS / ACCESSION ---- */
route('GET', '/books', [], () => [...db.books].sort((a, b) => a.title.localeCompare(b.title)).map(b => {
  const n = copiesLeft(b.id);
  return { id: b.id, title: b.title, author: b.author, lending_type: b.lending_type, copies_left: n, status: n > 0 ? 'Available' : 'Borrowed' };
}));
route('POST', '/books/accession', ['admin'], ({ body: b, user }) => {
  const q = Number(b.quantity);
  if (!b.title || !b.author || !b.collection_type || !Number.isInteger(q) || q < 1) fail(400, 'Required data is missing, or the number is a duplicate.');
  const book = addBook({ title: b.title, author: b.author, publisher: b.publisher || null, collection_type: b.collection_type, lending_type: b.lending_type || 'Loan-out', rightful_place: b.rightful_place || null }, 0);
  const [first, last] = addAccessions(book.id, q);
  log(user.id, 'Added', `Accession ${first} to ${last}`);
  return { message: `Accession saved: ${first} to ${last}.`, first, last, total_books: db.accessions.length };
});

/* ---- LOANS ---- */
route('POST', '/loans', ['student', 'faculty'], ({ body, user }) => {
  const err = 'The book is not available, or your limit is reached.', b = bookOf(body.book_id);
  if (!b || !['Room-use', 'Loan-out'].includes(body.request_type) || !copiesLeft(b.id)) fail(409, err);
  const active = db.loans.filter(l => l.user_id === user.id && l.request_type === 'Loan-out' && ['Pending', 'Approved'].includes(l.status)).length;
  if (body.request_type === 'Loan-out' && active >= (user.role === 'student' ? 1 : 3)) fail(409, err);
  db.loans.push({ id: nid('loan'), book_id: b.id, user_id: user.id, accession_no: null, request_type: body.request_type, status: 'Pending', requested_at: stamp(), borrowed_at: null, due_date: null, returned_at: null });
  return { message: 'Request sent. It stays Pending until the Admin approves it.' };
});
route('GET', '/loans/mine', ['student', 'faculty'], ({ user }) => db.loans.filter(l => l.user_id === user.id).sort((a, b) => b.id - a.id).map(l => ({
  id: l.id, title: bookOf(l.book_id).title, request_type: l.request_type, status: l.status, requested_at: l.requested_at,
  borrowed_at: l.borrowed_at, due_date: l.due_date, returned_at: l.returned_at, overdue: isOverdue(l) })));
route('GET', '/loans', ['admin'], () => [...db.loans].sort((a, b) => b.id - a.id).map(l => ({
  id: l.id, title: bookOf(l.book_id).title, user_id: `U-${l.user_id}`, full_name: userOf(l.user_id).full_name, request_type: l.request_type,
  status: l.status, requested_at: l.requested_at, borrowed_at: l.borrowed_at, due_date: l.due_date, overdue: isOverdue(l) })));
route('PATCH', '/loans/:id/:act', ['admin'], ({ params: [id, act], user }) => {
  const l = db.loans.find(x => x.id === Number(id)), bad = 'The request is no longer valid, or the book is already returned.';
  if (!l) fail(409, bad);
  if (act === 'approve') {
    if (l.status !== 'Pending') fail(409, bad);
    const a = db.accessions.find(x => x.book_id === l.book_id && x.status === 'Available');
    if (!a) fail(409, bad);
    const days = l.request_type === 'Room-use' ? 0 : userOf(l.user_id).role === 'faculty' ? 30 : 1;
    a.status = 'Borrowed'; Object.assign(l, { status: 'Approved', accession_no: a.accession_no, borrowed_at: stamp(), due_date: addDays(today(), days) });
  } else if (act === 'reject') {
    if (l.status !== 'Pending') fail(409, bad);
    l.status = 'Rejected';
  } else if (act === 'return') {
    if (l.status !== 'Approved') fail(409, bad);
    accOf(l.accession_no).status = 'Available'; Object.assign(l, { status: 'Returned', returned_at: stamp() });
  } else fail(404, 'Unknown action');
  log(user.id, 'Updated', `Request R${id}`);
  return { message: 'Updated successfully.' };
});

/* ---- DASHBOARD + LOG ---- */
route('GET', '/stats', ['admin'], () => ({ borrowers: db.users.filter(u => u.role !== 'admin' && u.status === 'Active').length, borrowed: db.loans.filter(l => l.status === 'Approved').length }));
route('GET', '/logs', ['admin'], () => [...db.logs].reverse().slice(0, 200).map(l => ({ admin: userOf(l.admin_id).full_name, action: l.action, record: l.record, date: l.created_at.slice(0, 10), time: l.created_at.slice(11, 19) })));

/* ---- DISPOSAL ---- */
route('GET', '/accessions/search', ['admin'], ({ query }) => {
  const q = String(query.q || '').trim().toLowerCase(); if (!q) return [];
  return db.accessions.filter(a => a.status !== 'Disposed' && (String(a.accession_no) === q || bookOf(a.book_id).title.toLowerCase().includes(q))).slice(0, 20)
    .map(a => ({ accession_no: a.accession_no, title: bookOf(a.book_id).title, status: a.status }));
});
route('POST', '/disposals', ['admin'], ({ body, user }) => {
  const a = accOf(body.accession_no);
  if (!['Damaged', 'Lost', 'Outdated', 'Other'].includes(body.reason)) fail(400, 'No reason selected.');
  if (body.reason === 'Other' && !String(body.other_reason || '').trim()) fail(400, 'Please type the other reason.');
  if (!a || a.status === 'Disposed') fail(400, 'Book not found, or already disposed.');
  if (a.status === 'Borrowed') fail(409, 'This book is currently borrowed. Mark it returned first.');
  a.status = 'Disposed';
  db.disposals.push({ id: nid('disposal'), accession_no: a.accession_no, reason: body.reason, other_reason: body.reason === 'Other' ? body.other_reason.trim() : null, admin_id: user.id });
  log(user.id, 'Added', `Disposal reason, book ${a.accession_no}`);
  return { message: 'Disposal saved.' };
});
route('GET', '/disposals', ['admin'], () => [...db.disposals].reverse().map(d => ({ accession_no: d.accession_no, title: bookOf(accOf(d.accession_no).book_id).title,
  reason: d.reason === 'Other' ? `Other: ${d.other_reason}` : d.reason, status: 'Disposed' })));

/* ---- INVENTORY ---- */
route('POST', '/inventory/check', ['admin'], ({ body }) => {
  const a = accOf(body.number);
  if (!a) fail(400, 'Unknown accession/log number.');
  if (a.status === 'Disposed') fail(400, 'This number belongs to a disposed book.');
  return { ok: true };
});
route('POST', '/inventory/count', ['admin'], ({ body, user }) => {
  const nums = [...new Set((body.numbers || []).map(Number))];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body.count_date || '') || !nums.length || nums.some(n => !Number.isInteger(n))) fail(400, 'Enter a date and at least one valid number.');
  if (nums.some(n => !accOf(n))) fail(400, 'Unknown accession/log number.');
  const c = { id: nid('count'), count_date: body.count_date, admin_id: user.id, items: nums };
  db.counts.push(c); log(user.id, 'Added', `Inventory count: ${body.count_date}`);
  return { id: c.id, message: 'Count saved.' };
});
// Recorded = books expected on the shelf (Available or Missing). Borrowed and Disposed books are not expected.
route('GET', '/inventory/reconcile/:id', ['admin'], ({ params }) => {
  const c = db.counts.find(x => x.id === Number(params[0])); if (!c) fail(404, 'Count not found.');
  const expected = db.accessions.filter(a => ['Available', 'Missing'].includes(a.status));
  const items = expected.filter(a => !c.items.includes(a.accession_no)).map(a => ({ accession_no: a.accession_no, title: bookOf(a.book_id).title, collection_type: bookOf(a.book_id).collection_type }));
  return { recorded: expected.length, found: expected.length - items.length, missing: items.length, items };
});

/* ---- REPORTS ---- */
route('GET', '/reports', ['admin'], ({ query }) => {
  const month = /^\d{4}-\d{2}$/.test(query.month || '') ? query.month : new Date().toISOString().slice(0, 7);
  const done = db.loans.filter(l => ['Approved', 'Returned'].includes(l.status) && ym(l.borrowed_at) === month);
  const pick = (list, label) => { const t = tally(list.map(label))[0]; return t ? { name: t[0], n: t[1] } : null; };
  const topBorrower = pick(done.filter(l => l.request_type === 'Loan-out'), l => userOf(l.user_id).full_name);
  const topUser = pick(db.loans.filter(l => ym(l.requested_at) === month), l => userOf(l.user_id).full_name);
  const usage = tally(done.map(l => bookOf(l.book_id).title)).slice(0, 10).map(([title, times]) => ({ title, times }));
  // "Most visited area" = shelf/section (rightful place) of the books borrowed this month.
  const area = pick(done.filter(l => bookOf(l.book_id).rightful_place), l => bookOf(l.book_id).rightful_place);
  const perFaculty = db.users.filter(u => u.role === 'faculty').map(u => {
    const ls = done.filter(l => l.user_id === u.id);
    return { faculty: u.full_name, uid: `U-${u.id}`, books: [...new Set(ls.map(l => bookOf(l.book_id).title))].join(', '), total: ls.length };
  }).filter(f => f.total).sort((a, b) => b.total - a.total);
  const perMonth = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(`${month}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - i);
    const k = d.toISOString().slice(0, 7);
    perMonth.push({ month: k, label: d.toLocaleString('en', { month: 'short', timeZone: 'UTC' }), n: db.loans.filter(l => ym(l.borrowed_at) === k).length });
  }
  return { month, borrowers: db.users.filter(u => u.role !== 'admin' && u.status === 'Active').length, borrowed: db.loans.filter(l => l.status === 'Approved').length,
    topBorrower, topUser, mostBorrowed: usage[0]?.title || null, area, usage, perFaculty, perMonth };
});

/* ---- E-BOOKS (PDF, view-only) ---- */
const meta = e => ({ id: e.id, title: e.title, author: e.author, uploaded_at: e.uploaded_at });
const BAD_FILE = 'Wrong file, upload error, or invalid data.';
route('GET', '/ebooks', ['admin'], () => [...db.ebooks].sort((a, b) => a.title.localeCompare(b.title)).map(meta));
route('POST', '/ebooks', ['admin'], async ({ body, user }) => {
  const { title, author, file } = eb(body);
  if (!okPdf(file) || !String(title || '').trim() || !String(author || '').trim()) fail(400, BAD_FILE);
  const id = nid('ebook');
  db.ebooks.push({ id, title: title.trim(), author: author.trim(), uploaded_at: stamp() }); db.files[id] = await toDataUrl(file);
  log(user.id, 'Added', `e-Book, ${title.trim()}`);
  return { message: 'e-Book saved.' };
});
route('PUT', '/ebooks/:id', ['admin'], async ({ params, body, user }) => {
  const e = db.ebooks.find(x => x.id === Number(params[0])), { title, author, file } = eb(body);
  const hasFile = file && typeof file === 'object' && file.size > 0;
  if (!e || !String(title || '').trim() || !String(author || '').trim() || (hasFile && !okPdf(file))) fail(400, BAD_FILE);
  Object.assign(e, { title: title.trim(), author: author.trim() }); if (hasFile) db.files[e.id] = await toDataUrl(file);
  log(user.id, 'Edited', `e-Book, ${e.title}`);
  return { message: 'e-Book updated.' };
});
route('DELETE', '/ebooks/:id', ['admin'], ({ params, user }) => {
  const i = db.ebooks.findIndex(x => x.id === Number(params[0])); if (i < 0) fail(404, 'e-Book not found.');
  const [e] = db.ebooks.splice(i, 1); delete db.files[e.id]; log(user.id, 'Deleted', `e-Book, ${e.title}`);
  return { message: 'e-Book removed.' };
});
route('GET', '/ebooks/:id/file', ['admin'], ({ params }) => {
  const u = db.files[Number(params[0])];
  if (!u) fail(404, 'This e-book file is not available. Upload it again.');
  return fromDataUrl(u);
}, { blob: true });

/* ---- dispatcher ---- */
export async function request(path, { method = 'GET', body, token } = {}) {
  await sleep(120); // short delay so loading states are visible
  const [p, qs = ''] = path.split('?'), query = Object.fromEntries(new URLSearchParams(qs));
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = r.re.exec(p); if (!m) continue;
    let user = null;
    if (r.roles) {
      user = userFromToken(token);
      if (!user) fail(401, 'Not signed in');
      if (r.roles.length && !r.roles.includes(user.role)) fail(403, 'Forbidden');
    }
    const out = await r.fn({ params: m.slice(1), query, body: body ?? {}, user });
    if (method !== 'GET') save();
    return r.blob ? out : clone(out);
  }
  return fail(404, 'Not found');
}
