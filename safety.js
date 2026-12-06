/* safety.js — two safety nets:
   1. asks "are you sure?" before saving a payment that looks like a typing mistake;
   2. the Kitchen prep card on Plan meals counts the real orders, so a cancelled or deleted order drops out;
   3. "going back" on orders: move a status back one step, restore a cancelled order, remove a rider.
   Needs index.html to load it after bowls.js. Safe to remove: the CRM then works as before. */
(function () {
  'use strict';
  if (typeof savePay !== 'function') return;

  var BIG = 30000;          /* a prepaid payment above this asks first (about 6 months of meals) */
  var okKey = '';           /* the payment the user has already confirmed */

  function words(c, a, d) {
    var t = today();
    if (d > t) return 'This payment is dated ' + fd(d) + ', which is in the future.';
    if (d < addDay(t, -365)) return 'This payment is dated ' + fd(d) + ', more than a year ago.';
    if (c.pay !== 'Prepaid') {
      var old = (typeof pe !== 'undefined' && pe) ? S.t.find(function (x) { return x.id === pe; }) : null;
      var due = cst(c).due + (old ? (Number(old.amt) || 0) : 0);
      if (a > due + 0.5) return due > 0 ? 'This is more than the ' + inr(due) + ' this customer owes.' : 'This customer owes nothing right now.';
    } else if (a > BIG) {
      return inr(a) + ' is a very large payment.';
    }
    return '';
  }

  var _savePay = savePay;
  savePay = function () {
    try {
      var c = cby(cv.id), box = document.getElementById('pa'), E = document.getElementById('err');
      var a = box ? Number(box.value) : 0;
      if (c && box && E && a > 0) {
        a = Math.round(a * 100) / 100; box.value = a;                 /* no more than 2 decimals */
        var d = (document.getElementById('pdt') || {}).value || today();
        var key = a + '|' + d + '|' + ((typeof pe !== 'undefined' && pe) || '');
        var w = words(c, a, d);
        if (w && okKey !== key) {
          okKey = key;
          E.textContent = w + ' Check it, then tap Save anyway.';
          var b = document.querySelector('#md .row button:not(.s)');
          if (b) b.textContent = 'Save anyway';
          return;
        }
      }
    } catch (e) { /* if the check fails for any reason, save as before */ }
    okKey = '';
    return _savePay.apply(this, arguments);
  };

  /* ---------- kitchen prep follows the real orders ----------
     Once a plan is applied, the kitchen makes meals for orders that exist: a cancelled (Rejected) or deleted order is not counted. */
  if (typeof kitchenC === 'function') {
    var _kitchenC = kitchenC;
    kitchenC = function (d, el, sl, dk, dcs) {
      try {
        var p = S.plan && S.plan[d];
        if (p && (p.st || 'Applied') === 'Applied') {
          var os = S.o.filter(function (o) { return o.date === d && o.status !== 'Rejected'; });
          var has = function (c, word) { return os.some(function (o) { return o.cid === c.id && String(o.items || '').indexOf(word) >= 0; }); };
          var el2 = sl ? el.filter(function (c) { return has(c, 'Salad: '); }) : el;
          var dcs2 = dk ? dcs.filter(function (c) { return has(c, 'Drink: '); }) : dcs;
          var gone = (el.length - el2.length) + (dcs.length - dcs2.length);
          var h = _kitchenC.call(this, d, el2, sl, dk, dcs2);
          if (sl && !el2.length && (!dk || !dcs2.length)) {        /* nothing at all to make: say so in the shared list */
            var old = kitTxt;
            kitTxt = bizN() + ' kitchen prep, ' + fd(d) + '\n\nNo orders, nothing to prepare.';
            h = h.split(encodeURIComponent(old)).join(encodeURIComponent(kitTxt));
          }
          if (gone > 0) {
            var n = el.length - el2.length;
            h += '<div class="mu" style="margin:6px 4px 0">' + (n > 0 ? n + (n === 1 ? ' customer has' : ' customers have') + ' no order (cancelled or deleted), so ' + (n === 1 ? 'is' : 'are') + ' not counted here.' : 'Some drinks were removed from orders, so they are not counted here.') + '</div>';
          }
          return h;
        }
      } catch (e) { /* if the check fails for any reason, show the plan's own count */ }
      return _kitchenC.apply(this, arguments);
    };
  }

  /* ---------- going back on orders ----------
     Forward: New > Preparing (rider given) > Out for delivery > Delivered.  This adds the way back.
     Orders the rider brought back to the kitchen (Returned) are left alone: the rider's app owns that. */
  var haveCust = function (o) { return S.c.some(function (c) { return c.id === o.cid; }); };
  function backTarget(o) {
    if (!o || o.ret) return '';
    if (o.status === 'Rejected') return haveCust(o) ? (o.sid ? 'Preparing' : 'New') : '';
    if (o.status === 'Delivered') return o.sid ? 'Out for delivery' : 'New';
    if (o.status === 'Out for delivery' || o.status === 'Delayed') return o.sid ? 'Preparing' : 'New';
    if (o.status === 'Preparing') return 'New';
    return '';
  }
  function backLabel(o) {
    var t = backTarget(o);
    if (!t) return '';
    if (o.status === 'Rejected') return 'Restore order · bills ' + inr(o.amt) + ' again';
    if (o.status === 'Delivered') return 'Mark as not delivered';
    return 'Move back to ' + t;
  }
  function stamp(o) { o.sat = timeNow(); o.satAt = new Date().toISOString(); }
  window.nzBack = function (id) {
    var o = S.o.find(function (x) { return x.id === id; }), t = backTarget(o);
    if (!o || !t) return;
    var msg = o.status === 'Rejected' ? 'Order restored' : o.status === 'Delivered' ? 'Marked not delivered' : 'Moved back to ' + t;
    act(msg, function () {
      var x = S.o.find(function (y) { return y.id === id; });
      if (x.status === 'Delayed' || x.status === 'Rejected') x.dlr = '';
      x.status = t; stamp(x);
    });
  };
  window.nzUnassign = function (id) {
    var o = S.o.find(function (x) { return x.id === id; });
    if (!o || !o.sid || o.status === 'Out for delivery' || !open(o)) return;
    act('Rider removed', function () {
      var x = S.o.find(function (y) { return y.id === id; });
      x.sid = '';
      if (x.status === 'Preparing') { x.status = 'New'; stamp(x); }
    });
  };
  /* tapping the ticked rider again takes the rider off (not while the order is out for delivery) */
  if (typeof assignTo === 'function') {
    var _assignTo = assignTo;
    assignTo = function (oid, did) {
      var o = S.o.find(function (x) { return x.id === oid; });
      if (o && o.sid === did && o.status !== 'Out for delivery' && open(o)) return nzUnassign(oid);
      return _assignTo.apply(this, arguments);
    };
  }
  function riderItem(o) {
    return (o.sid && open(o) && o.status !== 'Out for delivery') ? '<button class="pi" onclick="nzUnassign(\'' + o.id + '\')">Remove rider</button>' : '';
  }
  function backItem(o) {
    var l = backLabel(o);
    return l ? '<button class="pi" onclick="nzBack(\'' + o.id + '\')">' + esc(l) + '</button>' : '';
  }
  if (typeof rowMenu === 'function') {
    var _rowMenu = rowMenu;
    rowMenu = function (o) {
      var h = _rowMenu.apply(this, arguments);
      try {
        var ri = riderItem(o), bi = backItem(o);
        if (ri) h = h.replace('<div class="pd">Order</div>', ri + '<div class="pd">Order</div>');
        if (bi) h = h.replace('<button class="pi" style="color:var(--wn)" onclick="delO(', bi + '<button class="pi" style="color:var(--wn)" onclick="delO(');
      } catch (e) {}
      return h;
    };
  }
  ['dvMenu', 'stopMenu'].forEach(function (fn) {
    if (typeof window[fn] !== 'function') return;
    var orig = window[fn];
    window[fn] = function (o) {
      var h = orig.apply(this, arguments);
      try {
        var items = riderItem(o) + backItem(o);
        if (items) h = h.replace(/<\/div><\/div>\s*$/, '<div class="pd">Go back</div>' + items + '</div></div>');
      } catch (e) {}
      return h;
    };
  });
  /* ---------- same phone number twice ----------
     Adding or editing a customer with a number another customer already has asks first (tap Save again to go ahead). */
  var dupOk = '';
  function digits(x) { return String(x || '').replace(/\D/g, '').slice(-10); }
  function dupGuard(name, btnCall) {
    if (typeof window[name] !== 'function') return;
    var orig = window[name];
    window[name] = function () {
      try {
        var f = document.getElementById('fp'), E = document.getElementById('err');
        var n = f ? digits(f.value) : '';
        if (n.length === 10 && E) {
          var self = (name === 'updC' && typeof cv !== 'undefined') ? cv.id : '';
          var hit = S.c.filter(function (c) { return c.id !== self && digits(c.phone) === n; })[0];
          if (hit && dupOk !== n + '|' + self) {
            dupOk = n + '|' + self;
            E.textContent = 'This number is already used by ' + hit.name + ' (' + hit.num + ')' + (hit.st === 'Archived' ? ', archived' : '') + '. Check it, then tap Save anyway.';
            var b = document.querySelector('button[onclick="' + btnCall + '"]');
            if (b) { var t = b.lastChild; if (t && t.nodeType === 3) t.nodeValue = 'Save anyway'; else b.textContent = 'Save anyway'; }
            return;
          }
        }
      } catch (e) { /* if the check fails, save as before */ }
      dupOk = '';
      return orig.apply(this, arguments);
    };
  }
  dupGuard('saveC', 'saveC()');
  dupGuard('updC', 'updC()');
  /* ---------- Plan meals header: buttons wrap instead of pushing the page sideways on small phones ---------- */
  (function () {
    var st = document.createElement('style');
    st.textContent = '.top>div[style*="display:flex;gap:8px"]{flex-wrap:wrap;justify-content:flex-end;min-width:0}';
    document.head.appendChild(st);
  })();
  /* ---------- negative prices ----------
     A negative price used to be dropped without a word (Plan meals) or saved as is (customer preferred price). Now it says so. */
  if (typeof setP === 'function') {
    var _setP = setP;
    setP = function (kind, id, v) {
      if (v === '' || isNaN(Number(v))) { try { toast('Enter a price. The old price is kept.'); } catch (e) {} }
      else if (Number(v) < 0) { try { toast('Price can’t be negative. The old price is kept.'); } catch (e) {} }
      var r = _setP.apply(this, arguments);
      try {            /* a price far below the usual one is probably a typing mistake (0 is allowed: a free meal) */
        var n = Number(v), base = (typeof pr === 'function' && typeof cby === 'function') ? pr(cby(id), kind).base : 0;
        if (n > 0 && base > 0 && n < base * 0.5) toast(inr(n) + ' is much lower than the usual ' + inr(base) + '. Check it before you apply.');
      } catch (e) { /* ignore */ }
      return r;
    };
  }
  if (typeof savePr === 'function') {
    var _savePr = savePr;
    savePr = function () {
      var a = document.getElementById('ppm'), b = document.getElementById('ppd');
      if ((a && Number(a.value) < 0) || (b && Number(b.value) < 0)) { try { toast('Price can’t be negative.'); } catch (e) {} return; }
      return _savePr.apply(this, arguments);
    };
  }
  /* ---------- small look-and-feel fixes ---------- */
  (function () {
    var st = document.createElement('style');
    st.textContent =
      /* Orders: the "Daily meal plan" button stays on one line instead of squeezing into three */
      '.top>button[onclick^="openPlan(today())"]{white-space:nowrap;flex:none}' +
      /* Delivery: the two header icons get a small word under them, so you can tell what they do */
      '.dvhr .ib[title="Message riders"],.dvhr .ib[title="Delivery team"]{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;height:auto;min-height:40px;width:auto;min-width:48px;padding:3px 4px;font-size:10px;line-height:1.1;color:var(--mu,#5b6b62)}' +
      '.dvhr .ib[title="Message riders"]::after{content:"Message"}.dvhr .ib[title="Delivery team"]::after{content:"Riders"}' +
      /* Filter chips (Customers, Orders...): no scrollbar at rest. A slim line fades in while you scroll or hover, and fades out again after about a second */
      /* Customers: some space between the search row and the list */
      '#cl,#ol{margin-top:16px}' +
      '.chs{padding-bottom:6px}' +
      '.chs::-webkit-scrollbar{height:4px;background:transparent}' +
      '.chs::-webkit-scrollbar-track{background:transparent}' +
      '.chs::-webkit-scrollbar-thumb{background-color:transparent;border-radius:999px;transition:background-color .6s ease}' +
      '.chs.nzs::-webkit-scrollbar-thumb{background-color:rgba(110,130,118,.55)}' +
      '.chs::-webkit-scrollbar-button{display:none;width:0;height:0}' +
      '@supports not selector(::-webkit-scrollbar){.chs{scrollbar-width:thin;scrollbar-color:transparent transparent}.chs.nzs{scrollbar-color:rgba(110,130,118,.55) transparent}}' +
      /* Finance: smaller hint text on very narrow phones so it is not cut */
      '@media(max-width:340px){input[aria-label="Search entries"]{font-size:13px}}';
    document.head.appendChild(st);
  })();
  /* Customers: "No pin" becomes a quiet grey tag instead of an orange warning on every card */
  if (typeof cTags === 'function') {
    var _cTags = cTags;
    cTags = function (c, row) {
      var t = _cTags.apply(this, arguments);
      try { t.forEach(function (x) { if (x && x[1] === 'No pin') x[0] = ''; }); } catch (e) {}
      return t;
    };
  }
  /* the chip scroll line: show it while you scroll or hover, hide it about 1.2 seconds later */
  (function () {
    function show(t) {
      t.classList.add('nzs');
      clearTimeout(t._nzt);
      t._nzt = setTimeout(function () { t.classList.remove('nzs'); }, 1200);
    }
    function chip(e) { var t = e.target; return t && t.nodeType === 1 && t.closest ? t.closest('.chs') : null; }
    document.addEventListener('scroll', function (e) { var t = e.target; if (t && t.classList && t.classList.contains('chs')) show(t); }, true);
    document.addEventListener('mouseover', function (e) { var t = chip(e); if (t && t.scrollWidth > t.clientWidth) show(t); }, true);
  })();
  /* Customers: the row of filter chips becomes one "Filter" button next to Sort. It opens a short list with a count for each choice */
  (function () {
    if (typeof rows !== 'function' || typeof listV !== 'function' || typeof drawL !== 'function') return;
    var oldRows = rows, oldList = listV, oldDraw = drawL, opts = [];
    var chipsRe = /^\s*<div class="chs">[\s\S]*?<\/div>/;
    var btnRe = /<button class="ch2 [^"]*" onclick="cvv='([^']+)';cvn=25;drawL\(\)">([\s\S]*?)<span class="cn">(\d+)<\/span><\/button>/g;
    rows = function () {
      var h = oldRows.apply(this, arguments), m = h.match(chipsRe);
      if (!m) return h;
      var found = [], b;
      btnRe.lastIndex = 0;
      while ((b = btnRe.exec(m[0]))) found.push({ k: b[1], label: b[2], n: b[3] });
      if (found.length) opts = found;
      return h.replace(chipsRe, '');
    };
    function inner() {
      var cur = opts.filter(function (o) { return o.k === cvv; })[0];
      var list = opts.map(function (o) {
        var on = o.k === cvv;
        return '<button class="pi ' + (on ? 'on' : '') + '" onclick="cvv=\'' + o.k + '\';cvn=25;drawL()"><span>' + o.label + '</span><span style="display:inline-flex;align-items:center;gap:8px"><span class="mu">' + o.n + '</span>' + (on ? ic('check', 16) : '<span style="width:16px"></span>') + '</span></button>';
      }).join('');
      return '<button class="pt" aria-label="Filter customers" onclick="tgp(\'pp-cf\')">' + ic('filter', 16) + 'Filter' + (cur ? ': ' + cur.label : '') + ic('chd', 14) + '</button>' +
        '<div class="pop pr" id="pp-cf" hidden style="max-height:60vh;overflow-y:auto">' + list + '</div>';
    }
    listV = function () {
      var h = oldList.apply(this, arguments);
      if (!opts.length) return h;
      var at = h.indexOf('<div class="pw"><button class="pt" onclick="tgp(\'pp-cs\')">');
      if (at < 0) return h;
      return h.slice(0, at) + '<div class="pw" id="nzf">' + inner() + '</div>' + h.slice(at);
    };
    drawL = function () {
      oldDraw.apply(this, arguments);
      var w = document.getElementById('nzf');
      if (w) w.innerHTML = inner();
    };
  })();
  /* Orders: same Filter button instead of the chip row */
  (function () {
    if (typeof ordBody !== 'function' || typeof orders !== 'function' || typeof drawO !== 'function') return;
    var oldBody = ordBody, oldOrders = orders, oldDraw = drawO, opts = [];
    var chipsRe = /<div class="chs">[\s\S]*?<\/div>/;
    var btnRe = /<button class="ch2 [^"]*" onclick="ov='([^']+)';drawO\(\)">([\s\S]*?)<span class="cn">(\d+)<\/span><\/button>/g;
    ordBody = function () {
      var h = oldBody.apply(this, arguments), m = h.match(chipsRe);
      if (!m) return h;
      var found = [], b;
      btnRe.lastIndex = 0;
      while ((b = btnRe.exec(m[0]))) found.push({ k: b[1], label: b[2], n: b[3] });
      if (found.length) opts = found;
      return h.replace(chipsRe, '');
    };
    function inner() {
      var cur = opts.filter(function (o) { return o.k === ov; })[0];
      var list = opts.map(function (o) {
        var on = o.k === ov;
        return '<button class="pi ' + (on ? 'on' : '') + '" onclick="ov=\'' + o.k + '\';drawO()"><span>' + o.label + '</span><span style="display:inline-flex;align-items:center;gap:8px"><span class="mu">' + o.n + '</span>' + (on ? ic('check', 16) : '<span style="width:16px"></span>') + '</span></button>';
      }).join('');
      return '<button class="pt" aria-label="Filter orders" onclick="tgp(\'pp-of\')">' + ic('filter', 16) + 'Filter' + (cur ? ': ' + cur.label : '') + ic('chd', 14) + '</button>' +
        '<div class="pop pr" id="pp-of" hidden style="max-height:60vh;overflow-y:auto">' + list + '</div>';
    }
    orders = function () {
      var h = oldOrders.apply(this, arguments);
      if (!opts.length) return h;
      var mark = 'oninput="oq=this.value;drawO()"></div>', at = h.indexOf(mark);
      if (at < 0) return h;
      at += mark.length;
      return h.slice(0, at) + '<div class="pw" id="nzof">' + inner() + '</div>' + h.slice(at);
    };
    drawO = function () {
      oldDraw.apply(this, arguments);
      var w = document.getElementById('nzof');
      if (w) w.innerHTML = inner();
    };
  })();
})();
