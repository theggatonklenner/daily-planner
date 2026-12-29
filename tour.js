// The guided tour. It runs on a practice day, so anything pressed along the way is thrown away
// at the end and never saved or synced. A sun crosses the top of the card as it goes.
window.Tour = (() => {
  let P, i = 0, real = null, box, shade, ring, frame = 0, did = false, steps = [];
  const $ = s => document.querySelector(s);
  const phone = () => innerWidth <= 900;

  const STEPS = () => [
    { v: 'home', at: '.day', h: 'This is your day', p: 'Everything in order, with your free time in between. The coloured edge is the sky at that hour. Tap the circle when something is done, or Partly if you made a start. Tap a name to add notes. Sky shows the same day as a timeline you can drag.', do: 'Tick one off' },
    { v: 'home', at: '#add', h: 'Add things like a text', p: 'Type what and when, in any order. "Dentist tue 4pm" goes on Tuesday. "Gym every mon wed fri 7am" repeats. No time at all makes it a to-do.', do: 'Try typing: coffee today 3pm', ok: () => P.S().days[P.today()].length > start.plans || P.S().todos.length > start.todos, yes: 'Added, look at your day' },
    { v: 'home', at: 'button.late', h: 'For the mornings that get away', p: 'Say when you really got up. Fixed plans stay where they are, and everything else moves into the time you have left, or to tomorrow.', do: 'Press I overslept, then Rebuild my day', then: '.day', ok: () => /^Up at/.test(P.msg()), yes: 'Done. The note under your day says what moved' },
    { v: 'home', at: '#en', h: 'Tired? Tell it', p: 'Drag the sun down when you are running low. Today gets lighter and the rest moves to the next few days. Slide it back up and it all returns.', do: 'Drag the sun down to about 15', ok: () => (P.S().energy[P.today()] ?? 100) <= 20, yes: 'One small thing left, then rest' },
    { v: 'home', at: '[data-w=three]', to: '[data-w=dump]', h: 'Three things, and a place to unload', p: 'Top three is for what matters most today. Clear your head is for everything else: one thought per line, press Sort it, and each one lands where it belongs.', do: 'Type a few thoughts and press Sort it' },
    { v: 'home', at: '[data-w=water]', to: '[data-w=mood]', h: 'The small daily things', p: 'Water, sleep, reading and mood take one tap each. Your flower grows when you finish things. Pick which one, and every bloom stays in your garden.', do: 'Tap how you feel today' },
    { v: 'week', at: '.wkc', h: 'Your whole week', p: 'Drag a plan to another day or time. Tap an empty spot to add something there. To make a plan repeat, open it and pick the days.', do: 'Drag any plan to a different day' },
    { v: 'todo', at: '#main > .card', h: 'To-dos that catch up with you', p: 'Give a to-do a day and it shows up when it is due. If a few slip, one button brings them all to today. On the Dashboard, Fit in my to-dos finds gaps for them.', do: 'Press Move all to today', ok: () => !P.late(), yes: 'Caught up' },
    { v: 'habits', at: '#main > .card', h: 'Habits that forgive you', p: 'Seven days in a row earn a rest pass. Miss a day and the pass covers it, so your streak survives. The little moon is a day that was covered.', do: 'Tick today' },
    { v: 'goals', at: '#main > .card', h: 'Goals that fill themselves', p: 'Link a goal to a habit with the pencil, and every tick counts towards it. Or count it yourself with plus and minus.' },
    { v: 'year', at: '.yr', h: 'The big picture', p: 'Pick a word for the year, score each part of your life, and watch the squares fill in as the days go by. Copy my year gives Claude everything it needs to help you plan it.', do: 'Slide a few and watch the shape change' },
    { v: 'review', at: '.review', h: 'Sunday, in five steps', p: 'Every Sunday the planner offers to close the week with you: look back, write a few words, tidy loose ends, and pick three things for next week.' },
    { v: 'home', at: () => phone() ? '#more' : 'nav [data-v=calendar]', to: () => phone() ? null : 'nav [data-v=focus]', h: 'And the rest', p: 'Calendar for the month. Classes for notes on every lesson. Notes for anything. Self care for morning and evening routines. Money for what is left this month. Memories for one line a day. Focus for a timer with your own lengths.' },
    { v: 'home', at: '#tools', h: 'Claude, search, settings and you', p: 'The speech bubble plans things with Claude and puts the answer in your planner. Search finds any plan, note or memory. Settings has colours, 12 or 24 hour time, your wake-up goal, and this tour if you want it again. The round button is your account. At the bottom of the Dashboard you can move, resize and hide the widgets.' }
  ];
  let start = { plans: 0, todos: 0 };

  function practice() {
    const S = P.sample(), t = P.today(), back = n => P.shift(t, -n);
    S.set = { ...P.S().set, view: 'list', layout: '', tabs: '' }; S.sample = false;
    S.todos.unshift({ id: 'tour1', n: 'Return library books', m: 20, due: back(2) }, { id: 'tour2', n: 'Reply to Grandma', m: 10, due: back(1) });
    S.habits[0].d = {}; for (let n = 10; n > 0; n--) if (n !== 2) S.habits[0].d[back(n)] = true;
    const mon = (new Date().getDay() + 6) % 7, plan = (n, h, d, fix) => ({ id: 'tour' + n + h, n, s: h * 60, d, c: 1, fix });
    [['Gym', 7, 60, 1], ['Study', 10, 90], ['Dinner with Mei', 19, 90, 1], ['Groceries', 17, 45], ['Taekwondo', 18, 60, 1], ['Brunch', 11, 90, 1], ['Clean up', 14, 60]].forEach(([n, h, d, f], x) => { if (x !== mon) (S.days[back(mon - x)] ||= []).push(plan(n, h, d, !!f)) });
    S.grown = 34; S.word[new Date().getFullYear() + 1] = 'Steady';
    return S;
  }
  const el = (tag, id) => { const e = document.createElement(tag); e.id = id; document.body.append(e); return e };
  const SKY = p => `<div class="t-sky" aria-hidden="true"><i style="left:${4 + p * 92}%;top:${14 + (p * 2 - 1) ** 2 * 16}px"></i><svg preserveAspectRatio="none" viewBox="0 0 1000 100"><path d="M0 52C150 20 280 40 430 60S760 70 1000 30V100H0z" fill="#2c3350" opacity=".3"/></svg></div>`;

  function open() {
    if (real) return;
    P.closeDialog();
    real = P.S(); P.swap(practice()); i = -1;
    document.documentElement.classList.add('touring');
    shade = el('div', 't-shade'); ring = el('div', 't-ring'); box = el('section', 't-box');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Tour');
    box.addEventListener('click', e => { const a = e.target.closest('button')?.dataset.t; if (a === 'next') move(1); else if (a === 'back') move(-1); else if (a === 'skip') close(false); else if (a === 'done') close(false); else if (a === 'sign') close(true) });
    steps = STEPS(); P.go('home'); draw(); loop();
  }
  function draw() {
    did = false;
    const n = P.S().set.name, last = i === steps.length, s = steps[i];
    box.classList.toggle('mid', i < 0 || last);
    box.innerHTML = SKY(Math.max(0, i + 1) / (steps.length + 1)) + (i < 0
      ? `<h2>Hi${n ? ' ' + P.esc(n) : ''}, this planner is yours</h2><p>It is made for days that don't go to plan. Let me show you around. It takes a few minutes, and it runs on a practice day, so press anything you like.</p><div class="row"><button class="txt" data-t="skip">Skip for now</button><span class="grow"></span><button class="go" data-t="next">Show me around</button></div>`
      : last
      ? `<h2>That's everything${n ? ', ' + P.esc(n) : ''}</h2><p>${P.on() ? 'The practice day disappears now. Your own planner is behind it, with your real calendar in it.' : ''}</p><p class="soft sm">Lost? Start with I overslept and the energy slider. The rest can wait.</p><div class="row"><button data-t="back">Back</button><span class="grow"></span>${P.on() || !window.GOOGLE_CLIENT_ID ? '<button class="go" data-t="done">Start my day</button>' : '<button data-t="done">Not now</button><button class="go" data-t="sign">Sign in with Google</button>'}</div>`
      : `<h2>${s.h}</h2><p>${s.p}</p>${s.do ? `<p class="t-do" aria-live="polite">${P.icon('edit')}<span>${s.do}</span></p>` : ''}<div class="row"><button class="txt" data-t="skip">End tour</button><span class="grow soft sm">${i + 1} of ${steps.length}</span><button data-t="back">Back</button><button class="go" data-t="next">Next</button></div>`);
    box.querySelector('.go').focus({ preventScroll: true });
  }
  function target() {
    const s = steps[i]; if (!s) return null;
    const q = x => typeof x === 'function' ? x() : x, a = $(did && s.then || q(s.at)); if (!a) return null;
    const r = a.getBoundingClientRect(), b = s.to && q(s.to) && $(q(s.to))?.getBoundingClientRect();
    return b ? { left: Math.min(r.left, b.left), top: Math.min(r.top, b.top), right: Math.max(r.right, b.right), bottom: Math.max(r.bottom, b.bottom) } : r;
  }
  function move(d) {
    i = Math.max(-1, Math.min(steps.length, i + d));
    const s = steps[i];
    did = false;
    if (s) {
      // The energy step empties the day, so the later pages start again from a full one.
      if (s.v !== 'home' && P.S().energy[P.today()] != null) P.swap(practice());
      P.go(s.v); start = { plans: P.S().days[P.today()].length, todos: P.S().todos.length };
      aim();
    } else { P.go('home'); scrollTo(0, 0) }
    draw();
  }
  function aim() {
    const s = steps[i], r = target();
    if (r && !(phone() && s.at instanceof Function)) scrollTo(0, Math.max(0, scrollY + r.top - (phone() ? 24 : Math.max(24, (innerHeight - (r.bottom - r.top)) / 2 - 80))));
  }
  function loop() {
    if (!real) return;
    frame = requestAnimationFrame(loop);
    const W = innerWidth, H = innerHeight, r = target(), s = steps[i], bw = box.offsetWidth, bh = box.offsetHeight;
    if (!r) { shade.style.clipPath = 'none'; ring.style.opacity = 0; box.style.cssText = `left:${(W - bw) / 2}px;top:${Math.max(12, (H - bh) / 2)}px`; return }
    const p = 6, roof = phone() ? H - bh - 24 : H - 8;
    const L = Math.max(4, r.left - p), T = Math.max(4, r.top - p), R = Math.min(W - 4, r.right + p), B = Math.max(T + 24, Math.min(phone() && r.top > H * .7 ? H - 4 : roof, r.bottom + p)), c = 14;
    shade.style.clipPath = `path(evenodd, "M0 0H${W}V${H}H0Z M${L + c} ${T}H${R - c}Q${R} ${T} ${R} ${T + c}V${B - c}Q${R} ${B} ${R - c} ${B}H${L + c}Q${L} ${B} ${L} ${B - c}V${T + c}Q${L} ${T} ${L + c} ${T}Z")`;
    ring.style.cssText = `opacity:1;transform:translate(${L}px,${T}px);width:${R - L}px;height:${B - T}px`;
    let x, y;
    if (phone()) { x = (W - bw) / 2; y = r.top > H * .7 ? T - bh - 12 : H - bh - 12 }
    else if (H - B > bh + 20) { x = Math.min(W - bw - 16, Math.max(16, L)); y = B + 12 }
    else if (T > bh + 20) { x = Math.min(W - bw - 16, Math.max(16, L)); y = T - bh - 12 }
    else if (W - R > bw + 20) { x = R + 12; y = Math.max(16, Math.min(H - bh - 16, T)) }
    else { x = W - bw - 24; y = H - bh - 24 }
    box.style.cssText = `left:${x}px;top:${y}px`;
    if (s.ok && !did && s.ok()) { did = true; const d = box.querySelector('.t-do'); d.classList.add('yes'); d.innerHTML = P.icon('tick') + '<span>' + s.yes + '</span>'; if (s.then) aim() }
  }
  function close(sign) {
    cancelAnimationFrame(frame);
    for (const e of [shade, ring, box]) e.remove();
    document.documentElement.classList.remove('touring');
    P.swap(real); real = null;
    P.S().flags.tour = 1; P.go('home'); scrollTo(0, 0);
    if (sign) P.sign();
  }
  addEventListener('keydown', e => { if (real && e.key === 'Escape' && !$('dialog[open]')) close(false) });
  return {
    open, on: () => !!real,
    start(p) { P = p }, first() { if (!P.S().flags.tour) open() }
  };
})();
