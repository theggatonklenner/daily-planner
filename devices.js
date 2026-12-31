// Keeps the planner the same on every device signed in to the same Google account.
// Each device writes only its own file in the app's private Google Drive folder, so two
// devices can never overwrite each other. Every item carries the time it last changed,
// and the newest version of each item wins.
window.Devices = (() => {
  const FILES = 'https://www.googleapis.com/drive/v3/files', UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
  const LISTS = ['todos', 'goals', 'money', 'care', 'mem', 'streaks', 'notes', 'repeats', 'asks'], DATED = ['water', 'mood', 'sleep', 'focus', 'energy', 'gdone', 'top', 'pages', 'word', 'wheel', 'skip', 'words', 'weekTop', 'closed', 'cals', 'flags', 'up', 'wakeOn', 'gnote', 'classes', 'lessons'];
  const blank = () => ({ dev: crypto.randomUUID().slice(0, 8), rec: {}, seen: {}, sent: '' });
  let st = blank(), KEY = '';
  const keep = () => { if (KEY) try { localStorage.setItem(KEY, JSON.stringify(st)) } catch {} };
  // Same text for the same content, whatever order the fields are in.
  const same = v => JSON.stringify(v, (k, x) => x === false ? undefined : x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(i => [i, x[i]])) : x) ?? 'null';
  const others = () => Object.entries(st.rec).reduce((n, [k, [v]]) => k.startsWith('grow/') && k !== 'grow/' + st.dev ? n + (v || 0) : n, 0);

  // The planner as a flat set of items.
  function flatten(P) {
    const S = P.S(), out = {}, base = P.defaults().set;
    for (const k in S.days) for (const b of S.days[k]) if (!b.ro && !b.x && !P.pristine(b, k)) out['plan/' + b.id] = { ...b, k };
    for (const l of LISTS) for (const o of S[l]) if (!o.x) out[l + '/' + o.id] = o;
    for (const h of S.habits) if (!h.x) { out['habits/' + h.id] = { id: h.id, n: h.n }; for (const d in h.d) if (h.d[d]) out['tick/' + h.id + '/' + d] = 1 }
    for (const m of DATED) for (const d in S[m]) if (S[m][d] !== false) out[m + '/' + d] = S[m][d];
    for (const d in S.careDone) for (const i in S.careDone[d]) if (S.careDone[d][i]) out['cared/' + d + '/' + i] = 1;
    for (const k in base) if (S.set[k] !== base[k]) out['set/' + k] = S.set[k];
    const grown = S.grown - others();
    if (grown) out['grow/' + st.dev] = grown;
    return out;
  }
  function apply(P, key, v) {
    const S = P.S(), [m, a, b] = key.split('/');
    const swap = (list, o) => { const i = list.findIndex(x => x.id === a); if (i < 0) o && list.push(o); else o ? list.splice(i, 1, o) : list.splice(i, 1) };
    if (m === 'plan') {
      for (const k in S.days) S.days[k] = S.days[k].filter(x => x.id !== a);
      if (v) { const { k, ...plan } = v; (S.days[k] ||= []).push(plan) }
    } else if (LISTS.includes(m)) swap(S[m], v && { ...v });
    else if (m === 'habits') swap(S.habits, v && { ...v, d: S.habits.find(h => h.id === a)?.d || {} });
    else if (m === 'tick') { const h = S.habits.find(h => h.id === a); if (h) v ? h.d[b] = true : delete h.d[b] }
    else if (DATED.includes(m)) v == null ? delete S[m][a] : S[m][a] = v;
    else if (m === 'cared') { const d = S.careDone[a] ||= {}; v ? d[b] = true : delete d[b] }
    else if (m === 'set' && a in S.set) S.set[a] = v ?? P.defaults().set[a];
  }
  // Items from a newer version of the planner are carried along, never treated as deleted.
  const known = k => /^(plan|habits|tick|cared|set|grow)\//.test(k) || [...LISTS, ...DATED].includes(k.split('/')[0]);
  function changes(P) {
    const now = flatten(P), out = [];
    for (const k in now) if (!st.rec[k] || same(st.rec[k][0]) !== same(now[k])) out.push([k, now[k]]);
    for (const k in st.rec) if (!(k in now) && st.rec[k][0] != null && known(k) && (!k.startsWith('grow/') || k === 'grow/' + st.dev)) out.push([k, null]);
    return out;
  }
  function note(P) {
    // On a device's first sync, what the account already holds takes priority.
    const first = !Object.keys(st.rec).length;
    for (const [k, v] of changes(P)) st.rec[k] = [v == null ? null : JSON.parse(same(v)), first ? 1 : Math.max(Date.now(), (st.rec[k]?.[1] || 0) + 1)];
  }

  async function sync(P, request) {
    const files = [];
    let page = '';
    do {
      const r = await request('GET', FILES + '?' + new URLSearchParams({ spaces: 'appDataFolder', pageSize: '100', fields: 'nextPageToken,files(id,name,modifiedTime)', ...(page && { pageToken: page }) }));
      files.push(...(r.files || []).filter(f => /^planner-\w+\.json$/.test(f.name)));
      page = r.nextPageToken;
    } while (page);
    const fresh = files.filter(f => st.seen[f.id] !== f.modifiedTime), got = [];
    for (const f of fresh) got.push([f, await request('GET', `${FILES}/${f.id}?alt=media`)]);
    while (P.busy()) await new Promise(r => setTimeout(r, 400));
    note(P);
    const win = {};
    for (const [f, doc] of got) {
      for (const k in doc?.rec || {}) { const r = doc.rec[k]; if (Array.isArray(r) && !/__proto__|constructor|prototype/.test(k) && r[1] > (st.rec[k]?.[1] || 0)) { st.rec[k] = r; win[k] = r[0] } }
      st.seen[f.id] = f.modifiedTime;
    }
    const keys = Object.keys(win);
    // Habits before their ticks, or the ticks have nowhere to go.
    for (const k of keys.sort((a, b) => a.startsWith('tick/') - b.startsWith('tick/'))) apply(P, k, win[k]);
    P.S().grown = Math.max(0, others() + (st.rec['grow/' + st.dev]?.[0] || 0));
    // Only now is this the newest copy, so yesterday's unfinished plans can move to today.
    const rolled = P.roll();
    if (rolled) note(P);
    keep();
    if (keys.length || rolled) P.render();
    const body = JSON.stringify({ v: 1, rec: st.rec });
    if (body === st.sent) return;
    const name = `planner-${st.dev}.json`, mine = files.find(f => f.name === name);
    let saved;
    if (mine) saved = await request('PATCH', `${UPLOAD}/${mine.id}?uploadType=media&fields=id,modifiedTime`, body, 'application/json');
    else {
      const edge = 'late-start-' + st.dev;
      saved = await request('POST', UPLOAD + '?uploadType=multipart&fields=id,modifiedTime', `--${edge}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify({ name, parents: ['appDataFolder'] })}\r\n--${edge}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${edge}--`, 'multipart/related; boundary=' + edge);
    }
    st.seen[saved.id] = saved.modifiedTime; st.sent = body; keep();
  }
  return {
    sync, dirty: P => changes(P).length > 0,
    // After restoring a backup: anything missing from it comes back from the account instead of being deleted.
    refill(P) { const now = flatten(P); for (const k in st.rec) if (!(k in now) && known(k) && !k.startsWith('grow/')) delete st.rec[k]; st.seen = {}; keep() },
    open(key) { KEY = key; try { st = JSON.parse(localStorage.getItem(key)) || blank() } catch { st = blank() } },
    async erase(request) {
      for (let r; (r = await request('GET', FILES + '?' + new URLSearchParams({ spaces: 'appDataFolder', pageSize: '100', fields: 'files(id)' }))).files?.length;)
        for (const f of r.files) await request('DELETE', FILES + '/' + f.id);
    }
  };
})();
