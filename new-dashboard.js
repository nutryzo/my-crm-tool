/* Nutryzo: new Dashboard, built from the design mockup.
   - Phones: one column. Tablets (560px and wider): two columns. Laptops (860px and wider): three columns.
   - It only reads your data and opens pages and pop-ups the app already has.
   - It never saves, changes or deletes anything by itself.
   To undo: remove the line that loads new-dashboard.js from index.html. */
(function () {
  'use strict';
  if (typeof home !== 'function' || typeof render !== 'function') return;

  var oldHome = home;
  var st = { p: 'day', all: false };

  /* ---------- small helpers ---------- */
  function I(d, s) { s = s || 20; return '<svg class="nzd-i" viewBox="0 0 24 24" width="' + s + '" height="' + s + '" aria-hidden="true">' + d + '</svg>'; }
  var IC = {
    meal: '<path d="M4 11h16a8 8 0 0 1-16 0z"/><path d="M12 3v4M8 5v2M16 5v2"/>',
    bike: '<circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><path d="M6 17l4-8h5l3 8M10 9H7"/>',
    up: '<path d="M7 17L17 7M9 7h8v8"/>',
    next: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    filt: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    tick: '<path d="M5 12l5 5 9-10"/>',
    user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.6 3-6 7-6s7 2.4 7 6"/>',
    bill: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    truck: '<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    cash: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-6 7-6s7 2.5 7 6M16 4a3.5 3.5 0 0 1 0 7M18 14c2.5.6 4 2.8 4 6"/>'
  };
  function arr(x) { return Array.isArray(x) ? x : []; }
  function num(x) { var n = Number(x); return isFinite(n) ? n : 0; }
  function day(x) { return String(x || '').slice(0, 10); }
  function dow(k) { return new Date(k + 'T00:00:00').getDay(); }
  function monday(k) { return addDay(k, -((dow(k) + 6) % 7)); }
  function ymd(y, m, d) { return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0'); }
  function lastDay(y, m) { return new Date(y, m, 0).getDate(); }
  function fmt(k, o) { return new Date(k + 'T00:00:00').toLocaleDateString('en-IN', o); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function cap() { try { return typeof glCap === 'function' ? glCap() : 50; } catch (e) { return 50; } }

  /* is a meal planned for this day? (same rule as the old meal card) */
  function planned(d) {
    var p = (S.plan || {})[d], m = S.menu || {};
    if (!p || p.st === 'Draft') return false;
    return !!(arr(m.s).find(function (x) { return x.id === p.salad; }) || arr(m.d).find(function (x) { return x.id === p.drink; }));
  }
  function mealName(d) {
    var p = (S.plan || {})[d], m = S.menu || {};
    if (!p || p.st === 'Draft') return '';
    var s = arr(m.s).find(function (x) { return x.id === p.salad; });
    if (s) return esc(s.name) + (num(s.price) ? ' · ' + inr(s.price) : '');
    var k = arr(m.d).find(function (x) { return x.id === p.drink; });
    return k ? esc(k.name) : '';
  }

  /* ---------- period: Daily / Weekly / Monthly / Yearly ---------- */
  var PERS = [['day', 'Daily', 'Today’s numbers'], ['week', 'Weekly', 'Monday to today'], ['month', 'Monthly', '1st to today'], ['year', 'Yearly', '1 January to today']];
  function period(p, T) {
    var y = +T.slice(0, 4), m = +T.slice(5, 7), sd = { weekday: 'short', day: 'numeric', month: 'short' };
    if (p === 'week') { var s = monday(T); return { a: s, b: addDay(s, 6), name: 'Weekly', title: 'This week', note: s === T ? 'Monday' : 'Since ' + fmt(s, sd), w: 'this week' }; }
    if (p === 'month') return { a: ymd(y, m, 1), b: ymd(y, m, lastDay(y, m)), name: 'Monthly', title: 'This month', note: fmt(T, { month: 'long', year: 'numeric' }), w: 'this month' };
    if (p === 'year') return { a: ymd(y, 1, 1), b: ymd(y, 12, 31), name: 'Yearly', title: 'This year', note: String(y), w: 'this year' };
    return { a: T, b: T, name: 'Daily', title: 'Today', note: fmt(T, { weekday: 'short', day: 'numeric', month: 'long' }), w: 'today' };
  }

  /* ---------- chart: delivered meals ---------- */
  function buckets(p, T, cnt) {
    var B = [], y = +T.slice(0, 4), m = +T.slice(5, 7), i;
    if (p === 'week') {
      var s = monday(T);
      for (i = 5; i >= 0; i--) { var a = addDay(s, -7 * i); B.push({ a: a, b: addDay(a, 6), l: i === 0 ? 'This wk' : fmt(a, { day: 'numeric', month: 'short' }) }); }
      return { note: 'Last 6 weeks', B: B };
    }
    if (p === 'month') {
      for (i = 5; i >= 0; i--) { var yy = y, mm = m - i; while (mm < 1) { mm += 12; yy--; } B.push({ a: ymd(yy, mm, 1), b: ymd(yy, mm, lastDay(yy, mm)), l: fmt(ymd(yy, mm, 1), { month: 'short' }) }); }
      return { note: 'Last 6 months', B: B };
    }
    if (p === 'year') {
      for (i = 1; i <= 12; i++) B.push({ a: ymd(y, i, 1), b: ymd(y, i, lastDay(y, i)), l: fmt(ymd(y, i, 1), { month: 'narrow' }) });
      return { note: 'Each month of ' + y, B: B };
    }
    /* last 6 delivery days: Sundays are left out unless they had orders */
    var ds = [T], k = T, g = 0;
    while (ds.length < 6 && g < 60) { k = addDay(k, -1); g++; if (dow(k) !== 0 || cnt[k]) ds.unshift(k); }
    ds.forEach(function (d) { B.push({ a: d, b: d, l: d === T ? 'Today' : fmt(d, { weekday: 'short' }) }); });
    return { note: 'Last ' + ds.length + ' delivery days', B: B };
  }

  /* ---------- the page ---------- */
  function build() {
    var T = today(), TM = addDay(T, 1), C = arr(S.c), O = arr(S.o), X = arr(S.t);
    var live = C.filter(function (c) { return c.st !== 'Archived'; });
    var hr = new Date().getHours(), hi = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
    var dt = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

    /* Today's tasks */
    var tasks = [];
    if (!C.length) {
      tasks.push(['em', IC.plus, 'Add your first customer', 'Start here', 'nzd.add()']);
    } else {
      if (!planned(T)) tasks.push(['em', IC.meal, 'Plan today’s meal', 'Not planned yet', 'openPlan(today())']);
      else if (!planned(TM)) tasks.push(['em', IC.meal, 'Plan tomorrow’s meal', 'Today is planned · tomorrow is not', "openPlan(addDay(today(),1))"]);
      var un = O.filter(function (o) { return day(o.date) === T && open(o) && !o.sid; }).length;
      if (un) tasks.push(['pl', IC.bike, plural(un, 'delivery needs a rider', 'deliveries need a rider'), 'Assign them on the Delivery page', 'goD()']);
      var owe = C.map(function (c) { return cst(c).due; }).filter(function (d) { return d > 0; });
      var out = owe.reduce(function (a, d) { return a + d; }, 0);
      if (out > 0) tasks.push(['gd', '<text x="12" y="17" text-anchor="middle" font-size="17" font-weight="700" stroke="none" fill="currentColor">₹</text>', inr(out) + ' to collect', 'From ' + plural(owe.length, 'customer', 'customers'), 'nzd.owes()']);
    }
    var tile = function (t) {
      return '<button type="button" class="nzd-tile ' + t[0] + '" onclick="' + t[4] + '"><span class="nzd-ti">' + I(t[1], 20) + '</span><span class="nzd-tt"><b>' + t[2] + '</b><span>' + t[3] + '</span></span><span class="nzd-ar">' + I(IC.up, 16) + '</span></button>';
    };
    var hello = '<section class="nzd-cd nzd-hi"><div class="nzd-hg"><span class="nzd-dt">' + esc(dt) + '</span><h1 class="nzd-h">' + hi + ', Team ' + esc(bizN()) + '</h1><span class="nzd-sub">' + (tasks.length ? 'Here’s what needs you today.' : 'All done for now.') + '</span></div>'
      + '<h2 class="nzd-h2 sm">Today’s tasks</h2>'
      + (tasks.length ? '<div class="nzd-tasks">' + tasks.map(tile).join('') + '</div>' : '<div class="nzd-none">' + I(IC.tick, 18) + 'Nothing needs you right now.</div>')
      + '</section>';

    var quick = '<section class="nzd-qs"><h2 class="nzd-h2">Quick actions</h2><div class="nzd-qg">'
      + [['q1', IC.plus, 'Add customer', 'nzd.add()'], ['q2', IC.cal, 'Plan today’s meal', 'openPlan(today())'], ['q3', IC.chat, 'Message riders', "openMsg('')"], ['q4', IC.users, 'All customers', 'nzd.all()']]
        .map(function (q) { return '<button type="button" class="nzd-qa" onclick="' + q[3] + '"><span class="nzd-qi ' + q[0] + '">' + I(q[1], 18) + '</span>' + q[2] + '</button>'; }).join('')
      + '</div><div class="nzd-lk"><button type="button" onclick="showWeek()">Weekly menu</button><button type="button" onclick="showPlans()">All meal plans</button></div></section>';

    if (!C.length) return '<div class="nzd">' + hello + quick + '</div>';

    /* Numbers for the chosen period */
    var P = period(st.p, T);
    var pb = P.b < T ? P.b : T; /* count up to today only */
    var inP = function (d) { d = day(d); return d >= P.a && d <= pb; };
    var os = O.filter(function (o) { return inP(o.date) && o.status !== 'Rejected'; });
    var del = os.filter(function (o) { return o.status === 'Delivered'; }).length, left = os.filter(open).length;
    var pays = X.filter(function (x) { return x.type === 'Income' && inP(x.date); });
    var col = pays.reduce(function (a, x) { return a + num(x.amt); }, 0);
    var skipT = live.filter(function (c) { return arr(c.hol).indexOf(T) >= 0; }).length;
    var n = live.length, cp = cap();
    var worth = os.reduce(function (a, o) { return a + num(o.amt); }, 0);
    var K = st.p === 'day'
      ? [['Orders today', os.length, mealName(T) || 'Meal not planned yet', 0, 'goT(0)', 'pl', IC.bill],
         ['To deliver', left, del + ' delivered' + (skipT ? ' · ' + skipT + ' skipping' : ''), 0, 'goD()', 'gd', IC.truck]]
      : [['Orders ' + P.w, os.length, os.length ? 'Worth ' + inr(worth) : 'No orders yet', 0, "go('orders')", 'pl', IC.bill],
         ['Delivered', del, left ? left + ' still to deliver' : os.length ? 'All delivered' : 'Nothing to deliver', 0, 'goD()', 'gd', IC.truck]];
    K.unshift(['Active customers', n, n > cp ? (n - cp) + ' over the ' + cp + ' limit' : 'of ' + cp + ' limit', 1, 'nzd.act()', 'em', IC.user]);
    K.push(['Collected ' + P.w, inr(col), pays.length ? plural(pays.length, 'payment', 'payments') : 'No payments yet', 1, 'goF()', 'em', IC.cash]);
    var kpi = function (k) {
      return '<button type="button" class="nzd-k" onclick="' + k[4] + '"><span class="nzd-kh"><span class="nzd-kl">' + k[0] + '</span><span class="nzd-kc ' + k[5] + '">' + I(k[6], 15) + '</span></span><b class="nzd-kv">' + k[1] + '</b><span class="nzd-ks' + (k[3] ? ' g' : '') + '">' + k[2] + '</span></button>';
    };
    var menu = PERS.map(function (o) {
      var on = o[0] === st.p;
      return '<button type="button" class="pi nzd-pi' + (on ? ' on' : '') + '" role="menuitemradio" aria-checked="' + on + '" onclick="nzd.per(\'' + o[0] + '\')"><span class="nzd-pl"><b>' + o[1] + '</b><small>' + o[2] + '</small></span>' + (on ? I(IC.tick, 16) : '') + '</button>';
    }).join('');
    var nums = '<div class="nzd-ph"><div class="nzd-hg"><span class="nzd-dt">' + esc(P.note) + '</span><h2 class="nzd-h2">' + P.title + '</h2></div>'
      + '<div class="pw"><button type="button" class="nzd-pt" aria-haspopup="menu" aria-label="Show numbers for: ' + P.name + '" onclick="tgp(\'pp-nzd\')">' + I(IC.filt, 16) + P.name + I(IC.down, 14) + '</button>'
      + '<div class="pop pr nzd-pop" id="pp-nzd" role="menu" hidden><div class="nzd-pop-h">Show numbers for</div>' + menu + '</div></div></div>'
      + '<section class="nzd-kg" aria-label="' + P.title + ' in numbers">' + K.map(kpi).join('') + '</section>';

    /* Deliveries chart */
    var dl = {}, rt = {};
    O.forEach(function (o) { var d = day(o.date); if (o.status === 'Delivered') dl[d] = (dl[d] || 0) + 1; else if (o.status === 'Rejected') rt[d] = (rt[d] || 0) + 1; });
    var all = {}; O.forEach(function (o) { var d = day(o.date); all[d] = 1; });
    var ch = buckets(st.p, T, all), B = ch.B, A = B[0].a, Z = B[B.length - 1].b;
    var sumIn = function (map, a, b) { var s = 0; for (var d in map) if (d >= a && d <= b) s += map[d]; return s; };
    var vals = B.map(function (b) { return sumIn(dl, b.a, b.b); });
    var mx = Math.max.apply(null, vals.concat([1]));
    var curI = B.findIndex(function (b) { return T >= b.a && T <= b.b; });
    var skipN = 0; live.forEach(function (c) { arr(c.hol).forEach(function (d) { d = day(d); if (d >= A && d <= Z && d <= T) skipN++; }); });
    var bars = vals.map(function (v, i) {
      var h = v === 0 ? 4 : Math.max(8, Math.round(v / mx * 100));
      return '<i class="nzd-bar' + (v === 0 ? ' z' : i === curI ? ' cur' : '') + '" style="height:' + h + '%"></i>';
    }).join('');
    var labs = B.map(function (b, i) { return '<span' + (i === curI ? ' class="on"' : '') + '>' + esc(b.l) + '</span>'; }).join('');
    var aria = 'Delivered meals, ' + ch.note + ': ' + B.map(function (b, i) { return b.l + ' ' + vals[i]; }).join(', ');
    var gap = B.length > 6 ? 5 : 10;
    var chart = '<section class="nzd-cd nzd-sec nzd-ch"><div class="nzd-sh"><div class="nzd-hg"><span class="nzd-dt">' + esc(ch.note) + '</span><h2 class="nzd-h2">Deliveries</h2></div>'
      + '<button type="button" class="nzd-rb" aria-label="Open reports" onclick="go(\'reports\')">' + I(IC.next, 18) + '</button></div>'
      + '<div class="nzd-bars" role="img" aria-label="' + esc(aria) + '" style="gap:' + gap + 'px">' + bars + '</div>'
      + '<div class="nzd-bl" style="gap:' + gap + 'px">' + labs + '</div>'
      + '<div class="nzd-lg"><span><i class="d1"></i>Delivered ' + sumIn(dl, A, Z) + '</span><span><i class="d2"></i>Skipped ' + skipN + '</span><span><i class="d3"></i>Returned ' + sumIn(rt, A, Z) + '</span></div></section>';

    /* Month goal */
    var goal = '';
    if (typeof glData === 'function') {
      var g = glData(), gg = num(g.goal) || 1;
      var mn = new Date(+g.ym.slice(0, 4), +g.ym.slice(5, 7) - 1, 1).toLocaleDateString('en-IN', { month: 'long' });
      var pp = Math.max(0, Math.min(100, g.P / gg * 100)), cpp = Math.max(0, Math.min(100, g.n / (num(g.cap) || 1) * 100));
      goal = '<section class="nzd-cd nzd-sec nzd-gl"><div class="nzd-gh"><h2 class="nzd-h2">' + esc(mn) + ' goal</h2><button type="button" class="nzd-tl" onclick="glEdit()">Change goal</button></div>'
        + '<div class="nzd-gr"><div class="nzd-gt"><span>Profit so far</span><b>' + inr(g.P) + ' <small>of ' + inr(g.goal) + '</small></b></div>'
        + '<div class="nzd-tr" role="progressbar" aria-label="Profit toward the monthly goal" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(pp) + '"><i class="gd" style="width:' + pp + '%"></i></div></div>'
        + '<div class="nzd-gr"><div class="nzd-gt"><span>Customers</span><b>' + g.n + ' <small>of ' + g.cap + '</small></b></div>'
        + '<div class="nzd-tr" role="progressbar" aria-label="Customers toward your limit" aria-valuemin="0" aria-valuemax="' + g.cap + '" aria-valuenow="' + g.n + '"><i class="pl" style="width:' + cpp + '%"></i></div></div></section>';
    }

    /* Plans ending soon (and trials to turn into a plan) */
    var rows = [];
    live.forEach(function (c) {
      if (c.kind === 'Trial') {
        var to = O.filter(function (o) { return o.cid === c.id; }).sort(function (a, b) { return day(a.date).localeCompare(day(b.date)); });
        var dv = to.filter(function (o) { return o.status === 'Delivered'; }), up = to.filter(open), last = dv[dv.length - 1], nx = up[0];
        var tx = nx && day(nx.date) === T ? 'trial box today' : last ? 'trial box delivered ' + (day(last.date) === T ? 'today' : cpD(day(last.date))) : nx ? 'trial box ' + cpD(day(nx.date)) : 'no trial box yet';
        rows.push({ c: c, t: 1, k: 0, sub: tx });
        return;
      }
      if (!c.plen) return;
      var e = planEnd(c); if (!e) return;
      var d = daysLeft(c); if (d == null || d < -7 || d > 7) return;
      rows.push({ c: c, t: 0, k: d, sub: d < 0 ? 'plan ended ' + cpD(e) : d === 0 ? 'ends today' : d === 1 ? 'ends tomorrow' : 'ends ' + cpD(e) });
    });
    rows.sort(function (a, b) { return a.t - b.t || a.k - b.k; });
    var MAX = 5, shown = st.all ? rows : rows.slice(0, MAX);
    var AV = ['em', 'gd', 'pl'];
    var row = function (r, i) {
      var c = r.c, id = esc(c.id), nm = String(c.name || '?');
      var btn = r.t ? '<button type="button" class="nzd-rn" data-id="' + id + '" onclick="nzd.offer(this.dataset.id)">Offer a plan</button>'
        : '<button type="button" class="nzd-rn' + (r.k <= 1 ? ' solid' : '') + '" data-id="' + id + '" onclick="nzd.renew(this.dataset.id)">Renew</button>';
      return '<div class="nzd-row"><button type="button" class="nzd-who" data-id="' + id + '" onclick="openP(this.dataset.id)"><span class="nzd-av ' + AV[i % 3] + '">' + esc(nm.trim().charAt(0).toUpperCase() || '?') + '</span>'
        + '<span class="nzd-wt"><b>' + esc(nm) + '</b><span>' + [c.area ? esc(c.area) : '', r.sub].filter(Boolean).join(' · ') + '</span></span></button>' + btn + '</div>';
    };
    var plans = '<section class="nzd-cd nzd-sec nzd-pls"><div class="nzd-sh c"><h2 class="nzd-h2">Plans ending soon</h2><button type="button" class="nzd-rb" aria-label="See customers whose plan ends soon" onclick="goEnd()">' + I(IC.next, 18) + '</button></div>'
      + (rows.length ? shown.map(row).join('') : '<div class="nzd-none sm">No plan ends in the next 7 days.</div>')
      + (rows.length > MAX ? '<button type="button" class="nzd-more" onclick="nzd.more()">' + (st.all ? 'Show less' : 'Show ' + (rows.length - MAX) + ' more') + '</button>' : '')
      + '</section>';

    return '<div class="nzd nzd-full">' + hello + nums + chart + goal + plans + quick + '</div>';
  }

  /* ---------- actions used by the buttons above ---------- */
  window.nzd = {
    per: function (k) { st.p = k; try { tgp(''); } catch (e) {} render(); },
    more: function () { st.all = !st.all; render(); },
    renew: function (id) { if (!cby(id)) return; cv.id = id; openRenew(); },
    offer: function (id) { if (!cby(id)) return; cv.id = id; openStart(); },
    act: function () { cvv = 'active'; cvn = 25; cv.q = ''; goC(); },
    owes: function () { cvv = 'owes'; cvn = 25; cv.q = ''; goC(); },
    all: function () { cvv = 'all'; cvn = 25; cv.q = ''; goC(); },
    add: function () { cv.v = 'add'; go('customers'); }
  };

  /* ---------- the new Dashboard on every screen size (the old one only if this fails) ---------- */
  home = function () {
    try { return build(); }
    catch (e) { try { console.warn('New dashboard could not load, showing the old one.', e); } catch (x) {} return oldHome(); }
  };

  /* ---------- styles ---------- */
  var css = [
    '.nzd{--e1:linear-gradient(120deg,#022c22 0%,#054a37 55%,#065f46 100%);--e2:#065f46;--l1:linear-gradient(120deg,#4a1d40 0%,#6b2e5f 55%,#6b2e5f 100%);--l2:#6b2e5f;--g1:linear-gradient(120deg,#6b4a00 0%,#7a5600 55%,#8a6100 100%);--g2:#c9a227;--g3:#fff;',
    '--bar:linear-gradient(180deg,#022c22,#065f46 55%,#9ccdb8);--bar0:#e6ede8;--cur:repeating-linear-gradient(135deg,#c4e3d5 0 6px,#d6ede3 6px 12px);--curb:#065f46;--grid:#eef4f0;--line:#ebf0ec;--ring:#d3e2da;--track:#e6ede8;',
    '--gbar:linear-gradient(90deg,#8a6100,#c9a227);--cbar:linear-gradient(90deg,#5c2550,#6b2e5f);--solid:#022c22;--q1:linear-gradient(135deg,#022c22,#065f46);--q2:linear-gradient(135deg,#054a37,#3f8f6f);--q3:linear-gradient(135deg,#5c2550,#6b2e5f);--q4:linear-gradient(135deg,#8a6100,#c9a227);',
    '--d1:#065f46;--d2:#c9a227;--d3:#6b2e5f;--ab1:#d6ede3;--at1:#022c22;--ab2:#f6ebcc;--at2:#6b4a00;--ab3:#f3e3ef;--at3:#5c2550;--k1:#065f46;--k2:#8a6100;--k3:#6b2e5f;--lnk:#065f46;',
    'display:flex;flex-direction:column;gap:16px;color:var(--tx)}',
    '.nzd *{box-sizing:border-box}',
    '.nzd .nzd-i{fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}',
    '.nzd .nzd-cd{background:var(--cd);border:1px solid var(--bd);border-radius:22px;box-shadow:var(--shc)}',
    '.nzd .nzd-hi{padding:20px 16px 18px;display:flex;flex-direction:column;gap:14px}',
    '.nzd .nzd-sec{padding:18px 16px;display:flex;flex-direction:column;gap:14px}',
    '.nzd .nzd-hg{display:flex;flex-direction:column;gap:2px;min-width:0}',
    '.nzd .nzd-dt{font-size:12px;color:var(--mu)}',
    '.nzd .nzd-sub{font-size:13px;color:var(--mu)}',
    'html.crm .nzd h1.nzd-h{margin:0;font-size:26px;font-weight:800;letter-spacing:-.02em;line-height:1.15;color:var(--tx)}',
    'html.crm .nzd h2.nzd-h2{margin:0;font-size:18px;font-weight:700;line-height:1.25;color:var(--tx);text-transform:none;letter-spacing:0}',
    'html.crm .nzd h2.nzd-h2.sm{font-size:16px;margin-top:4px}',
    '.nzd .nzd-tasks{display:flex;flex-direction:column;gap:14px;padding-top:6px}',
    'html.crm .nzd button.nzd-tile{position:relative;display:flex;flex-direction:row;align-items:center;justify-content:flex-start;gap:12px;width:100%;min-height:72px;margin:0;padding:14px 56px 14px 14px;border:0;border-radius:16px;background:var(--e1);color:#fff;text-align:left;font:inherit;line-height:1.3;box-shadow:none;cursor:pointer}',
    'html.crm .nzd button.nzd-tile.pl{background:var(--l1)}html.crm .nzd button.nzd-tile.gd{background:var(--g1)}',
    '.nzd .nzd-ti{width:42px;height:42px;flex:none;border-radius:50%;background:rgba(255,255,255,.16);display:flex;align-items:center;justify-content:center;color:#fff}',
    '.nzd .nzd-tt{display:flex;flex-direction:column;gap:2px;min-width:0}.nzd .nzd-tt b{font-size:15px;font-weight:700}.nzd .nzd-tt span{font-size:12px;opacity:.9}',
    '.nzd .nzd-ar{position:absolute;top:-6px;right:-6px;width:38px;height:38px;border-radius:50%;background:var(--e2);box-shadow:0 0 0 6px var(--cd);display:flex;align-items:center;justify-content:center;color:#fff}',
    '.nzd .nzd-tile.pl .nzd-ar{background:var(--l2)}.nzd .nzd-tile.gd .nzd-ar{background:var(--g2);color:var(--g3)}',
    '.nzd .nzd-ar .nzd-i{stroke-width:2.4}',
    '.nzd .nzd-none{display:flex;align-items:center;gap:10px;padding:14px;border-radius:16px;background:var(--ab1);color:var(--at1);font-size:14px;font-weight:600}.nzd .nzd-none.sm{background:none;color:var(--mu);padding:6px 0 10px;font-weight:500}',
    '.nzd .nzd-ph{display:flex;align-items:center;justify-content:space-between;gap:10px}',
    'html.crm .nzd button.nzd-pt{display:inline-flex;flex-direction:row;align-items:center;gap:8px;width:auto;min-height:44px;margin:0;padding:0 12px 0 14px;border:1.5px solid var(--ring);border-radius:999px;background:var(--cd);color:var(--tx);font:inherit;font-size:13px;font-weight:600;box-shadow:none;cursor:pointer}',
    '.nzd .nzd-pt .nzd-i:first-child{color:var(--lnk)}.nzd .nzd-pt .nzd-i:last-child{color:var(--mu)}',
    '.nzd .nzd-pop{width:236px;border-radius:16px;padding:6px}.nzd .nzd-pop-h{padding:8px 10px 4px;font-size:12px;font-weight:600;color:var(--mu)}',
    'html.crm .nzd .nzd-pop button.nzd-pi{min-height:52px;border-radius:12px;padding:6px 10px;gap:10px;text-align:left;font-weight:400}html.crm .nzd .nzd-pop button.nzd-pi.on{background:var(--ab1)}',
    '.nzd .nzd-pl{display:flex;flex-direction:column;align-items:flex-start;gap:1px}.nzd .nzd-pl b{font-size:14px;font-weight:600;color:var(--tx)}.nzd .nzd-pl small{font-size:12px;color:var(--mu)}.nzd .nzd-pi .nzd-i{color:var(--lnk);stroke-width:2.6}',
    '.nzd .nzd-kg{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}',
    'html.crm .nzd button.nzd-k{display:flex;flex-direction:column;align-items:stretch;justify-content:flex-start;gap:6px;width:100%;min-width:0;min-height:0;margin:0;padding:14px 14px 12px;border:1px solid var(--bd);border-radius:22px;background:var(--cd);color:var(--tx);text-align:left;font:inherit;line-height:1.2;box-shadow:var(--shc);cursor:pointer}',
    '.nzd .nzd-kh{display:flex;justify-content:space-between;align-items:center;gap:6px}.nzd .nzd-kl{font-size:12px;font-weight:600;color:var(--mu)}',
    '.nzd .nzd-kc{width:30px;height:30px;flex:none;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--ab1);color:var(--k1)}.nzd .nzd-kc.gd{background:var(--ab2);color:var(--k2)}.nzd .nzd-kc.pl{background:var(--ab3);color:var(--k3)}',
    '.nzd .nzd-kv{font-size:26px;font-weight:800;line-height:1.1;overflow-wrap:anywhere}.nzd .nzd-ks{font-size:11px;color:var(--mu)}.nzd .nzd-ks.g{color:var(--lnk);font-weight:600}',
    '.nzd .nzd-sh{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}.nzd .nzd-sh.c{align-items:center}',
    'html.crm .nzd button.nzd-rb{width:44px;height:44px;min-height:44px;flex:none;margin:0;padding:0;border:1.5px solid var(--ring);border-radius:50%;background:var(--cd);color:var(--tx);display:flex;align-items:center;justify-content:center;box-shadow:none;cursor:pointer}',
    '.nzd .nzd-bars{display:flex;align-items:flex-end;height:170px;padding-top:6px;background:repeating-linear-gradient(to top,var(--grid) 0 1px,transparent 1px 34px)}',
    '.nzd .nzd-bar{display:block;flex:1 1 0;min-width:0;border-radius:999px;background:var(--bar)}.nzd .nzd-bar.z{background:var(--bar0)}.nzd .nzd-bar.cur{background:var(--cur);border:1.5px dashed var(--curb)}',
    '.nzd .nzd-bl{display:flex;margin-top:-6px;font-size:12px;font-weight:600;color:var(--mu);text-align:center}.nzd .nzd-bl span{flex:1 1 0;min-width:0}.nzd .nzd-bl span.on{color:var(--tx)}',
    '.nzd .nzd-lg{display:flex;flex-wrap:wrap;gap:6px 16px;font-size:12px;color:var(--mu)}.nzd .nzd-lg span{display:flex;align-items:center;gap:6px}.nzd .nzd-lg i{width:9px;height:9px;border-radius:50%;background:var(--d1)}.nzd .nzd-lg i.d2{background:var(--d2)}.nzd .nzd-lg i.d3{background:var(--d3)}',
    '.nzd .nzd-gh{display:flex;justify-content:space-between;align-items:baseline;gap:8px}',
    'html.crm .nzd button.nzd-tl{width:auto;min-height:32px;margin:0;padding:0;border:0;background:none;color:var(--lnk);font:inherit;font-size:13px;font-weight:600;text-decoration:underline;text-underline-offset:3px;box-shadow:none;cursor:pointer}',
    '.nzd .nzd-gr{display:flex;flex-direction:column;gap:8px}.nzd .nzd-gt{display:flex;justify-content:space-between;gap:8px;font-size:13px}.nzd .nzd-gt>span{color:var(--mu)}.nzd .nzd-gt small{font-size:13px;font-weight:500;color:var(--mu)}',
    '.nzd .nzd-tr{height:10px;border-radius:999px;background:var(--track);overflow:hidden}.nzd .nzd-tr i{display:block;height:100%;border-radius:999px;background:var(--gbar)}.nzd .nzd-tr i.pl{background:var(--cbar)}',
    '.nzd .nzd-pls{gap:6px;padding-bottom:8px}',
    '.nzd .nzd-row{display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--line)}.nzd .nzd-row:last-of-type{border-bottom:0}',
    'html.crm .nzd button.nzd-who{flex:1;min-width:0;display:flex;flex-direction:row;align-items:center;justify-content:flex-start;gap:12px;margin:0;padding:0;border:0;background:none;color:var(--tx);text-align:left;font:inherit;min-height:44px;box-shadow:none;cursor:pointer}',
    '.nzd .nzd-av{width:42px;height:42px;flex:none;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;background:var(--ab1);color:var(--at1)}.nzd .nzd-av.gd{background:var(--ab2);color:var(--at2)}.nzd .nzd-av.pl{background:var(--ab3);color:var(--at3)}',
    '.nzd .nzd-wt{display:flex;flex-direction:column;min-width:0}.nzd .nzd-wt b{font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.nzd .nzd-wt span{font-size:12px;color:var(--mu)}',
    'html.crm .nzd button.nzd-rn{flex:none;width:auto;min-height:44px;margin:0;padding:0 14px;border:1.5px solid var(--ring);border-radius:999px;background:var(--cd);color:var(--tx);font:inherit;font-size:13px;font-weight:600;white-space:nowrap;box-shadow:none;cursor:pointer}',
    'html.crm .nzd button.nzd-rn.solid{border-color:var(--solid);background:var(--solid);color:#fff}',
    'html.crm .nzd button.nzd-more{width:100%;min-height:44px;margin:0 0 8px;padding:0;border:0;background:none;color:var(--lnk);font:inherit;font-size:13px;font-weight:600;box-shadow:none;cursor:pointer}',
    '.nzd .nzd-qs{display:flex;flex-direction:column;gap:12px}.nzd .nzd-qs h2{margin-top:4px}',
    '.nzd .nzd-qg{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}',
    'html.crm .nzd button.nzd-qa{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;width:100%;min-height:104px;margin:0;padding:14px;border:1px solid var(--bd);border-radius:22px;background:var(--cd);color:var(--tx);font:inherit;font-size:14px;font-weight:600;text-align:center;box-shadow:var(--shc);cursor:pointer}',
    '.nzd .nzd-qi{width:40px;height:40px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;background:var(--q1)}.nzd .nzd-qi.q2{background:var(--q2)}.nzd .nzd-qi.q3{background:var(--q3)}.nzd .nzd-qi.q4{background:var(--q4)}',
    '.nzd .nzd-lk{display:flex;justify-content:center;gap:20px}',
    'html.crm .nzd .nzd-lk button{width:auto;min-height:40px;margin:0;padding:0 4px;border:0;background:none;color:var(--lnk);font:inherit;font-size:13px;font-weight:600;text-decoration:underline;text-underline-offset:3px;box-shadow:none;cursor:pointer}',
    'html.crm .nzd button:focus-visible{outline:2px solid var(--lnk);outline-offset:2px}',
    /* empty Dashboard (no customers yet): keep it narrow and centred on wide screens */
    '@media (min-width:560px){.nzd:not(.nzd-full){max-width:640px}}',
    /* tablet: two columns */
    '@media (min-width:560px){',
    '.nzd.nzd-full{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;align-items:start}',
    '.nzd.nzd-full>.nzd-hi{grid-column:1;grid-row:1 / span 3;align-self:stretch}',
    '.nzd.nzd-full>.nzd-ph{grid-column:2;grid-row:1}',
    '.nzd.nzd-full>.nzd-kg{grid-column:2;grid-row:2}',
    '.nzd.nzd-full>.nzd-gl{grid-column:2;grid-row:3}',
    '.nzd.nzd-full>.nzd-ch{grid-column:1;grid-row:4;align-self:stretch}',
    '.nzd.nzd-full>.nzd-pls{grid-column:2;grid-row:4;align-self:stretch}',
    '.nzd.nzd-full>.nzd-qs{grid-column:1 / -1;grid-row:5}',
    '.nzd .nzd-qg{grid-template-columns:repeat(4,minmax(0,1fr))}',
    'html.crm .nzd button.nzd-qa{flex-direction:row;justify-content:flex-start;min-height:72px;text-align:left}',
    '.nzd .nzd-lk{justify-content:flex-start}',
    '}',
    /* tablet in portrait (the side menu is showing, so there is less room): one wide column, with pairs below */
    '@media (min-width:860px) and (max-width:1239px){',
    '.nzd.nzd-full{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}',
    '.nzd.nzd-full>.nzd-hi{grid-column:1 / -1;grid-row:1;align-self:start}',
    '.nzd .nzd-tasks{display:grid;grid-template-columns:1fr 1fr;gap:14px}',
    '.nzd.nzd-full>.nzd-ph{grid-column:1 / -1;grid-row:2}',
    '.nzd.nzd-full>.nzd-kg{grid-column:1 / -1;grid-row:3;grid-template-columns:repeat(4,minmax(0,1fr))}',
    '.nzd.nzd-full>.nzd-ch{grid-column:1;grid-row:4}',
    '.nzd.nzd-full>.nzd-pls{grid-column:2;grid-row:4}',
    '.nzd.nzd-full>.nzd-gl{grid-column:1 / -1;grid-row:5;display:grid;grid-template-columns:1fr 1fr;gap:14px 28px;align-items:start}',
    '.nzd .nzd-gl .nzd-gh{grid-column:1 / -1}',
    '.nzd.nzd-full>.nzd-qs{grid-column:1 / -1;grid-row:6}',
    '.nzd .nzd-bars{height:210px}',
    '}',
    /* laptop: three columns */
    '@media (min-width:1240px){',
    '.nzd.nzd-full{grid-template-columns:330px minmax(0,1fr) minmax(0,1fr)}',
    '.nzd.nzd-full>.nzd-hi{grid-column:1;grid-row:1 / span 4}',
    '.nzd.nzd-full>.nzd-ph{grid-column:2 / 4;grid-row:1}',
    '.nzd.nzd-full>.nzd-kg{grid-column:2 / 4;grid-row:2;grid-template-columns:repeat(4,minmax(0,1fr))}',
    '.nzd.nzd-full>.nzd-ch{grid-column:2;grid-row:3}',
    '.nzd.nzd-full>.nzd-pls{grid-column:3;grid-row:3}',
    '.nzd.nzd-full>.nzd-gl{grid-column:2 / 4;grid-row:4;display:grid;grid-template-columns:1fr 1fr;gap:14px 28px;align-items:start}',
    '.nzd .nzd-gl .nzd-gh{grid-column:1 / -1}',
    '.nzd .nzd-bars{height:210px}',
    '.nzd .nzd-hi{padding:24px 20px 22px}',
    '}'
  ].join('\n');
  var night = '--e1:linear-gradient(120deg,#0a6b50 0%,#0b7558 55%,#0f8a66 100%);--e2:#0f8a66;--l1:linear-gradient(120deg,#7a3a6c 0%,#8f4580 55%,#8f4580 100%);--l2:#8f4580;--g1:linear-gradient(120deg,#a8800f 0%,#b38a12 55%,#c29a1c 100%);--g2:#c9a227;--g3:#15241d;'
    + '--bar:linear-gradient(180deg,#0a6b50,#0f8a66 55%,#2a6b53);--bar0:#22322a;--cur:repeating-linear-gradient(135deg,#164536 0 6px,#123a2d 6px 12px);--curb:#2f8f6c;--grid:#1d2d25;--line:#22322a;--ring:#2b3d33;--track:#22322a;'
    + '--gbar:linear-gradient(90deg,#c29a1c,#c9a227);--cbar:linear-gradient(90deg,#843d76,#8f4580);--solid:#0a6b50;--q1:linear-gradient(135deg,#0a6b50,#0f8a66);--q2:linear-gradient(135deg,#0b7558,#3f8f6f);--q3:linear-gradient(135deg,#843d76,#8f4580);--q4:linear-gradient(135deg,#c29a1c,#c9a227);'
    + '--d1:#0f8a66;--d2:#c9a227;--d3:#c26aae;--ab1:#123a2d;--at1:#8fe3c0;--ab2:#3a3010;--at2:#e9c766;--ab3:#3a1c33;--at3:#e0a8d2;--k1:#6fd3a9;--k2:#e9c766;--k3:#e0a8d2;--lnk:#6fd3a9';
  css += '\nhtml.crm[data-theme="dark"] .nzd{' + night + '}'
    + '\n@media (prefers-color-scheme:dark){html.crm:not([data-theme="light"]) .nzd{' + night + '}}';
  if (!document.getElementById('nzd-css')) {
    var s = document.createElement('style'); s.id = 'nzd-css'; s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
  }

  /* show it now if the Dashboard is already open */
  try { var app = document.getElementById('app'); if (tab === 'home' && app && app.innerHTML.trim()) render(); } catch (e) {}
})();
