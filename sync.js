// Accounts and two-way Google Calendar sync, running entirely in the browser.
// Signing in with Google is the only way in. Each Google account has its own planner:
// a copy on the device, kept apart by account, and one in that account's own Google Drive.
// devices.js uses the same sign-in to keep the person's devices in step.
// - Your Google events appear in the planner as fixed, read-only plans.
// - Other calendars can be shown too, if the person ticks them. They are only ever read.
// - Fixed plans made in the planner are copied to your primary Google calendar.
// Only events this planner created (ids starting "dp") are ever changed or deleted.
(() => {
  const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
  const CAL = 'https://www.googleapis.com/auth/calendar.events', FILES = 'https://www.googleapis.com/auth/drive.appdata', LIST = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly', SCOPE = ['openid', 'email', 'profile', CAL, FILES, LIST].join(' ');
  const MAP = 'late-start-google', TOK = 'late-start-token', DAYS = 60, DAY_START = 360, DAY_END = 1440;
  const read = (store, k, d) => { try { return JSON.parse(store.getItem(k)) ?? d } catch { return d } };
  const write = (store, k, v) => { try { v == null ? store.removeItem(k) : store.setItem(k, JSON.stringify(v)) } catch {} };
  const redirect = location.origin + location.pathname.replace(/index\.html$/, '');

  const WHO = 'late-start-who', PLAN = 'late-start-v1';
  let who = read(localStorage, WHO, null); // the account open on this device: id, email, name, photo
  const own = k => k + ':' + who.id;
  let link = { map: {}, last: 0 }; // map: event id -> last synced state
  let P, running = false, again = false, timer = 0, state = '';
  const keep = () => who && write(localStorage, own(MAP), link);
  const may = s => (read(sessionStorage, TOK, null)?.scope || '').split(' ').includes(s);
  const token = () => { const t = read(sessionStorage, TOK, null); return t && /openid/.test(t.scope) && t.until > Date.now() + 30000 ? t.value : null };

  // Sign in by redirect, which also works in an installed app where popups often do not.
  function signIn(silent, choose) {
    if (!navigator.onLine) return who ? P.toast('You are offline') : gate('You are offline. Connect to the internet to sign in.');
    const nonce = crypto.randomUUID();
    write(sessionStorage, 'late-start-state', { nonce, silent: !!silent });
    const q = new URLSearchParams({ client_id: window.GOOGLE_CLIENT_ID, redirect_uri: redirect, response_type: window.SIGNUP_URL ? 'token id_token' : 'token', scope: SCOPE, state: nonce, ...(window.SIGNUP_URL && { nonce }) });
    if (silent) q.set('prompt', 'none');
    else if (choose) q.set('prompt', 'select_account');
    if (who && !choose) q.set('login_hint', who.email);
    location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + q);
  }
  function returned() {
    const q = new URLSearchParams(location.hash.slice(1));
    if (!q.has('state')) return null;
    history.replaceState(null, '', location.pathname);
    const want = read(sessionStorage, 'late-start-state', null);
    write(sessionStorage, 'late-start-state', null);
    if (!want || want.nonce !== q.get('state')) return 'bad';
    if (!q.get('access_token')) return want.silent ? 'quiet' : 'refused';
    const scope = q.get('scope') || '';
    if (!scope.split(' ').includes(FILES)) return 'unsaved';
    write(sessionStorage, TOK, { value: q.get('access_token'), idt: q.get('id_token') || '', scope, until: Date.now() + q.get('expires_in') * 1000 });
    return 'ok';
  }

  const call = (method, path, body) => request(method, API + path, body && JSON.stringify(body), 'application/json');
  async function request(method, url, body, type) {
    const r = await fetch(url, { method, cache: 'no-store', headers: { Authorization: 'Bearer ' + token(), ...(body && { 'Content-Type': type }) }, body });
    if (r.status === 401) write(sessionStorage, TOK, null);
    if (!r.ok) throw Object.assign(new Error('Google answered ' + r.status), { status: r.status });
    return r.status === 204 ? null : r.json();
  }

  const toEvent = id => 'dp' + [...id].map(c => c.charCodeAt(0).toString(16)).join('');
  const isOurs = e => /^dp([0-9a-f]{2})+$/.test(e.id);
  const toBlock = id => id.slice(2).match(/../g).map(h => String.fromCharCode(parseInt(h, 16))).join('');
  const hash = (k, b) => [k, b.s, b.d, b.n].join('|');
  const at = (k, m) => { const [y, mo, d] = k.split('-').map(Number); return new Date(y, mo - 1, d, 0, m) };
  const mins = d => d.getHours() * 60 + d.getMinutes();
  const payload = (k, b) => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return { summary: b.n, status: 'confirmed', start: { dateTime: at(k, b.s).toISOString(), timeZone }, end: { dateTime: at(k, b.s + b.d).toISOString(), timeZone } };
  };
  // Fixed plans to mirror: not sample plans, not Google's own events.
  function mine() {
    const out = new Map(), S = P.S();
    for (const k in S.days) for (const b of S.days[k]) if (b.fix && !b.ro && !b.x) {
      const id = toEvent(b.id);
      if (k >= P.today() || link.map[id]) out.set(id, { k, b });
    }
    return out;
  }
  function dirty() {
    if (may(FILES) && Devices.dirty(P)) return true;
    if (!may(CAL)) return false;
    const L = mine();
    for (const [id, { k, b }] of L) if (link.map[id] !== hash(k, b)) return true;
    return Object.keys(link.map).some(id => !L.has(id));
  }

  // The person's other calendars, by name. Which ones are shown is saved with the planner.
  async function calendars() {
    const out = []; let page = '';
    do {
      const r = await request('GET', 'https://www.googleapis.com/calendar/v3/users/me/calendarList?' + new URLSearchParams({ minAccessRole: 'reader', maxResults: '250', ...(page && { pageToken: page }) }));
      out.push(...(r.items || []).filter(c => !c.primary).map(c => ({ id: c.id, n: c.summaryOverride || c.summary || c.id })));
      page = r.nextPageToken;
    } while (page);
    link.cals = out;
  }
  const chosen = () => may(LIST) ? (link.cals || []).filter(c => P.S().cals[c.id]) : [];
  async function everything() {
    if (may(LIST)) try { await calendars() } catch (e) { console.warn('Calendar list:', e.message) }
    const items = await list('primary'), failed = new Set();
    for (const c of chosen()) {
      try { items.push(...(await list(c.id)).map(e => ({ ...e, cal: c.id, calName: c.n }))) }
      catch (e) { if (e.status === 401) throw e; failed.add(c.id); console.warn(c.n + ':', e.message) }
    }
    return { items, failed };
  }

  async function list(cal, start = -1, end = DAYS) {
    const items = [], from = at(P.shift(P.today(), start), 0), to = at(P.shift(P.today(), end), 0);
    let page = '';
    do {
      const q = new URLSearchParams({ singleEvents: 'true', showDeleted: 'true', maxResults: '250', timeMin: from.toISOString(), timeMax: to.toISOString() });
      if (page) q.set('pageToken', page);
      const r = await request('GET', `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal)}/events?${q}`);
      items.push(...(r.items || []));
      page = r.nextPageToken;
    } while (page);
    return items;
  }

  function merge({ items, failed }) {
    const S = P.S(), L = mine(), seen = new Set(), ops = [], twice = new Set(), first = P.shift(P.today(), -1);
    const drop = (k, b) => { S.days[k] = S.days[k].filter(x => x !== b) };
    const day = k => S.days[k] || (S.days[k] = []);
    // Google's events are rebuilt from scratch on every sync, except from a calendar that couldn't be read.
    for (const k in S.days) if (k >= first) S.days[k] = S.days[k].filter(b => !b.ro || failed.has(b.cal));
    S.allday = {};
    for (const e of items) {
      if (isOurs(e) && !e.cal) {
        seen.add(e.id);
        const l = L.get(e.id), was = link.map[e.id];
        if (e.status === 'cancelled') {
          if (l && was === hash(l.k, l.b)) { P.skip(l.b); drop(l.k, l.b); delete link.map[e.id] }
          else if (l) ops.push(['PATCH', e.id, l]);
          else delete link.map[e.id];
          continue;
        }
        if (!e.start?.dateTime) continue;
        const a = new Date(e.start.dateTime), k = P.key(a), s = mins(a);
        const r = { n: e.summary || 'Untitled', s, d: Math.max(5, Math.min(DAY_END - s, Math.round((new Date(e.end.dateTime) - a) / 60000))) }, rh = hash(k, r);
        if (!l) {
          if (was) ops.push(['DELETE', e.id]);
          else { day(k).push({ id: toBlock(e.id), ...r, c: 3, fix: true }); link.map[e.id] = rh }
        } else if (hash(l.k, l.b) === rh) link.map[e.id] = rh;
        else if (was && was !== hash(l.k, l.b)) ops.push(['PATCH', e.id, l]);
        else { drop(l.k, l.b); delete l.b.from; delete l.b.miss; Object.assign(l.b, r); day(k).push(l.b); link.map[e.id] = rh }
        continue;
      }
      if (e.status === 'cancelled' || !e.start || e.attendees?.some(p => p.self && p.responseStatus === 'declined')) continue;
      // The same event can be on two calendars, such as an invitation. Show it once.
      const same = (e.iCalUID || e.id) + '|' + (e.start.dateTime ? +new Date(e.start.dateTime) : e.start.date);
      if (twice.has(same)) continue;
      twice.add(same);
      // One of ours that was made repeating in Google: Google's copies replace it.
      const base = !e.cal && L.get(e.recurringEventId);
      if (base) { drop(base.k, base.b); delete link.map[e.recurringEventId]; L.delete(e.recurringEventId) }
      const n = e.summary || 'Busy';
      if (e.start.date) {
        for (let k = e.start.date, i = 0; k < e.end.date && i < 90; k = P.shift(k, 1), i++) (S.allday[k] ||= []).push(n);
        continue;
      }
      const a = new Date(e.start.dateTime), z = new Date(e.end.dateTime);
      for (let k = P.key(a), i = 0; at(k, 0) < z && i < 90 || i === 0; k = P.shift(k, 1), i++) {
        if (k < first) continue;
        const s = Math.max(DAY_START, k === P.key(a) ? mins(a) : 0), end = k === P.key(z) ? mins(z) : DAY_END;
        if (end < DAY_START || (end <= s && z > a)) continue;
        const id = e.id + '_' + k;
        day(k).push({ id, n, s: Math.min(s, DAY_END - 15), d: Math.max(15, end - s), c: 1, fix: true, ro: true, link: e.htmlLink, ...(e.cal && { cal: e.cal, calName: e.calName }), done: S.gdone?.[id] === true || S.gdone?.[id] === 1, ...(S.gdone?.[id] === 'part' && { part: 1 }), ...(S.gnote?.[id] && { note: S.gnote[id] }) });
      }
    }
    for (const [id, l] of L) if (!seen.has(id)) {
      if (!link.map[id]) ops.push(['POST', id, l]);
      else if (link.map[id] !== hash(l.k, l.b)) ops.push(['PATCH', id, l]);
    }
    for (const id of Object.keys(link.map)) if (!L.has(id) && !seen.has(id)) ops.push(['DELETE', id]);
    return ops.map(([m, id, l]) => ({ m, id, h: l && hash(l.k, l.b), body: l && payload(l.k, l.b) }));
  }

  // Earlier events, for the Classes page. Kept in memory only, with the same ids merge() gives them.
  async function past() {
    if (!who || !token() || !navigator.onLine || !may(CAL)) return null;
    const out = new Map();
    for (const c of [{ id: 'primary' }, ...chosen()]) {
      let items = [];
      try { items = await list(c.id, -120, 0) } catch (e) { if (c.id === 'primary') return null; console.warn(c.n + ':', e.message) }
      for (const e of items) {
        if ((isOurs(e) && c.id === 'primary') || e.status === 'cancelled' || !e.start?.dateTime || e.attendees?.some(p => p.self && p.responseStatus === 'declined')) continue;
        const a = new Date(e.start.dateTime), k = P.key(a), same = (e.iCalUID || e.id) + '|' + +a;
        if (!out.has(same)) out.set(same, { id: e.id + '_' + k, n: e.summary || 'Busy', k, s: mins(a), d: Math.max(5, Math.round((new Date(e.end.dateTime) - a) / 60000)), ...(c.n && { cal: c.id }) });
      }
    }
    return [...out.values()];
  }

  async function push({ m, id, h, body }) {
    try {
      if (m === 'POST') {
        try { await call('POST', '', { id, ...body }) }
        catch (e) { if (e.status !== 409) throw e; await call('PATCH', '/' + id, body) }
      } else await call(m, '/' + id, body);
    } catch (e) {
      if (e.status !== 404 && e.status !== 410) throw e;
      delete link.map[id]; return;
    }
    if (m === 'DELETE') delete link.map[id]; else link.map[id] = h;
  }

  async function sync() {
    if (!who || !token() || !navigator.onLine) return show();
    if (running) { again = true; return }
    running = true; again = false; state = 'Syncing'; show();
    const failed = [], attempt = async (what, job) => { try { await job() } catch (e) { failed.push(what); console.warn(what + ' sync:', e.message) } };
    // Devices first, so the calendar step sees plans made on the other device.
    if (may(FILES)) await attempt('Device', () => Devices.sync(P, request)); else failed.push('Device');
    if (may(CAL)) await attempt('Calendar', async () => {
      const got = await everything();
      while (P.busy()) await new Promise(r => setTimeout(r, 400));
      const ops = merge(got);
      keep(); P.render();
      for (const op of ops) { await push(op); keep() }
    });
    if (!failed.length) link.last = Date.now();
    state = !failed.length || !token() ? '' : failed.length > 1 ? 'Sync failed, retry' : failed[0] + ' sync failed, retry';
    running = false; keep(); show();
    if (again && !state) changed();
  }
  function changed() {
    if (!who || !token()) return;
    if (running) { again = true; return }
    clearTimeout(timer);
    timer = setTimeout(() => { if (dirty()) sync() }, 1500);
  }
  function label() {
    if (!window.GOOGLE_CLIENT_ID) return '';
    if (state) return state;
    if (!token()) return 'Resume sync';
    return link.last ? 'Synced ' + P.hm(mins(new Date(link.last))) : 'Sync now';
  }
  function show() { if (!who) return; const b = document.getElementById('sync'); if (b) { b.textContent = label(); b.hidden = !b.textContent } }

  // The sign-in page. Everything else stays hidden until an account is open.
  function gate(note, busy) {
    document.documentElement.classList.add('locked');
    const b = document.getElementById('enter');
    document.getElementById('gate-note').textContent = note || '';
    b.disabled = !!busy; b.textContent = busy ? 'Opening your planner' : 'Sign in with Google';
  }
  // A planner made on this device before accounts existed goes to the first account to sign in,
  // unless it was already connected to a different one.
  function adopt() {
    const old = read(localStorage, PLAN, null), was = read(localStorage, MAP, null);
    if (!old) return;
    if (!was?.hint || was.hint.toLowerCase() === who.email.toLowerCase()) {
      if (!old.sample && !read(localStorage, own(PLAN), null)) {
        write(localStorage, own(PLAN), old);
        if (was?.on) { write(localStorage, own(MAP), { map: was.map, last: was.last }); write(localStorage, own('late-start-devices'), read(localStorage, 'late-start-devices', null)) }
      }
      for (const k of [PLAN, MAP, 'late-start-devices', 'late-start-tour']) write(localStorage, k, null);
    }
  }
  function open() {
    link = read(localStorage, own(MAP), { map: {}, last: 0 });
    Devices.open(own('late-start-devices'));
    document.documentElement.classList.remove('locked'); // first, so the timeline can measure itself
    P.load(own(PLAN));
    setInterval(() => { if (!document.hidden) sync() }, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) sync() });
    addEventListener('online', sync);
  }
  async function enter() {
    gate('', true);
    try {
      const u = await request('GET', 'https://openidconnect.googleapis.com/v1/userinfo');
      who = { id: String(u.sub), email: u.email || '', name: u.given_name || u.name || '', full: u.name || u.email || '', photo: /^https:\/\//.test(u.picture || '') ? u.picture : '' };
    } catch (e) { console.warn('Account:', e.message); return gate("Google didn't answer. Please try again.") }
    write(localStorage, WHO, who);
    adopt();
    const here = !!read(localStorage, own(PLAN), null);
    open();
    if (!here) { gate('', true); await Promise.race([sync(), new Promise(r => setTimeout(r, 12000))]); document.documentElement.classList.remove('locked') } else sync();
    P.welcome(who.name);
    hello().then(resend);
  }
  // Tells the person who runs the planner that this account opened it: name and email only.
  // Their own account gets the address of the list back. Nothing here can hold up the planner.
  async function tell(more) {
    const id = token() && read(sessionStorage, TOK, null)?.idt;
    if (!window.SIGNUP_URL || !id) return {};
    return (await fetch(window.SIGNUP_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ id, ...more }), signal: AbortSignal.timeout(20000) })).json();
  }
  // A change request. Without a fresh sign-in it is kept, the sign-in is renewed, and it goes then.
  const ASK = 'late-start-ask';
  async function change(q) {
    if (!navigator.onLine) return {};
    if (!token() || !read(sessionStorage, TOK, null)?.idt) { write(sessionStorage, ASK, { q, id: who.id }); signIn(true); return { wait: true } }
    try { const r = await tell({ change: q }); if (r.ok) P.asked(q); return r } catch (e) { console.warn('Request:', e.message); return {} }
  }
  async function resend() {
    const kept = read(sessionStorage, ASK, null);
    write(sessionStorage, ASK, null);
    if (!kept || kept.id !== who.id) return;
    const r = await tell({ change: kept.q }).catch(() => ({}));
    if (r.ok) P.asked(kept.q);
    P.toast(r.ok ? 'Claude is building it. The Dashboard will tell you when it is live' : r.full ? 'That is enough for today, try again tomorrow' : 'Your request did not send, please try again');
  }
  async function hello(gone) {
    if (!window.SIGNUP_URL) return;
    try {
      const r = await tell(gone && { gone: true });
      if (!gone && who && r.ok) { link.ask = !!r.ask; link.people = /^https:\/\/docs\.google\.com\//.test(r.sheet || '') ? r.sheet : undefined; keep() }
    } catch (e) { console.warn('Sign-up list:', e.message) }
  }
  function forget() {
    for (const k of [PLAN, MAP, 'late-start-devices']) write(localStorage, own(k), null);
    write(localStorage, WHO, null); write(sessionStorage, TOK, null);
    who = null; location.reload();
  }

  window.Sync = {
    show, changed, people: () => link.people || '', canAsk: () => !!window.SIGNUP_URL && !!link.ask, request: change, recheck: () => { if (window.SIGNUP_URL && !link.ask) hello() }, on: () => !!who, who: () => who,
    start(p) {
      P = p;
      if (!window.GOOGLE_CLIENT_ID) return gate('This planner still needs its Google client ID. The steps are in the README.');
      const r = returned();
      if (r === 'ok') return enter();
      if (r === 'unsaved') return gate('Please sign in again and leave the app data box ticked. That is where your planner is saved.');
      if (!who) return gate(r === 'refused' ? 'Sign-in was not finished.' : '');
      // Renew quietly on open. Sign-ins from before the sign-up list carry no ID token, so those are renewed too.
      const old = window.SIGNUP_URL && read(sessionStorage, TOK, null)?.idt === undefined;
      if (!r && (!token() || old) && navigator.onLine) return signIn(true);
      open(); sync();
      if (r === 'refused') P.toast('Sign-in was not finished');
    },
    enter: () => signIn(false, true),
    tap() { token() ? sync() : signIn() },
    now: sync, past, cals: () => link.cals || [], switch: () => signIn(false, true),
    calendar: () => !token() || may(CAL), canList: () => !token() || may(LIST), allow: () => signIn(),
    // After restoring a backup, anything missing from it is read back in from the account.
    forget() { link.map = {}; keep(); Devices.refill(P); setTimeout(sync, 0) },
    unsaved: () => Devices.dirty(P),
    // Signing out clears this device. The account keeps everything.
    async signOut(anyway) {
      for (let i = 0; i < 3 && !anyway && token() && navigator.onLine && (i === 0 || dirty()); i++) {
        while (running) await new Promise(r => setTimeout(r, 200));
        await sync();
      }
      if (!anyway && Devices.dirty(P)) return false;
      forget(); return true;
    },
    async erase() {
      if (!token()) return signIn();
      await hello(true);
      try { await Devices.erase(request) } catch (e) { console.warn('Erase:', e.message); return P.toast('Nothing was deleted, please try again') }
      fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(token()), { method: 'POST' }).catch(() => {}).finally(forget);
    }
  };
})();
