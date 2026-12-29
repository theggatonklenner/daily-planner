// Follows up on change requests. The project is public, so where each one is up to can be read
// from GitHub without signing in. The requests themselves are kept with the person's planner.
window.Asks = (() => {
  const REPO = 'theggatonklenner/daily-planner', OWNER = REPO.split('/')[0], opened = Date.now();
  const DONE = ['live', 'no', 'none', 'fail'], WORDS = {
    sent: 'Claude is building it', ready: 'Built, waiting to be approved', live: 'Live',
    no: 'Not going ahead', none: 'Nothing needed changing', fail: 'It could not be built'
  };
  let P, running = false;
  const waiting = () => (P.S()?.asks || []).filter(a => !DONE.includes(a.st) && Date.now() - a.at < 30 * 864e5);
  const get = async path => { const r = await fetch(`https://api.github.com/repos/${REPO}/${path}`); if (!r.ok) throw new Error('GitHub answered ' + r.status); return r.json() };
  const plain = t => String(t || '').replace(/\u200b/g, '').replace(/\r\n/g, '\n').trim();

  async function place(a, all) {
    const used = P.S().asks.map(x => x.no);
    const issue = all.find(i => !i.pull_request && i.user?.login === OWNER && (a.no ? i.number === a.no : !used.includes(i.number) && plain(i.body) === a.n && Math.abs(new Date(i.created_at) - a.at) < 3600e3));
    if (!issue) return;
    a.no = issue.number;
    const pr = all.find(i => i.pull_request && [OWNER, 'github-actions[bot]'].includes(i.user?.login) && new RegExp(`Closes #${a.no}\\b`).test(i.body || ''));
    const merged = pr?.pull_request.merged_at;
    // The site takes a minute or two to publish after a change is approved.
    if (merged) return Date.now() - new Date(merged) > 12e4 ? 'live' : 'ready';
    if (pr) return pr.state === 'open' ? 'ready' : 'no';
    if (issue.state === 'closed') return 'no';
    if (!issue.comments) return 'sent';
    const said = (await get(`issues/${a.no}/comments`)).filter(c => c.user?.login === 'github-actions[bot]').map(c => c.body).join('\n');
    // Claude's own reason, up to the end of its first paragraph.
    const none = /^Nothing was changed\.\s+([\s\S]+?)(?:\n\s*\n|$)/m.exec(said);
    if (none) a.why = none[1].replace(/[*_`]/g, '').slice(0, 300);
    return /^Nothing was changed/m.test(said) ? 'none' : /could not be built|budget for this month/.test(said) ? 'fail' : /^Open the proposal here/m.test(said) ? 'ready' : 'sent';
  }
  async function check() {
    if (running || !P || !navigator.onLine || document.hidden || !waiting().length) return;
    running = true;
    try {
      const all = await get('issues?state=all&per_page=50');
      let news = false;
      for (const a of waiting()) { const st = await place(a, all); if (st && st !== a.st) { a.st = st; news = true } }
      if (news) { P.save(); if (!P.busy()) P.render() }
    } catch (e) { console.warn('Requests:', e.message) }
    running = false;
  }
  return {
    start(p) { P = p; setTimeout(check, 4000); setInterval(check, 300000); document.addEventListener('visibilitychange', check) },
    add(q) { P.S().asks.push({ id: crypto.randomUUID().slice(0, 12), n: plain(q).slice(0, 3000), at: Date.now(), st: 'sent' }); P.save(); setTimeout(check, 20000) },
    check, word: a => WORDS[a.st] || WORDS.sent,
    news: () => P ? P.S().asks.filter(a => DONE.includes(a.st) && !a.seen) : [],
    // A planner opened before the change went live has to be refreshed to show it.
    stale: () => Date.now() - opened > 6e4
  };
})();
