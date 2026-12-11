/* Nutryzo: more than one bowl for a customer on one day (for family or friends).
   - The number of bowls is kept in the order's item text, for example "Salad: Egg bowl × 2",
     so no database change is needed. 1 bowl looks exactly like before.
   - Extra bowls are an extra purchase: they go on the customer's bill. The plan end date does not change.
   - Change bowls on the Plan meals page (the "Bowls − 1 +" control next to each customer's
     Meal ₹ box in the Prices section), or on the Orders page (the "1 bowl" button on an order).
   - Orders that are out for delivery, delivered or cancelled can't be changed.
   To undo: remove the line that loads bowls.js from index.html. */
(function () {
  'use strict';
  if (typeof applyPlan !== 'function' || typeof rowMenu !== 'function' || typeof orderKids !== 'function') return;

  var MAXB = 10, WHO = ['Family', 'Friends', 'Office', 'Other'];
  var FT = (typeof FREE_TAG === 'string') ? FREE_TAG : ' (free day)';
  if (typeof P === 'object' && P && !P.bowl) P.bowl = '<path d="M4 11h16a8 8 0 0 1-16 0z"/><path d="M12 3v4M8 5v2M16 5v2"/>';

  /* ---------- reading and writing the number of bowls ---------- */
  function hasSalad(o) { return /(^|\+ )Salad: /.test(String(o && o.items || '')); }
  function bq(o) {
    var m = String(o && o.items || '').match(/Salad: [^+]*? × (\d+)/);
    var n = m ? parseInt(m[1], 10) : 1;
    return n > 0 ? n : 1;
  }
  function bqItems(items, n) {
    return String(items || '').split(' + ').map(function (p) {
      if (p.indexOf('Salad: ') !== 0) return p;
      var free = p.indexOf(FT) >= 0;
      var name = p.replace(FT, '').replace(/ × \d+$/, '');
      return name + (n > 1 ? ' × ' + n : '') + (free ? FT : '');
    }).join(' + ');
  }
  function isFree(o) { return String(o && o.items || '').indexOf(FT) >= 0; }
  function canEdit(o) { return !!o && hasSalad(o) && (o.status === 'New' || o.status === 'Preparing'); }
  function r2(x) { return Math.round((Number(x) || 0) * 100) / 100; }
  function custOf(o) { return (typeof cby === 'function' && cby(o.cid)) || null; }

  /* price of one bowl for this order */
  function unitP(o) {
    var q = bq(o), free = isFree(o), mpr = Number(o.mpr);
    if (o.mpr != null && isFinite(mpr) && mpr > 0) {
      var paid = free ? q - 1 : q;
      if (paid > 0) return r2(mpr / paid);
    }
    var p = (S.plan || {})[o.date] || {}, c = custOf(o);
    if (p.ov && p.ov[o.cid] && p.mp && p.mp[o.cid] != null) return Number(p.mp[o.cid]) || 0;
    if (c && Number(c.pm) > 0 && (!c.pfrom || c.pfrom <= o.date) && (!c.pto || o.date <= c.pto)) return Number(c.pm);
    if (Number(p.std) > 0) return Number(p.std);
    var s = ((S.menu && S.menu.s) || []).find(function (x) { return x.id === p.salad; });
    if (s && Number(s.price) > 0) return Number(s.price);
    if (o.mpr == null && !free && q === 1) return Number(o.amt) || 0;
    return 0;
  }
  function drinkP(o) {
    if (o.dpr != null && isFinite(Number(o.dpr))) return Number(o.dpr);
    if (o.mpr != null && isFinite(Number(o.mpr))) return Math.max(0, (Number(o.amt) || 0) - Number(o.mpr));
    return 0;
  }
  /* what the order would cost with n bowls */
  function costWith(o, n) {
    var u = unitP(o), meal = r2(u * Math.max(0, isFree(o) ? n - 1 : n));
    return { unit: u, mpr: meal, amt: r2(meal + drinkP(o)) };
  }
  function setBowls(o, n) {
    n = Math.max(1, Math.min(MAXB, Math.round(n)));
    var before = Number(o.amt) || 0, dp = drinkP(o), k = costWith(o, n);
    o.items = bqItems(o.items, n);
    o.mpr = k.mpr; o.dpr = dp; o.amt = k.amt;
    var p = o.pl && (S.plan || {})[o.pl];
    if (p && p.rev != null) p.rev = r2(Number(p.rev) + (o.amt - before));
  }
  function mealName(o) {
    var m = String(o.items || '').match(/Salad: ([^+]+?)(?: × \d+)?(?: \(free day\))?(?: \+ |$)/);
    return m ? m[1].replace(FT, '').trim() : 'bowl';
  }
  function dayLabel(d) {
    var T = today();
    if (d === T) return 'Today';
    if (d === addDay(T, 1)) return 'Tomorrow';
    return new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  }
  function dayIn(d) { var l = dayLabel(d); return l === 'Today' || l === 'Tomorrow' ? l.toLowerCase() : l; }
  function bowlsWord(n) { return n + ' ' + (n === 1 ? 'bowl' : 'bowls'); }
  /* bowls the kitchen makes on day d (all orders with a salad that are not cancelled) */
  function dayBowls(d, swapId, swapN) {
    return S.o.reduce(function (a, o) {
      if (o.date !== d || o.status === 'Rejected' || !hasSalad(o)) return a;
      return a + (o.id === swapId ? swapN : bq(o));
    }, 0);
  }

  /* ---------- the "1 bowl" button on each order ---------- */
  function chip(o) {
    if (!hasSalad(o)) return '';
    var n = bq(o);
    if (!canEdit(o)) return n > 1 ? '<span class="bqc st on" title="' + n + ' bowls in this order">' + bowlsWord(n) + '</span>' : '';
    return '<button type="button" class="bqc' + (n > 1 ? ' on' : '') + '" aria-label="Bowls for ' + esc(cust(o.cid).name) + ': ' + n + '. Tap to change" onclick="openBowls(\'' + o.id + '\')">'
      + ic('bowl', 14) + bowlsWord(n) + ic('chd', 12) + '</button>';
  }
  var _rowMenu = rowMenu;
  rowMenu = function (o) {
    var h = _rowMenu.apply(this, arguments);
    try { return chip(o) + h; } catch (e) { return h; }
  };

  /* ---------- the bowls pop-up ---------- */
  var BQ = { id: '', n: 1, who: '', pick: '' };
  function sheet() {
    var m = $('#md'), o = S.o.find(function (x) { return x.id === BQ.id; });
    if (!m) return;
    var pickList = BQ.pick ? S.o.filter(function (x) { return x.date === BQ.pick && canEdit(x); })
      .sort(function (a, b) { return String(cust(a.cid).name).localeCompare(String(cust(b.cid).name)); }) : [];
    if (!o) { closeMd(); return; }
    var c = custOf(o) || { name: 'Customer' }, nm = esc(c.name), q = bq(o), n = BQ.n, k = costWith(o, n), name = esc(mealName(o));
    var extra = n - 1, free = isFree(o);
    var end = (c.plen && typeof planEnd === 'function' && planEnd(c)) ? cpD(planEnd(c)) : '';
    var sel = BQ.pick ? '<label for="bqpk">Customer</label><select id="bqpk" onchange="bqPick(this.value)">'
      + pickList.map(function (x) { return '<option value="' + x.id + '"' + (x.id === o.id ? ' selected' : '') + '>' + esc(cust(x.cid).name) + ' · ' + bowlsWord(bq(x)) + '</option>'; }).join('') + '</select>' : '';
    var lines = [];
    var xb = '<b>' + extra + ' extra ' + (extra === 1 ? 'bowl' : 'bowls') + ' ' + inr(r2(k.unit * extra)) + '</b>';
    if (extra > 0) lines.push(c.plen ? '1 from the plan · ' + xb + ' goes on ' + nm + '’s bill' : xb + ' is added to ' + nm + '’s bill');
    else lines.push('Just 1 bowl, as usual');
    if (free) lines.push('1 bowl is a free day, so it costs ₹0');
    if (end) lines.push('The plan still ends ' + esc(end));
    m.innerHTML = '<div class="mdc bqm"><h2 id="mdt">Bowls for ' + nm + '</h2><div class="mu">' + esc(dayLabel(o.date)) + (o.no ? ' · ' + esc(o.no) : '') + ' · ' + esc(o.status) + '</div>'
      + sel
      + '<div class="bqst"><span class="bqi">' + ic('bowl', 20) + '</span><span class="bqt"><b>' + name + '</b><span class="mu">' + inr(k.unit) + ' a bowl</span></span>'
      + '<span class="bqn" role="group" aria-label="Number of bowls"><button type="button" class="bqb" aria-label="One less bowl" ' + (n <= 1 ? 'disabled' : '') + ' onclick="bqStep(-1)">−</button>'
      + '<b aria-live="polite">' + n + '</b><button type="button" class="bqb" aria-label="One more bowl" ' + (n >= MAXB ? 'disabled' : '') + ' onclick="bqStep(1)">+</button></span></div>'
      + (n > 1 ? '<div class="bqw"><span class="mu">Who’s it for? (optional)</span><div class="chs">'
        + WHO.map(function (w) { return '<button type="button" class="ch2 ' + (BQ.who === w ? 'on' : '') + '" aria-pressed="' + (BQ.who === w) + '" onclick="bqWho(\'' + w + '\')">' + (BQ.who === w ? ic('check', 14) : '') + w + '</button>'; }).join('')
        + '</div></div>' : '')
      + '<div class="bqsum"><div class="bqtot"><span>' + n + ' × ' + name + '</span><b>' + inr(k.mpr) + '</b></div>' + lines.map(function (l) { return '<span>' + l + '</span>'; }).join('') + '</div>'
      + '<ul class="bqch"><li>Kitchen makes <b>' + bowlsWord(dayBowls(o.date, o.id, n)) + '</b> for ' + esc(dayIn(o.date)) + '</li>'
      + '<li>The rider sees <b>' + name + ' × ' + n + '</b> at ' + nm + '’s stop</li><li>Saved in ' + nm + '’s history</li></ul>'
      + '<p class="err" id="bqe"></p><div class="row"><button type="button" class="s" onclick="closeMd()">Cancel</button>'
      + '<button type="button" id="bqgo" ' + (n === q ? 'disabled' : '') + ' onclick="bqSave()">' + ic('check', 18) + 'Save ' + bowlsWord(n) + '</button></div></div>';
    m.hidden = false;
  }
  window.openBowls = function (id) {
    var o = S.o.find(function (x) { return x.id === id; });
    if (!o) return;
    if (!canEdit(o)) { toast('This order can’t be changed now. Only new or preparing orders can.'); return; }
    try { tgp(''); } catch (e) {}
    BQ = { id: id, n: bq(o), who: '', pick: '' };
    sheet();
  };
  window.openBowlsPick = function (d) {
    var L = S.o.filter(function (x) { return x.date === d && canEdit(x); });
    if (!L.length) { toast('No orders to change for ' + dayIn(d) + '. Apply the plan first.'); return; }
    L.sort(function (a, b) { return String(cust(a.cid).name).localeCompare(String(cust(b.cid).name)); });
    BQ = { id: L[0].id, n: bq(L[0]), who: '', pick: d };
    sheet();
  };
  window.bqPick = function (id) { var o = S.o.find(function (x) { return x.id === id; }); if (!o) return; BQ.id = id; BQ.n = bq(o); BQ.who = ''; sheet(); };
  window.bqStep = function (d) { BQ.n = Math.max(1, Math.min(MAXB, BQ.n + d)); if (BQ.n === 1) BQ.who = ''; sheet(); };
  window.bqWho = function (w) { BQ.who = BQ.who === w ? '' : w; sheet(); };
  window.bqSave = function () {
    var o = S.o.find(function (x) { return x.id === BQ.id; });
    if (!o) { closeMd(); return; }
    if (!canEdit(o)) { var e = $('#bqe'); if (e) e.textContent = 'This order is already on its way, so it can’t be changed.'; return; }
    var n = BQ.n, who = BQ.who, id = o.id, c = custOf(o), nm = c ? c.name : 'Customer', d = o.date;
    if (n === bq(o)) { closeMd(); return; }
    closeMd();
    act(nm + ': ' + bowlsWord(n) + ' for ' + dayIn(d), function () {
      var x = S.o.find(function (y) { return y.id === id; }); if (!x) return;
      setBowls(x, n);
      if (x.pl) setPq(x.cid, n, S.plan[x.pl]);
      if (pn.date === d && x.pl === d) setPq(x.cid, n, pn);
      var cc = custOf(x);
      if (cc) {
        if (!Array.isArray(cc.log)) cc.log = [];
        lg(cc, cpD(d) + ' · ' + bowlsWord(n) + (n > 1 ? ' (' + (n - 1) + ' extra)' : ' (back to 1)') + (who ? ' · for ' + who.toLowerCase() : '') + ' · ' + inr(x.amt));
      }
    });
  };

  /* ---------- Plan meals page: number of bowls next to each customer's meal price ----------
     Kept in pn.q while planning ({customer id: bowls}, only numbers above 1) and in S.plan[date].q when saved. */
  function planQ() { if (!pn.q || typeof pn.q !== 'object') pn.q = {}; return pn.q; }
  function pq(cid) { var n = Math.round(Number(planQ()[cid]) || 1); return Math.max(1, Math.min(MAXB, n)); }
  function setPq(cid, n, p) { if (!p) return; if (!p.q || typeof p.q !== 'object') p.q = {}; if (n > 1) p.q[cid] = n; else delete p.q[cid]; }
  window.pqStep = function (cid, step) { setPq(cid, Math.max(1, Math.min(MAXB, pq(cid) + step)), pn); render(); };
  function pqHtml(cid) {
    var c = cby(cid), n = pq(cid), nm = esc(c ? c.name : 'customer');
    return '<span class="pqs' + (n > 1 ? ' on' : '') + '" role="group" aria-label="Bowls for ' + nm + '"><span class="mu">Bowls</span>'
      + '<button type="button" class="pqb" aria-label="One less bowl for ' + nm + '" ' + (n <= 1 ? 'disabled' : '') + ' onclick="pqStep(\'' + cid + '\',-1)">−</button>'
      + '<b aria-live="polite">' + n + '</b>'
      + '<button type="button" class="pqb" aria-label="One more bowl for ' + nm + '" ' + (n >= MAXB ? 'disabled' : '') + ' onclick="pqStep(\'' + cid + '\',1)">+</button></span>';
  }
  /* when a plan opens, take the bowls from the plan and from its orders (orders changed on the Orders page win) */
  if (typeof loadPn === 'function') {
    var _loadPn = loadPn;
    loadPn = function (d) {
      var r = _loadPn.apply(this, arguments), p = S.plan[d];
      pn.q = Object.assign({}, (p && p.q) || {});
      S.o.forEach(function (o) { if (o.date === d && o.pl === d && o.status !== 'Rejected' && hasSalad(o)) setPq(o.cid, bq(o), pn); });
      return r;
    };
  }
  /* show every customer in Prices each time a plan opens, so the Bowls control is always there
     (the "Show special prices only" button still works) */
  ['openPlan', 'pickD'].forEach(function (fn) {
    if (typeof window[fn] !== 'function') return;
    var orig = window[fn];
    window[fn] = function () { var r = orig.apply(this, arguments); if (!pn.px) { pn.px = true; render(); } return r; };
  });
  /* the total counts the extra bowls */
  if (typeof calc === 'function') {
    var _calc = calc;
    calc = function () {
      var r = _calc.apply(this, arguments);
      try {
        if (r && r.sl) r.mr = r2(r.mr + r.el.reduce(function (a, c) { var n = pq(c.id); return a + (n > 1 ? pr(c, 'm').p * (n - 1) : 0); }, 0));
      } catch (e) {}
      return r;
    };
  }
  /* put the bowls control next to each "Meal ₹" box in the Prices section */
  if (typeof planV === 'function') {
    var _planV = planV;
    planV = function () {
      var h = _planV.apply(this, arguments);
      try {
        if (pn.v === 'list' || pn.v === 'week') return h;
        h = h.replace(/(<label><span class="mu">Meal ₹<\/span><input class="pin"[^>]*?onchange="setP\('m','([^']+)',this\.value\)">\s*<\/label>)/g, function (m, all, cid) { return all + pqHtml(cid); });
      } catch (e) {}
      return h;
    };
  }
  /* orders already on the way or delivered (or a past day) whose bowls differ from the plan */
  function pqLate() {
    var d = pn.date, p = S.plan[d];
    if (!p || (p.st || 'Applied') !== 'Applied') return [];
    return S.o.filter(function (o) {
      return o.date === d && o.pl === d && o.status !== 'Rejected' && hasSalad(o)
        && !(o.status === 'New' && !o.sid) && bq(o) !== pq(o.cid);
    });
  }
  window.pqLateAsk = function () {
    var L = pqLate(), m = $('#md');
    if (!L.length || !m) return render();
    var diff = 0, rows = L.map(function (o) {
      var c = custOf(o), n = pq(o.cid), k = costWith(o, n), x = r2(k.amt - (Number(o.amt) || 0)); diff += x;
      return '<li><b>' + esc(c ? c.name : 'Customer') + '</b> · ' + bq(o) + ' → ' + n + (n === 1 ? ' bowl' : ' bowls') + ' · ' + (x >= 0 ? '+' : '−') + inr(Math.abs(x)) + ' <span class="mu">(' + esc(o.status) + ')</span></li>';
    }).join('');
    m.innerHTML = '<div class="mdc" style="max-width:460px"><h2 id="mdt">Change ' + (L.length === 1 ? 'this order' : 'these ' + L.length + ' orders') + '?</h2>'
      + '<div class="mu">' + (L.length === 1 ? 'It is' : 'They are') + ' already on the way or delivered. The bill changes to match the new number of bowls.</div>'
      + '<ul class="pql">' + rows + '</ul>'
      + '<div><b>Total change: ' + (diff >= 0 ? '+' : '−') + inr(Math.abs(diff)) + '</b></div>'
      + '<div class="row"><button class="s" onclick="closeMd()">Cancel</button><button onclick="closeMd();pqLateDo()">' + ic('check', 18) + 'Change ' + (L.length === 1 ? 'order' : 'orders') + '</button></div></div>';
    m.hidden = false;
  };
  window.pqLateDo = function () {
    var L = pqLate(), d = pn.date, p = S.plan[d];
    L.forEach(function (o) { setBowls(o, pq(o.cid)); });
    if (p) { p.q = {}; Object.keys(planQ()).forEach(function (k) { if (pq(k) > 1) p.q[k] = pq(k); }); }
    pn.msg = 'Changed ' + L.length + (L.length === 1 ? ' order' : ' orders') + ' for ' + fd(d) + '. The bills now match the bowls.';
    save(); render(); window.scrollTo(0, 0);
  };
  /* the bottom bar counts meals (bowls), not customers */
  if (typeof plBar === 'function') {
    var _plBar = plBar;
    plBar = function (ready, mr, dr, el, sl) {
      var h = _plBar.apply(this, arguments);
      try {
        var st = typeof plSt === 'function' ? plSt() : null;
        if (st && !st.upd.length && !st.rem.length) {
          var L = pqLate();
          if (L.length) return '<div class="pbar"><div><b class="tt">Bowls changed</b><div class="mu"><span class="wt">' + L.length + (L.length === 1 ? ' order is' : ' orders are') + ' already on the way or delivered</span></div></div>'
            + '<div class="row" style="margin:0"><button class="s" onclick="plDiscard()">Discard</button><button onclick="pqLateAsk()">' + ic('check', 18) + 'Update ' + (L.length === 1 ? 'order' : 'orders') + '</button></div></div>';
        }
      } catch (e) {}
      try {
        if (sl && el && el.length) {
          var t = el.reduce(function (a, c) { return a + pq(c.id); }, 0), was = el.length + (el.length === 1 ? ' meal' : ' meals');
          if (t !== el.length) h = h.replace(was, t + ' meals');
        }
      } catch (e) {}
      return h;
    };
  }
  /* saving or applying the plan keeps the bowls; the new orders get them */
  var _applyPlan = applyPlan;
  applyPlan = function (draft) {
    var d = pn.date, before = S.plan[d], Q = {};
    Object.keys(planQ()).forEach(function (k) { if (pq(k) > 1) Q[k] = pq(k); });
    var r = _applyPlan.apply(this, arguments), p = S.plan[d];
    if (p && p !== before) {
      p.q = Q;
      if (!draft) {
        var rev = p.rev, n = 0;
        S.o.forEach(function (o) {
          if (o.date === d && o.pl === d && canEdit(o) && bq(o) !== (Q[o.cid] || 1)) { setBowls(o, Q[o.cid] || 1); n++; }
        });
        p.rev = rev; /* the plan total already counts the extra bowls */
        if (n) { save(); render(); }
      } else save();
    }
    return r;
  };
  /* the plan page compares orders with the plan: count the bowls too, so 2 bowls isn't shown as "needs update" */
  if (typeof plWant === 'function') {
    var _plWant = plWant;
    plWant = function () {
      var W = _plWant.apply(this, arguments);
      return W.map(function (w) {
        var q = pq(w.cid);
        if (q <= 1 || w.items.indexOf('Salad: ') < 0) return w;
        var mpr = r2(w.mpr * q);
        return Object.assign({}, w, { items: bqItems(w.items, q), mpr: mpr, amt: r2(mpr + (Number(w.dpr) || 0)) });
      });
    };
  }
  /* the order_items table gets the right quantity */
  var _orderKids = orderKids;
  orderKids = function (o) {
    var K = _orderKids.apply(this, arguments), q = bq(o);
    if (q > 1 && Array.isArray(K)) K.forEach(function (r) {
      if (r.item_type === 'meal') { r.item_name = String(r.item_name).replace(/ × \d+/, ''); r.quantity = q; r.unit_price = r2((Number(r.total_price) || 0) / q); }
    });
    return K;
  };

  /* ---------- kitchen prep on the Plan meals page counts bowls ----------
     (same as the app's kitchen card, but each customer counts their number of bowls) */
  if (typeof kitchenC === 'function') {
    var _kitchenC = kitchenC;
    kitchenC = function (d, el, sl, dk, dcs) {
      try {
        var os = S.o.filter(function (o) { return o.date === d && o.status !== 'Rejected' && hasSalad(o); });
        var onPlan = typeof tab !== 'undefined' && tab === 'plan' && d === pn.date;
        var qOf = function (c) { if (onPlan) return pq(c.id); var o = os.find(function (x) { return x.cid === c.id; }); return o ? bq(o) : 1; };
        var hx = S.c.filter(function (c) { return c.st !== 'Archived' && onHol(c.id, d); }).length, g = {};
        if (sl) el.forEach(function (c) { var k = c.slot || 'Any time'; (g[k] = g[k] || { m: 0, d: 0 }).m += qOf(c); });
        dcs.forEach(function (c) { var k = c.slot || 'Any time'; (g[k] = g[k] || { m: 0, d: 0 }).d++; });
        var ks = Object.keys(g).sort(function (a, b) { return (SLOTS.indexOf(a) < 0 ? 99 : SLOTS.indexOf(a)) - (SLOTS.indexOf(b) < 0 ? 99 : SLOTS.indexOf(b)); });
        var tot = sl ? el.reduce(function (a, c) { return a + qOf(c); }, 0) : 0, ext = sl ? tot - el.length : 0;
        var many = sl ? el.filter(function (c) { return qOf(c) > 1; }) : [];
        kitTxt = bizN() + ' kitchen prep, ' + fd(d) + '\n' + (sl ? '\nSalad: ' + sl.name + ' × ' + tot + (ext ? ' (' + el.length + ' customers, ' + ext + ' extra)' : '') : '') + (dk ? '\nDrink: ' + dk.name + ' × ' + dcs.length : '')
          + (ks.length > 1 || (ks[0] && ks[0] !== 'Any time') ? '\n\nBy delivery time:\n' + ks.map(function (k) { return '- ' + k + ': ' + [sl ? g[k].m + ' meals' : '', dk && g[k].d ? g[k].d + ' drinks' : ''].filter(Boolean).join(', '); }).join('\n') : '')
          + (many.length ? '\n\nMore than 1 bowl: ' + many.map(function (c) { return c.name + ' × ' + qOf(c); }).join(', ') : '')
          + (hx ? '\n\n' + hx + ' on holiday (not included)' : '');
        var box = sl && many.length ? '<div class="bqk"><div><b>More than 1 bowl:</b> ' + many.map(function (c) { return esc(c.name) + ' × ' + qOf(c); }).join(', ') + '</div></div>' : '';
        return '<div class="stp"><i>4</i><b>Kitchen prep</b><span>what to prepare for ' + fd(d) + '</span></div>'
          + '<div class="card kit"><div class="kg"><div><span class="mu">Salad meals</span><b>' + tot + '</b><span class="mu">' + (sl ? esc(sl.name) + (ext ? ' · ' + ext + ' extra' : '') : 'None') + '</span></div>'
          + '<div><span class="mu">Drinks</span><b>' + dcs.length + '</b><span class="mu">' + (dk ? esc(dk.name) : 'None') + '</span></div>'
          + '<div><span class="mu">On holiday</span><b>' + hx + '</b><span class="mu">Not included</span></div></div>'
          + (ks.length ? '<div class="tw"><table class="kt"><thead><tr><th>Delivery time</th><th>Meals</th><th>Drinks</th></tr></thead><tbody>' + ks.map(function (k) { return '<tr><td>' + esc(k) + '</td><td>' + (sl ? g[k].m : '-') + '</td><td>' + (dk ? g[k].d : '-') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '')
          + box
          + '<div class="row"><button class="s" onclick="kitCopy()">' + ic('copy', 16) + 'Copy list</button><a class="btn s" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(kitTxt) + '">' + ic('share', 16) + 'Share on WhatsApp</a></div></div>';
      } catch (e) { return _kitchenC.apply(this, arguments); }
    };
  }

  /* ---------- drop-down menus stay inside the screen (phones) ---------- */
  if (typeof tgp === 'function') {
    var _tgp = tgp;
    tgp = function (id) {
      var r = _tgp.apply(this, arguments);
      try {
        var p = id && document.getElementById(id);
        if (p && !p.hidden) {
          p.style.left = ''; p.style.right = ''; p.style.top = ''; p.style.bottom = '';
          var W = document.documentElement.clientWidth, b = p.getBoundingClientRect();
          if (b.left < 8) { p.style.left = '0px'; p.style.right = 'auto'; b = p.getBoundingClientRect(); }
          if (b.right > W - 8) { p.style.left = 'auto'; p.style.right = '0px'; b = p.getBoundingClientRect(); }
          var nav = document.querySelector('nav'), lim = window.innerHeight;
          if (nav) { var nb = nav.getBoundingClientRect(); if (getComputedStyle(nav).position === 'fixed' && nb.top > lim / 2) lim = nb.top; }
          var pb = p.getBoundingClientRect(), ow = p.offsetParent ? p.offsetParent.getBoundingClientRect() : null;
          if (pb.bottom > lim - 8 && ow && ow.top - pb.height - 6 > 8) { p.style.top = 'auto'; p.style.bottom = 'calc(100% + 6px)'; }
          if (b.left < 8) { var par = p.offsetParent ? p.offsetParent.getBoundingClientRect().left : 0; p.style.left = (8 - par) + 'px'; p.style.right = 'auto'; }
        }
      } catch (e) {}
      return r;
    };
  }

  /* ---------- styles ---------- */
  var css = [
    'button.bqc,html.crm button.bqc{display:inline-flex;align-items:center;gap:5px;width:auto;min-height:36px;margin:0;padding:0 10px 0 9px;border:1.5px solid var(--bd);border-radius:999px;background:var(--cd);color:var(--tx);font:inherit;font-size:13px;font-weight:700;line-height:1;box-shadow:none;cursor:pointer;white-space:nowrap}',
    'button.bqc.on,html.crm button.bqc.on,span.bqc.on{background:#f6ebcc;border-color:#c9a227;color:#6b4a00}',
    'span.bqc{display:inline-flex;align-items:center;min-height:28px;padding:0 10px;border-radius:999px;font-size:12px;font-weight:700;border:1.5px solid #c9a227;white-space:nowrap}',
    '.bqm .bqst{display:flex;align-items:center;gap:12px;margin:14px 0 4px;padding:12px;border:1.5px solid var(--bd);border-radius:18px}',
    '.bqm .bqi{width:42px;height:42px;flex:none;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#f6ebcc;color:#6b4a00}',
    '.bqm .bqt{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}.bqm .bqt b{font-size:15px}',
    '.bqm .bqn{display:flex;align-items:center;gap:10px}.bqm .bqn>b{min-width:26px;text-align:center;font-size:24px;font-weight:800}',
    '.bqm button.bqb,html.crm .bqm button.bqb{width:44px;height:44px;min-height:44px;flex:none;margin:0;padding:0;border:1.5px solid var(--bd);border-radius:50%;background:var(--cd);color:var(--tx);font:inherit;font-size:22px;font-weight:700;line-height:1;display:flex;align-items:center;justify-content:center;box-shadow:none;cursor:pointer}',
    '.bqm button.bqb:disabled{opacity:.35;cursor:default}',
    '.bqm .bqw{display:flex;flex-direction:column;gap:8px;margin-top:12px}.bqm .bqw .chs{flex-wrap:wrap;margin:0}',
    '.bqm .bqsum{display:flex;flex-direction:column;gap:3px;margin-top:14px;padding:14px;border-radius:16px;background:#f6ebcc;color:#6b4a00;font-size:12px}',
    '.bqm .bqtot{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:13px;font-weight:700}.bqm .bqtot b{font-size:24px;letter-spacing:-.02em}',
    '.bqm .bqch{margin:12px 0 0;padding:0 0 0 18px;font-size:13px;color:var(--mu);display:flex;flex-direction:column;gap:4px}',
    '.bqm select{width:100%;margin-bottom:4px}',
    '.bqk{display:flex;flex-direction:column;gap:8px;margin-top:12px;padding-top:12px;border-top:1px solid var(--bd)}.bqk button{align-self:flex-start}',
    'ul.pql{margin:10px 0;padding-left:18px;line-height:1.7}',
    '.pr2 .pqs{display:inline-flex;align-items:center;gap:6px;font-size:11px}.pr2 .pqs>b{min-width:20px;text-align:center;font-size:16px;font-weight:800}',
    'button.pqb,html.crm button.pqb{width:36px;height:36px;min-height:36px;flex:none;margin:0;padding:0;border:1.5px solid var(--bd);border-radius:50%;background:var(--cd);color:var(--tx);font:inherit;font-size:19px;font-weight:700;line-height:1;display:inline-flex;align-items:center;justify-content:center;box-shadow:none;cursor:pointer}',
    'button.pqb:disabled{opacity:.35;cursor:default}',
    '.pr2 .pqs.on>b{color:#6b4a00}html.crm[data-theme="dark"] .pr2 .pqs.on>b{color:#e9c766}',
    'html.crm[data-theme="dark"] button.bqc.on,html.crm[data-theme="dark"] span.bqc.on,html.crm[data-theme="dark"] .bqm .bqsum,html.crm[data-theme="dark"] .bqm .bqi{background:#3a3010;color:#e9c766;border-color:#a8800f}',
    '@media (prefers-color-scheme:dark){html.crm:not([data-theme="light"]) button.bqc.on,html.crm:not([data-theme="light"]) span.bqc.on,html.crm:not([data-theme="light"]) .bqm .bqsum,html.crm:not([data-theme="light"]) .bqm .bqi{background:#3a3010;color:#e9c766;border-color:#a8800f}}'
  ].join('\n');
  if (!document.getElementById('bq-css')) {
    var s = document.createElement('style'); s.id = 'bq-css'; s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
  }

  /* for testing in the browser console */
  window.nzBowls = { bq: bq, bqItems: bqItems, setBowls: setBowls, costWith: costWith };
  try { var app = document.getElementById('app'); if (app && app.innerHTML.trim()) render(); } catch (e) {}
})();
