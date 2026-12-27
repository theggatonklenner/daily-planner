// Google sign-in and two-way Google Calendar sync, running entirely in the browser.
// devices.js uses the same sign-in to keep the person's devices in step.
// - Your Google events appear in the planner as fixed, read-only plans.
// - Other calendars can be shown too, if the person ticks them. They are only ever read.
// - Fixed plans made in the planner are copied to your primary Google calendar.
// Only events this planner created (ids starting "dp") are ever changed or deleted.
(() => {
  const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
  const CAL = 'https://www.googleapis.com/auth/calendar.events', FILES = 'https://www.googleapis.com/auth/drive.appdata', LIST = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly', SCOPE = [CAL, FILES, LIST].join(' ');
  const MAP = 'late-start-google', TOK = 'late-start-token', DAYS = 60, DAY_START = 360, DAY_END = 1440;
  const read = (store, k, d) => { try { return JSON.parse(store.getItem(k)) ?? d } catch { return d } };
  const write = (store, k, v) => { try { v == null ? store.removeItem(k) : store.setItem(k, JSON.stringify(v)) } catch {} };
  const redirect = location.origin + location.pathname.replace(/index\.html$/, '');

  let link = read(localStorage, MAP, { on: false, hint: '', map: {}, last: 0 }); // map: event id -> last synced state
  let P, running = false, again = false, timer = 0, state = '';
  const keep = () => write(localStorage, MAP, link);
  const may = s => (read(sessionStorage, TOK, null)?.scope || '').split(' ').includes(s);
  const token = () => { const t = read(sessionStorage, TOK, null); return t && t.scope && t.until > Date.now() + 30000 ? t.value : null };

  // Sign in by redirect, which also works in an installed app where popups often do not.
  function signIn(silent) {
    if (!navigator.onLine) return P?.toast('You are offline');
    const nonce = crypto.randomUUID();
    write(sessionStorage, 'late-start-state', { nonce, silent: !!silent });
    const q = new URLSearchParams({ client_id: window.GOOGLE_CLIENT_ID, redirect_uri: redirect, response_type: 'token', scope: SCOPE, state: nonce });
    if (silent) q.set('prompt', 'none');
    if (link.hint) q.set('login_hint', link.hint);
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
    if (!scope.split(' ').some(s => s === CAL || s === FILES)) return 'refused';
    write(sessionStorage, TOK, { value: q.get('access_token'), scope, until: Date.now() + q.get('expires_in') * 1000 });
    link.on = true; keep();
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

  async function list(cal) {
    const items = [], from = at(P.shift(P.today(), -1), 0), to = at(P.shift(P.today(), DAYS), 0);
    let page = '';
    do {
      const q = new URLSearchParams({ singleEvents: 'true', showDeleted: 'true', maxResults: '250', timeMin: from.toISOString(), timeMax: to.toISOString() });
      if (page) q.set('pageToken', page);
      const r = await request('GET', `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal)}/events?${q}`);
      items.push(...(r.items || []));
      page = r.nextPageToken;
      if (cal === 'primary' && (r.summary || '').includes('@')) link.hint = r.summary;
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
        day(k).push({ id, n, s: Math.min(s, DAY_END - 15), d: Math.max(15, end - s), c: 1, fix: true, ro: true, link: e.htmlLink, ...(e.cal && { cal: e.cal, calName: e.calName }), done: !!S.gdone?.[id] });
      }
    }
    for (const [id, l] of L) if (!seen.has(id)) {
      if (!link.map[id]) ops.push(['POST', id, l]);
      else if (link.map[id] !== hash(l.k, l.b)) ops.push(['PATCH', id, l]);
    }
    for (const id of Object.keys(link.map)) if (!L.has(id) && !seen.has(id)) ops.push(['DELETE', id]);
    return ops.map(([m, id, l]) => ({ m, id, h: l && hash(l.k, l.b), body: l && payload(l.k, l.b) }));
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
    if (!link.on || !token() || !navigator.onLine) return show();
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
    }); else failed.push('Calendar');
    if (!failed.length) link.last = Date.now();
    state = !failed.length || !token() ? '' : failed.length > 1 ? 'Sync failed, retry' : failed[0] + ' sync failed, retry';
    running = false; keep(); show();
    if (again && !state) changed();
  }
  function changed() {
    if (!P || !link.on || !token()) return;
    if (running) { again = true; return }
    clearTimeout(timer);
    timer = setTimeout(() => { if (dirty()) sync() }, 1500);
  }
  function label() {
    if (!window.GOOGLE_CLIENT_ID) return '';
    if (!link.on) return '';
    if (state) return state;
    if (!token()) return 'Resume sync';
    return link.last ? 'Synced ' + P.hm(mins(new Date(link.last))) : 'Sync now';
  }
  function show() { if (!P) return; const c = document.getElementById('join'); if (c) c.hidden = link.on || !window.GOOGLE_CLIENT_ID; const b = document.getElementById('sync'); if (b) { b.textContent = label(); b.hidden = !link.on || !b.textContent } }

  window.Sync = {
    show, changed, on: () => link.on,
    start(p) {
      P = p;
      const r = returned();
      if (r === 'ok') { P.strip(); sync() }
      else if (r === 'refused') P.toast('Sign-in was not finished');
      else if (!r && link.on && window.GOOGLE_CLIENT_ID && !token() && navigator.onLine) return signIn(true); // renew on open
      else sync();
      setInterval(() => { if (!document.hidden) sync() }, 60000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) sync() });
      addEventListener('online', sync);
    },
    tap() { token() && link.on && may(CAL) && may(FILES) ? sync() : signIn() },
    who: () => link.hint, now: sync, cals: () => link.cals || [],
    canList: () => !token() || may(LIST), allow: () => signIn(),
    // After clearing or restoring the planner, Google keeps its events and they are read back in.
    forget() { link.map = {}; keep(); Devices.refill(P); setTimeout(sync, 0) },
    disconnect() {
      const t = token();
      if (t) fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(t), { method: 'POST' }).catch(() => {});
      write(sessionStorage, TOK, null);
      link = { on: false, hint: '', map: {}, last: 0 }; keep(); Devices.reset(); state = '';
      const S = P.S(); S.allday = {};
      for (const k in S.days) S.days[k] = S.days[k].filter(b => !b.ro);
      P.render(); show();
    }
  };
})();
