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
      /* Customers table (laptop and tablet) / compact rows (phone) */
      '.nzcard{background:var(--cd);border:1px solid var(--bd);border-radius:22px;box-shadow:var(--shc)}' +
      '.nzbar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:14px}' +
      '.nzbar .sw{flex:1 1 220px;min-width:0}.nzbar .sw input{margin:0}' +
      '.nzbar .pw{flex:none}' +
      '.nzhd,.nzrow{display:grid;align-items:center;gap:12px;padding:0 18px}' +
      '.nzhd{min-height:44px;font-size:12px;font-weight:700;color:var(--mu)}' +
      '.nzhd button{background:none;border:0;padding:0;min-height:0;width:auto;font:inherit;font-weight:700;color:var(--mu);display:inline-flex;align-items:center;gap:4px;cursor:pointer}' +
      '.nzrow{min-height:70px;border-top:1px solid var(--bd);cursor:pointer;transition:background .15s}' +
      '.nzrow:hover{background:rgba(6,95,70,.05)}.nzrow.on{background:var(--ac)}' +
      '.nzrow>div,.nzhd>div{min-width:0}' +
      '.nzk{display:none;align-items:center}' +
      '.nzbx{width:20px;height:20px;box-sizing:border-box;border-radius:6px;border:1.5px solid var(--bd);background:var(--cd);display:inline-flex;align-items:center;justify-content:center;padding:0;min-height:0;cursor:pointer;color:#fff}' +
      '.nzbx.on{background:#065f46;border-color:#065f46}' +
      '.nzn{display:flex;align-items:center;gap:12px}.nzn .av{width:42px;height:42px;font-size:15px}' +
      '.nzt{display:flex;flex-direction:column;min-width:0}.nzt b{font-size:15px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.nzt .mu{font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.nzs1{display:none}' +
      '.nzar,.nzpy{display:none;font-size:14px}' +
      '.nzpl .nzp{display:flex;flex-direction:column;gap:6px;width:92%}.nzpl .nzp span{font-size:13px;font-weight:600}' +
      '.nzpl .nzp i{display:block;height:5px;border-radius:999px;background:var(--ac);overflow:hidden}.nzpl .nzp i b{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#065f46,#c9a227)}' +
      '.nzdu{font-size:14px;font-weight:700;color:var(--wn)}.nzdu.z{color:var(--mu);font-weight:400}' +
      '.nzb{display:inline-flex;align-items:center;height:24px;padding:0 10px;border-radius:999px;font-size:11.5px;font-weight:700;white-space:nowrap;background:var(--ac);color:var(--gt,#0a6b4f)}' +
      '.nzb.w{background:var(--p2);color:var(--wn)}.nzb.x{background:var(--p1);color:var(--wn)}.nzb.t{background:var(--p3);color:var(--tx)}.nzb.g{background:var(--ac);color:var(--mu)}' +
      '.nzac{display:flex;align-items:center;justify-content:flex-end;gap:6px}' +
      '.nzac .ib{width:38px;height:38px;border:1.5px solid var(--bd);border-radius:50%;display:inline-flex;align-items:center;justify-content:center}.nzac .pw .ib{border-color:transparent}' +
      '.nzco{min-height:36px;padding:0 14px;font-size:13px;border-radius:999px;display:none}' +
      '.nzrh{align-items:flex-end;margin-bottom:12px}.nzrh .rgb{margin:0}' +
      '.nzrg .dn{display:flex;align-items:center;gap:10px;border:0;background:none;width:340px}' +
      '.nzrg .dn .dnb{width:48px;height:48px;min-height:48px;flex:none;padding:0;border-radius:50%;border:1.5px solid var(--bd);background:var(--cd);box-shadow:var(--shc)}' +
      '.nzrg .dn .dpb{flex:1;min-width:0;min-height:48px;border:1.5px solid var(--bd);border-radius:999px;background:var(--cd);box-shadow:var(--shc);display:flex;align-items:center;justify-content:flex-start;gap:12px;padding:0 14px 0 8px;text-align:left}' +
      '.nzrg .dn .dpb>svg:first-child{width:34px!important;height:34px!important;padding:8px;border-radius:50%;background:var(--ac);color:var(--pr);flex:none}' +
      '.nzrg .dn .dpb>svg:last-child{margin-left:auto;flex:none;color:var(--mu)}' +
      '.nzrg .nzpl2{flex:1;min-width:0;display:flex;flex-direction:column;line-height:1.2}.nzrg .nzpl2 b{font-size:14px;font-weight:800}.nzrg .nzpl2 small{font-size:12px;color:var(--mu)}' +
      '.nzrf{display:block;margin:0 0 14px}.nzrf button.pt{border-radius:999px;min-height:48px;padding:0 16px;font-weight:500;box-shadow:var(--shc);width:300px;justify-content:flex-start}.nzrf button.pt b{font-weight:800}.nzrf button.pt svg:last-child{margin-left:auto}.nzrf .pop{width:280px}' +
      '.g4.nzrp{grid-template-columns:repeat(3,minmax(0,1fr))}.nzrp .stat.t3{order:-1;grid-column:1/-1}.nzrp .stat.t3 b{font-size:32px}' +
      '.nzvp{display:none}.nzrc2{display:grid;grid-template-columns:minmax(0,1fr);gap:0 16px;align-items:start}' +
      '@media (min-width:1280px){.nzrc2{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}' +
      '@media (max-width:559px){.ph.nzrh{flex-wrap:wrap}.nzrh>div:first-child{flex:1 1 100%}.nzrg .dn{width:100%}.nzvp{display:inline!important}.nzrf button.pt{width:100%}.nzrh .rgb{width:100%}.nzrp .stat b{font-size:20px}.nzrp .stat{padding:12px}.nzrp .stat.t3 b{font-size:30px}.nzvs{display:none}.g4.nzrp{gap:8px}}' +
      '@media (min-width:860px){.crm main,.crm main.wide{max-width:1240px}.crm main{padding-top:20px}.crumbs{margin-bottom:6px}.ph{margin-bottom:14px}.dvw{max-width:none}}' +
      '.dvh h1{font-size:26px;font-weight:800;letter-spacing:-.02em}.isw .dvhr .dvb{min-height:46px;padding:0 18px;border-radius:999px}' +
      '@media (max-width:559px){.isw .dvh{flex-wrap:nowrap;align-items:flex-start}.isw .dvh>div:first-child{flex:1;min-width:0}.isw .dvhr{flex:none;width:auto}}' +
      '.nzcard #cl{margin-top:0}' +
      '.nzbar{padding:12px 14px 10px}.nzhd{min-height:38px;height:38px}' +
      '.nzpg{display:flex;align-items:center;gap:8px;flex:none}.nzpg .pt{white-space:nowrap}.nzpb{width:38px;height:38px}.nzpb[disabled]{opacity:.45;pointer-events:none}.nzpg .pop{bottom:calc(100% + 6px);top:auto;right:0}' +
      '.nzft{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 18px;border-top:1px solid var(--bd)}' +
      '.nzbulk{display:flex;align-items:center;gap:12px;margin:0 14px 12px;padding:10px 14px;border-radius:16px;background:linear-gradient(120deg,#022c22 0%,#054a37 55%,#065f46 100%);color:#fff}' +
      '.nzbulk .nzsp{flex:1}.nzbulk button{min-height:38px;border-radius:999px;font-size:13px;font-weight:600;padding:0 16px;width:auto}' +
      '.nzbulk .w{background:#fff;color:#141414;border:0}.nzbulk .g{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.5)}' +
      '.nzpph{display:inline-flex}' +
      '.nzt .tag{white-space:nowrap}.nzpin{display:none}.nzbulk b,.nzbulk span{white-space:nowrap}.nzbulk button{padding:0 12px!important}' +
      '.nzhd .nzar,.nzhd .nzpy{font-size:12px}' +
      /* phone */
      '@media (max-width:559px){' +
      '.nzhd{display:none}' +
      '.nzbar .pw:first-of-type,.nzbar .pw#nzf{flex:1}.nzbar .pw#nzf .pt{width:100%}.nzsl,.nzdl{display:none!important}.nzbar .pw .pt{min-width:0}' +
      '.nzrow{grid-template-columns:1fr auto 28px;grid-template-areas:"n du ac" "n st ac";gap:4px 12px;padding:10px 14px;min-height:76px}' +
      '.nzcard.nzsel .nzrow{grid-template-columns:28px 1fr auto 28px;grid-template-areas:"k n du ac" "k n st ac"}' +
      '.nzk{grid-area:k}.nzn{grid-area:n}.nzdu{grid-area:du;justify-self:end;align-self:end}.nzdu.z{display:none}.nzst{grid-area:st;justify-self:end;align-self:start}.nzac{grid-area:ac}' +
      '.nzdu.z+.nzst{align-self:center;grid-row:1 / span 2}' +
      '.nzcard.nzsel .nzk{display:flex}.nzcard.nzsel .nzac{display:none}' +
      '.nzpl,.nzar,.nzpy,.nzac .nzc,.nzco{display:none!important}' +
      '.nzs2{display:block}' +
      '.nzbulk{position:fixed;left:12px;right:12px;bottom:92px;z-index:40;box-shadow:0 12px 30px rgba(2,44,34,.35);margin:0;border-radius:20px}' +
      '}' +
      /* tablet */
      '@media (min-width:560px){' +
      '.nzk{display:flex}.nzsel-btn{display:none!important}.nzpph{display:none}' +
      '.nzhd,.nzrow{grid-template-columns:28px 1.9fr 1.3fr .8fr 1.3fr 140px}' +
      '.nzs2{display:block}.nzdu{justify-self:start}' +
      '.nzco{display:none}' +
      '}' +
      /* laptop */
      '@media (min-width:1280px){' +
      '.nzhd,.nzrow{grid-template-columns:28px 2.1fr 1.4fr 1.5fr .9fr 1.3fr 250px}' +
      '.nzar{display:block}.nzs1{display:block}.nzs2{display:none}.nzco{display:inline-flex}.nzpin{display:inline-block}' +
      '}' +
      '@media (min-width:1500px){' +
      '.nzhd,.nzrow{grid-template-columns:28px 2.1fr 1.4fr 1.5fr 1fr .9fr 1.3fr 250px}' +
      '.nzpy{display:block}' +
      '}' +
      /* Same look as the Dashboard: pill search and filter buttons, bolder page titles */
      '.otb .sw input{border-radius:999px;min-height:46px;padding-left:44px;box-shadow:var(--shc)}' +
      '.otb .sw .i{left:16px}' +
      '.otb button.pt{border-radius:999px;min-height:46px;padding:0 16px;font-weight:600;box-shadow:var(--shc)}' +
      '.ph h1,.top h1{font-size:26px;font-weight:800;letter-spacing:-.02em}' +
      '.ph>button,.top>button{border-radius:999px;min-height:46px;padding:0 20px;font-weight:600}' +
      '#app button:not([class]):not(.ib):not(.nzd-lk *):not(.crumbs *):not(.nzhd *),#app button.s:not(.ib):not(.nzd-lk *):not(.crumbs *):not(.nzhd *),#app button.d:not(.ib):not(.nzd-lk *):not(.crumbs *):not(.nzhd *),#app button.d2:not(.ib):not(.nzd-lk *):not(.crumbs *):not(.nzhd *),#app button.b2:not(.ib):not(.nzd-lk *):not(.crumbs *):not(.nzhd *),#app button.dvb:not(.ib):not(.nzd-lk *):not(.crumbs *):not(.nzhd *),#app button.pg:not(.ib):not(.nzd-lk *):not(.crumbs *):not(.nzhd *),#app .btn:not(.ib):not(.nzd-lk *):not(.crumbs *):not(.nzhd *),#md button:not([class]):not(.ib):not(.nzd-lk *):not(.crumbs *):not(.nzhd *),#md button.s:not(.ib):not(.nzd-lk *):not(.crumbs *):not(.nzhd *),#md button.d:not(.ib):not(.nzd-lk *):not(.crumbs *):not(.nzhd *),#md button.d2:not(.ib):not(.nzd-lk *):not(.crumbs *):not(.nzhd *),#md button.b2:not(.ib):not(.nzd-lk *):not(.crumbs *):not(.nzhd *),#md button.dvb:not(.ib):not(.nzd-lk *):not(.crumbs *):not(.nzhd *),#md button.pg:not(.ib):not(.nzd-lk *):not(.crumbs *):not(.nzhd *),#md .btn:not(.ib):not(.nzd-lk *):not(.crumbs *):not(.nzhd *){border-radius:999px}' +
      '@media (max-width:559px){.ph>button{width:auto;flex:none;align-self:flex-start}.ph>div:first-child{flex:1;min-width:0}.ph{flex-wrap:nowrap;align-items:flex-start}}' +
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
  /* Customers: table-style list (rows on phone) with one Filter button, ticks for several customers, and a CSV download */
  (function () {
    if (typeof rows !== 'function' || typeof listV !== 'function' || typeof drawL !== 'function' || typeof CVV === 'undefined') return;
    if (!P.chr) P.chr = '<path d="M9 6l6 6-6 6"/>';
    if (!P.send) P.send = '<path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/>';
    var oldDraw = drawL, opts = [], sel = {}, selMode = false, lastL = [], nzSz = 25, nzPg = 0, nzSig = '';
    var NONE = '<span class="mu" style="font-size:13px">';
    function ck(on) { return '<span class="nzbx ' + (on ? 'on' : '') + '">' + (on ? ic('check', 14) : '') + '</span>'; }
    function remDays(c, e) {
      var H = {}, n = 0, d = today(), i = 0;
      (c.hol || []).forEach(function (x) { H[x] = 1; });
      while (d <= e && i++ < 500) { if (!H[d]) n++; d = addDay(d, 1); }
      return n;
    }
    function planCell(c) {
      var e = planEnd(c);
      if (!e || c.st === 'Archived') return NONE + 'No fixed plan</span>';
      if (c.plen === 'c') return '<span style="font-size:13px;font-weight:600">Till ' + esc(isD(e)) + '</span>';
      var n = Number(c.plen);
      if (!(n > 0)) return NONE + 'No fixed plan</span>';
      if (daysLeft(c) < 0) return '<span style="font-size:13px;font-weight:600">Plan ended</span>';
      var day = Math.min(n, Math.max(1, n - remDays(c, e) + 1));
      return '<div class="nzp"><span>Day ' + day + ' of ' + n + '</span><i><b style="width:' + Math.round(day / n * 100) + '%"></b></i></div>';
    }
    function status(c) {
      if (c.st === 'Archived') return ['g', 'Archived'];
      var d = daysLeft(c);
      if (d != null && d < 0) return ['x', 'Plan ended'];
      if (d != null && d <= 3) return ['w', d === 0 ? 'Ends today' : d === 1 ? 'Ends tomorrow' : 'Ends in ' + d + ' days'];
      var sk = cSkip(c);
      if (sk) return ['w', sk];
      if (c.kind === 'Trial') return ['t', 'Trial'];
      return ['', 'Active'];
    }
    rows = function () {
      var q = cv.q.toLowerCase(), info = S.c.map(function (c) { return { c: c, s: cst(c) }; });
      var base = info.filter(function (x) { return !q || (x.c.name + ' ' + x.c.phone + ' ' + x.c.num + ' ' + (x.c.area || '')).toLowerCase().indexOf(q) >= 0; });
      var live = function (x) { return x.c.st !== 'Archived'; };
      var f = {
        active: live,
        owes: function (x) { return live(x) && x.s.due > 0; },
        vip: function (x) { return !!x.c.vip && live(x); },
        trial: function (x) { return x.c.kind === 'Trial' && live(x); },
        ending: function (x) { var d = daysLeft(x.c); return live(x) && d != null && d <= 3; },
        archived: function (x) { return x.c.st === 'Archived'; },
        paused: function (x) { return live(x) && !!cSkip(x.c); },
        issue: function (x) { return isOpenC(x.c) > 0; },
        veg: function (x) { return live(x) && x.c.diet === 'Veg'; },
        nopin: function (x) { return live(x) && (x.c.lat == null || x.c.lng == null); },
        unhappy: function (x) { return live(x) && fbBad(x.c); },
        all: function () { return true; }
      };
      opts = CVV.map(function (v) { return { k: v[0], label: v[1], n: f[v[0]] ? base.filter(f[v[0]]).length : 0 }; });
      var srt = {
        'new': function (a, b) { return String(b.c.reg).localeCompare(String(a.c.reg)) || String(b.c.num).localeCompare(String(a.c.num)); },
        name: function (a, b) { return String(a.c.name).localeCompare(String(b.c.name)); },
        owes: function (a, b) { return b.s.due - a.s.due; },
        orders: function (a, b) { return b.s.n - a.s.n; }
      }[cvs];
      var L = base.filter(f[cvv] || f.all).sort(srt), vis;
      var sig = cvv + '|' + cvs + '|' + (cv.q || '');
      if (sig !== nzSig) { nzSig = sig; nzPg = 0; }
      var pages = Math.max(1, Math.ceil(L.length / nzSz));
      if (nzPg > pages - 1) nzPg = pages - 1;
      vis = L.slice(nzPg * nzSz, nzPg * nzSz + nzSz);
      lastL = L;
      var ids = {}; S.c.forEach(function (c) { ids[c.id] = 1; });
      Object.keys(sel).forEach(function (k) { if (!ids[k]) delete sel[k]; });
      var nsel = Object.keys(sel).length;
      if (!vis.length) {
        if (!S.c.length) return '<div class="empty">No customers yet.<div class="row" style="justify-content:center"><button onclick="cv.v=\'add\';render()">' + ic('plus', 18) + 'Add your first customer</button></div></div>';
        return '<div class="empty">' + (cv.q ? 'No customers match your search.' : 'No customers in this view.') + '<div class="row" style="justify-content:center"><button class="s" onclick="cv.q=\'\';cvv=\'all\';render()">Show all customers</button></div></div>';
      }
      var allOn = vis.every(function (x) { return sel[x.c.id]; });
      var bulk = '';
      if (nsel) {
        var owe = 0, canRem = 0;
        S.c.forEach(function (c) { if (sel[c.id]) { var d = cst(c).due; if (d > 0) { owe += d; if (c.phone) canRem++; } } });
        bulk = '<div class="nzbulk"><div style="display:flex;flex-direction:column;line-height:1.25"><b style="font-size:14px">' + nsel + ' selected</b>' + (owe ? '<span style="font-size:12px;opacity:.85">owe ' + inr(owe) + '</span>' : '') + '</div><span class="nzsp"></span>' +
          (canRem ? '<button class="w" onclick="nzRem()">' + ic('send', 16) + ' Reminder</button>' : '') +
          '<button class="g" onclick="nzClr()">Clear</button></div>';
      }
      var hd = '<div class="nzhd"><div class="nzk"><button class="nzbx ' + (allOn ? 'on' : '') + '" aria-label="Select all" onclick="nzAll()">' + (allOn ? ic('check', 14) : '') + '</button></div>' +
        '<div><button onclick="cvs=\'name\';render()">Name ' + ic('chd', 13) + '</button></div><div class="nzar">Area</div><div class="nzpl">Plan</div><div class="nzpy">Payment</div>' +
        '<div><button onclick="cvs=\'owes\';render()">Due ' + ic('chd', 13) + '</button></div><div>Status</div><div></div></div>';
      var body = vis.map(function (x) {
        var c = x.c, s = x.s, st = status(c), on = !!sel[c.id], id = c.id;
        var pin = (c.lat == null || c.lng == null) && c.st !== 'Archived' ? '<span class="tag nzpin">No pin</span>' : '';
        var tel = c.phone ? String(c.phone).replace(/[^\d+]/g, '') : '';
        var coll = s.due > 0 ? '<button class="s nzco" onclick="event.stopPropagation();collect(\'' + id + '\')">Collect</button>' : '';
        var calls = c.phone ? '<a class="ib nzc" aria-label="Call" title="Call" onclick="event.stopPropagation()" href="tel:' + tel + '">' + ic('phone', 16) + '</a><a class="ib nzc" aria-label="WhatsApp" title="WhatsApp" onclick="event.stopPropagation()" target="_blank" rel="noopener" href="https://wa.me/' + wa(c.phone) + '">' + ic('chat', 16) + '</a>' : '';
        var menu = '<div class="pw"><button class="ib" aria-label="More actions" onclick="event.stopPropagation();tgp(\'cm-' + id + '\')">' + ic('more', 18) + '</button><div class="pop pr" id="cm-' + id + '" hidden onclick="event.stopPropagation()">' +
          (c.phone ? '<a class="pi nzpph" href="tel:' + tel + '">Call</a><a class="pi nzpph" target="_blank" rel="noopener" href="https://wa.me/' + wa(c.phone) + '">WhatsApp</a>' : '') +
          '<button class="pi" onclick="cv.id=\'' + id + '\';cv.v=\'edit\';render()">Edit customer</button>' + (s.due > 0 ? '<button class="pi" onclick="collect(\'' + id + '\')">Collect payment</button>' : '') +
          '<button class="pi" onclick="togArch(\'' + id + '\')">' + (c.st === 'Archived' ? 'Restore' : 'Archive') + '</button><div class="pd">Danger zone</div><button class="pi" style="color:var(--wn)" onclick="openDel(\'' + id + '\')">Delete customer</button></div></div>';
        return '<div class="nzrow ' + (on ? 'on' : '') + '" onclick="openP(\'' + id + '\')">' +
          '<div class="nzk"><button class="nzbx ' + (on ? 'on' : '') + '" aria-label="Select ' + esc(c.name) + '" onclick="event.stopPropagation();nzTog(\'' + id + '\')">' + (on ? ic('check', 14) : '') + '</button></div>' +
          '<div class="nzn"><div class="av ' + ['t1', 't2', 't3', 't4'][String(c.name).length % 4] + '">' + esc(iniOf(c.name)) + '</div><div class="nzt"><span><b>' + esc(c.name) + '</b>' + (c.vip ? '<span class="tag v">VIP</span>' : '') + pin + '</span><span class="mu nzs1">' + esc(c.phone || 'No phone') + '</span><span class="mu nzs2">' + esc(c.area || c.phone || 'No area') + '</span></div></div>' +
          '<div class="nzar">' + esc(c.area || '—') + '</div><div class="nzpl">' + planCell(c) + '</div><div class="nzpy">' + esc(c.pay || '') + '</div>' +
          '<div class="nzdu ' + (s.due > 0 ? '' : 'z') + '">' + (s.due > 0 ? inr(s.due) : '—') + '</div><div class="nzst"><span class="nzb ' + st[0] + '">' + st[1] + '</span></div>' +
          '<div class="nzac">' + coll + calls + menu + '</div></div>';
      }).join('');
      var from = L.length ? nzPg * nzSz + 1 : 0, to = Math.min(L.length, nzPg * nzSz + nzSz);
      var sizes = [10, 25, 50, 100].map(function (n) { return '<button class="pi ' + (nzSz === n ? 'on' : '') + '" onclick="nzSize(' + n + ')"><span>' + n + ' per page</span>' + (nzSz === n ? ic('check', 16) : '') + '</button>'; }).join('');
      var ft = '<div class="nzft"><span class="mu" style="font-size:13px">Showing ' + from + ' to ' + to + ' of ' + L.length + ' customers</span><div class="nzpg"><div class="pw"><button class="pt" style="min-height:38px;box-shadow:none;font-size:13px;padding:0 12px" aria-label="Customers per page" onclick="tgp(\'pp-cz\')">' + nzSz + ' per page' + ic('chd', 14) + '</button><div class="pop pu" id="pp-cz" hidden>' + sizes + '</div></div>' +
        '<button class="ib s nzpb" aria-label="Previous page" ' + (nzPg <= 0 ? 'disabled' : '') + ' onclick="nzPage(-1)">' + ic('chl', 16) + '</button><button class="ib s nzpb" aria-label="Next page" ' + (nzPg >= pages - 1 ? 'disabled' : '') + ' onclick="nzPage(1)">' + ic('chr', 16) + '</button></div></div>';
      return bulk + hd + body + ft;
    };
    function inner() {
      var cur = opts.filter(function (o) { return o.k === cvv; })[0];
      var list = opts.map(function (o) {
        var on = o.k === cvv;
        return '<button class="pi ' + (on ? 'on' : '') + '" onclick="cvv=\'' + o.k + '\';cvn=25;drawL()"><span>' + o.label + '</span><span style="display:inline-flex;align-items:center;gap:8px"><span class="mu">' + o.n + '</span>' + (on ? ic('check', 16) : '<span style="width:16px"></span>') + '</span></button>';
      }).join('');
      return '<button class="pt" aria-label="Filter customers" onclick="tgp(\'pp-cf\')">' + ic('filter', 16) + 'Filter' + (cur ? ': ' + cur.label : '') + ic('chd', 14) + '</button>' +
        '<div class="pop" id="pp-cf" hidden style="max-height:60vh;overflow-y:auto">' + list + '</div>';
    }
    listV = function () {
      var tot = S.c.filter(function (c) { return c.st !== 'Archived'; }).reduce(function (a, c) { return a + cst(c).due; }, 0);
      var inner0 = rows();
      var sortPop = Object.keys(CSL).map(function (k) { return '<button class="pi ' + (cvs === k ? 'on' : '') + '" onclick="cvs=\'' + k + '\';render()">' + CSL[k] + (cvs === k ? ic('check', 16) : '') + '</button>'; }).join('');
      return pageHead('Customers', S.c.length + ' ' + (S.c.length === 1 ? 'customer' : 'customers') + (tot ? ' · <b style="color:var(--wn)">' + inr(tot) + '</b> to collect' : ''), '<button onclick="cv.v=\'add\';render()">' + ic('plus', 18) + 'Add customer</button>') +
        '<div class="nzcard ' + (selMode ? 'nzsel' : '') + '"><div class="nzbar"><div class="sw">' + ic('search') + '<input aria-label="Search customers" placeholder="Search name, phone, ID or area" value="' + esc(cv.q) + '" oninput="cv.q=this.value;cvn=25;drawL()"></div>' +
        '<div class="pw" id="nzf">' + inner() + '</div>' +
        '<div class="pw"><button class="pt" aria-label="Sort customers" onclick="tgp(\'pp-cs\')">' + ic('sort', 16) + '<span class="nzsl">' + CSL[cvs] + ic('chd', 14) + '</span></button><div class="pop pr" id="pp-cs" hidden>' + sortPop + '</div></div>' +
        '<button class="pt nzsel-btn" onclick="nzMode()">' + (selMode ? 'Done' : 'Select') + '</button>' +
        '<button class="ib nzdl" style="border:1.5px solid var(--bd);border-radius:50%;width:44px;height:44px" aria-label="Download customers" title="Download customers as a spreadsheet file" onclick="nzCsv()"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg></button></div>' +
        '<div id="cl">' + inner0 + '</div></div>';
    };
    drawL = function () {
      oldDraw.apply(this, arguments);
      var w = document.getElementById('nzf');
      if (w) w.innerHTML = inner();
    };
    window.nzPage = function (d) { nzPg = Math.max(0, nzPg + d); drawL(); var c = document.querySelector('.nzcard'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'start' }); };
    window.nzSize = function (n) { nzSz = n; nzPg = 0; drawL(); };
    window.nzTog = function (id) { if (sel[id]) delete sel[id]; else sel[id] = 1; drawL(); };
    window.nzAll = function () {
      var shown = lastL.slice(nzPg * nzSz, nzPg * nzSz + nzSz), all = shown.every(function (x) { return sel[x.c.id]; });
      shown.forEach(function (x) { if (all) delete sel[x.c.id]; else sel[x.c.id] = 1; });
      drawL();
    };
    window.nzClr = function () { sel = {}; selMode = false; render(); };
    window.nzMode = function () { selMode = !selMode; if (!selMode) sel = {}; render(); };
    window.nzRem = function () {
      var L = S.c.filter(function (c) { return sel[c.id] && c.phone && cst(c).due > 0; });
      if (!L.length) { toast('None of the selected customers owe money and have a phone number.'); return; }
      var m = $('#md');
      m.innerHTML = '<div class="mdc"><h2 id="mdt">Send payment reminders</h2><div class="mu">Tap Send next to a name. WhatsApp opens with the message ready.</div>' +
        L.map(function (c) { return '<div class="fl" style="padding:10px 0;border-top:1px solid var(--bd);margin-top:8px"><span><b>' + esc(c.name) + '</b><br><span class="mu">' + inr(cst(c).due) + ' due</span></span><a class="btn s" target="_blank" rel="noopener" href="' + esc(payRemU(c, cst(c).due)) + '">' + ic('chat', 16) + 'Send</a></div>'; }).join('') +
        '<div class="row"><button class="s" onclick="closeMd()">Close</button></div></div>';
      m.hidden = false;
    };
    window.nzCsv = function () {
      var q = function (v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
      var out = [['Name', 'Phone', 'Area', 'Payment', 'Plan ends', 'Due (Rs)', 'Status'].join(',')];
      lastL.forEach(function (x) {
        var c = x.c, e = planEnd(c);
        out.push([c.name, c.phone, c.area, c.pay, e || '', x.s.due || 0, status(c)[1]].map(q).join(','));
      });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + out.join('\n')], { type: 'text/csv;charset=utf-8' }));
      a.download = 'nutryzo-customers.csv';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      toast('Customers file downloaded.');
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

  /* ---- Reports: full-width cards, new period picker, Filter instead of tabs ---- */
  (function () {
    if (typeof reports !== 'function') return;
    var orig = reports;
    var VIEWS = [['ov', 'Overview'], ['inc', 'Income'], ['exp', 'Expenses'], ['ord', 'Orders']];
    function dm(d) { return new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); }
    reports = function () {
      var h = orig.apply(this, arguments);
      try {
        var tabsRe = /<div class="tabs" role="tablist">[\s\S]*?<\/div>/;
        var i0 = h.indexOf('<div class="rgb">');
        var t = tabsRe.exec(h);
        if (i0 < 0 || !t) return h;
        var head = h.slice(0, i0), rg = h.slice(i0, t.index), body = h.slice(t.index + t[0].length);
        // period picker: label + date range
        var lbl = rgLbl('rep'), b = rgB('rep'), rng = '';
        if (b && b[0] !== '0000-01-01' && b[1] !== '9999-12-31') rng = b[0] === b[1] ? dm(b[0]) : dm(b[0]) + ' – ' + dm(b[1]);
        else if (!b) rng = 'Every day so far';
        rg = rg.replace('<div class="rgb">', '<div class="rgb nzrg">').replace('<span>' + lbl + '</span>', '<span class="nzpl2"><b>' + lbl + '</b>' + (rng ? '<small>' + rng + '</small>' : '') + '</span>');
        // title row: title left, picker right
        var title = head.replace('<div style="margin-bottom:6px">', '<div>');
        var top = '<div class="ph nzrh">' + title + rg + '</div>';
        // filter instead of tabs
        var cur = VIEWS.filter(function (v) { return v[0] === rtab; })[0] || VIEWS[0];
        var filt = '<div class="pw nzrf"><button class="pt" aria-label="Report view" onclick="tgp(\'pp-rt\')">' + ic('filter', 16) + '<span>Filter: <b>' + cur[1] + '</b></span>' + ic('chd', 14) + '</button>' +
          '<div class="pop" id="pp-rt" hidden>' + VIEWS.map(function (v) { var on = v[0] === rtab; return '<button class="pi ' + (on ? 'on' : '') + '" onclick="rtab=\'' + v[0] + '\';render()"><span>' + v[1] + '</span>' + (on ? ic('check', 16) : '') + '</button>'; }).join('') + '</div></div>';
        // overview: 3 equal cards + two columns on laptop
        if (rtab === 'ov') {
          body = body.replace('<div class="g4">', '<div class="g4 nzrp">')
            .replace(/ vs previous<\/span>/g, '<span class="nzvs"> vs previous</span></span>')
            .replace(/Same as previous period<\/span>/g, '<span class="nzvs">Same as previous period</span><span class="nzvp">No change</span></span>');
          var a = body.indexOf('<h2>Income and expenses over time</h2>'), c = body.indexOf('<h2>Outstanding payments</h2>');
          if (a > 0 && c > a) body = body.slice(0, a) + '<div class="nzrc2"><div>' + body.slice(a, c) + '</div><div>' + body.slice(c) + '</div></div>';
        }
        return top + filt + body;
      } catch (e) { return h; }
    };
  })();

  /* ---- Issues: breadcrumb name, Filter button instead of chips ---- */
  (function () {
    if (typeof bcHtml === 'function') {
      var ob = bcHtml;
      bcHtml = function () {
        var h = ob.apply(this, arguments);
        if (tab === 'issues') h = h.replace('<b aria-current="page"></b>', '<b aria-current="page">Issues</b>');
        return h;
      };
    }
    if (typeof issuesV !== 'function') return;
    var oi = issuesV;
    issuesV = function () {
      var h = oi.apply(this, arguments);
      try {
        var m = /<div class="chs">([\s\S]*?)<\/div>/.exec(h);
        if (!m) return h;
        var re = /<button class="ch2 ([^"]*)" onclick="ISV\.f='([^']+)';render\(\)">([\s\S]*?)<span class="cn">(\d+)<\/span><\/button>/g, opts = [], x;
        while ((x = re.exec(m[1]))) opts.push({ k: x[2], label: x[3].replace(/<[^>]+>/g, '').trim(), n: x[4], on: /(^|\s)on(\s|$)/.test(x[1]) });
        if (!opts.length) return h;
        var cur = opts.filter(function (o) { return o.on; })[0] || opts[0];
        var f = '<div class="pw nzrf"><button class="pt" aria-label="Filter issues" onclick="tgp(\'pp-if\')">' + ic('filter', 16) + '<span>Filter: <b>' + cur.label + '</b></span>' + ic('chd', 14) + '</button>' +
          '<div class="pop" id="pp-if" hidden>' + opts.map(function (o) {
            return '<button class="pi ' + (o.on ? 'on' : '') + '" onclick="ISV.f=\'' + o.k + '\';render()"><span>' + o.label + '</span><span style="display:inline-flex;align-items:center;gap:8px"><span class="mu">' + o.n + '</span>' + (o.on ? ic('check', 16) : '<span style="width:16px"></span>') + '</span></button>';
          }).join('') + '</div></div>';
        return h.replace(m[0], f);
      } catch (e) { return h; }
    };
  })();
  /* ---- Finance page: pill header, pill picker, 3 cards on wide screens ---- */
  (function () {
    if (typeof money !== 'function') return;
    var st = document.createElement('style');
    st.textContent =
      '.nzfn .otb{flex-wrap:nowrap}.nzfn .otb .sw{min-width:0!important}' +
      '.nzfn .nzrg .dn{width:auto}.nzfn .nzrg .dn .dpb{min-height:48px}' +
      '.nzfn .card.fl{flex-wrap:nowrap;gap:10px}.nzfn .card.fl>span{flex:1;min-width:0}.nzfn .card.fl>button{flex:none;min-height:40px}' +
      '.nzfn .top>div:last-child button{min-height:46px;padding:0 20px}' +
      '.nzf3{display:none}.nzf-old{display:block}' +
      '.nzk{flex:1;min-width:0;padding:18px 20px;display:flex;flex-direction:column;gap:6px;box-shadow:inset 0 3px 0 var(--kc),var(--shc)}' +
      'html .nzf3 .nzk.card{box-shadow:inset 0 3px 0 var(--kc),var(--shc);text-align:left;align-items:flex-start}' +
      '.nzk .hero{font-size:30px;font-weight:800;letter-spacing:-.02em}.nzfn .card.fl .tag{white-space:nowrap}' +
      '@media (min-width:560px){.nzf3{display:flex;gap:16px;margin-top:14px}.nzf-old{display:none}}' +
      '@media (max-width:559px){.nzfn .top{flex-wrap:wrap}.nzfn .top>div:last-child{width:100%;display:grid!important;grid-template-columns:1fr 1fr;gap:10px;margin-top:2px}.nzfn .nzrg .dn .dpb{padding:0 10px 0 6px;gap:8px}}';
    document.head.appendChild(st);
    function dm(d) { return new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); }
    var orig = money;
    money = function () {
      var h = orig.apply(this, arguments);
      try {
        // period picker: label + date range
        var lbl = rgLbl('fin'), b = rgB('fin'), rng = '';
        if (b && b[0] !== '0000-01-01' && b[1] !== '9999-12-31') rng = b[0] === b[1] ? dm(b[0]) : dm(b[0]) + ' – ' + dm(b[1]);
        else if (!b) rng = 'Every day so far';
        h = h.replace('<div class="rgb">', '<div class="rgb nzrg">').replace('<span>' + lbl + '</span>', '<span class="nzpl2"><b>' + lbl + '</b>' + (rng ? '<small>' + rng + '</small>' : '') + '</span>');
        h = h.replace('placeholder="Search customer, category or note"', 'placeholder="Search"');
        // minus sign before the rupee sign
        h = h.replace(/(<div class="hero"[^>]*>)₹-/, '$1-₹');
        // net card -> three equal cards on wide screens
        var a = h.indexOf('<div class="card" style="margin-top:14px;padding:18px"><div class="fh">');
        var tail = '</b></div></div></div></div>';
        var z = a < 0 ? -1 : h.indexOf(tail, a);
        if (a >= 0 && z >= 0) {
          z += tail.length;
          var old = h.slice(a, z);
          var lab = (/<span class="mu">(Loss|Profit)<\/span>/.exec(old) || [])[1];
          var hero = /<div class="hero" style="([^"]*)">([^<]*)<\/div>(<div class="mu">([^<]*)<\/div>)?/.exec(old);
          var inc = /<span class="mu">Income<\/span><b[^>]*>([^<]*)<\/b>/.exec(old);
          var exp = /<span class="mu">Expenses<\/span><b[^>]*>([^<]*)<\/b>/.exec(old);
          if (lab && hero && inc && exp) {
            var k = function (l, v, sub, col, style) {
              return '<div class="card nzk" style="--kc:' + col + '"><span class="mu">' + l + '</span><b class="hero" style="' + style + '">' + v + '</b><span class="mu">' + sub + '</span></div>';
            };
            var three = '<div class="nzf3">' +
              k(lab, hero[2], hero[4] || 'This period', lab === 'Loss' ? '#8b7be0' : '#4fb98a', hero[1]) +
              k('Income', inc[1], 'Money received', '#4fb98a', 'color:var(--gt)') +
              k('Expenses', exp[1], 'Money spent', '#e6b25c', '') + '</div>';
            h = h.slice(0, a) + '<div class="nzf-old">' + old + '</div>' + three + h.slice(z);
          }
        }
        return '<div class="nzfn">' + h + '</div>';
      } catch (e) { return h; }
    };
  })();
  /* ---- Settings page: status pill, list of times, 2 balanced columns, no Appearance card ---- */
  (function () {
    if (typeof settingsV !== 'function' || typeof nzCard !== 'function') return;
    var st = document.createElement('style');
    st.textContent =
      '.nzc .fsh .nzsp{margin-left:auto;padding:3px 12px;border-radius:999px;background:var(--ac);color:var(--tx);font-size:12px;font-weight:700;white-space:nowrap}' +
      '.nzc .nzsp .nzon{color:var(--pr)}' +
      '.nzc .fg2.nzt{display:block;margin-top:8px}' +
      '.nzc .fg2.nzt>div{display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:12px;min-height:52px;border-bottom:1px solid var(--bd)}' +
      '.nzc .fg2.nzt>div:last-child{border-bottom:0}' +
      '.nzc .fg2.nzt label{margin:0;font-size:15px;color:var(--tx)}' +
      '.nzc .fg2.nzt input[type=time]{width:auto;min-width:0;min-height:38px;padding:0 14px;border-radius:999px;font-weight:600}';
    document.head.appendChild(st);
    var orig = settingsV;
    settingsV = function () {
      try {
        var nz = nzCard(), pill = '';
        nz = nz.replace(/<div class="nzst">([\s\S]*?)<\/div>/, function (m, t) {
          if (t.replace(/<[^>]*>/g, '').length > 32) return m;
          pill = t; return '';
        });
        if (pill) nz = nz.replace('<b>Phone notifications</b></div>', '<b>Phone notifications</b><span class="nzsp">' + pill + '</span></div>');
        nz = nz.replace('<button class="s" onclick="nzTimes()">', '<button onclick="nzTimes()">');
        return pageHead('Settings', 'Business details, menu, team, messages, database and your account.') +
          '<div class="setg"><div class="stack">' + nz + bizC() + teamC() + '</div><div class="stack">' +
          tplC() + cloudC() + acctC() + backupC() + (window.claude ? syncC() : '') + thC() + '</div></div>';
      } catch (e) { return orig.apply(this, arguments); }
    };
  })();
  /* ---- Plan meals: quick start, selectable meal rows, summary side card / bar ---- */
  (function () {
    if (typeof planV !== 'function' || typeof calc !== 'function') return;
    var CHK = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='3.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12l5 5 9-10'/%3E%3C/svg%3E\")";
    var SHARE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/></svg>';
    var st = document.createElement('style');
    st.textContent =
      '.nzpd{display:flex;align-items:center;gap:8px;padding:10px 6px 0;font-size:14px}' +
      '.nzpt{padding:2px 10px;border-radius:999px;font-size:12px;font-weight:700;background:var(--ac);color:var(--gt)}.nzpt.w{background:rgba(214,160,40,.18);color:var(--wn)}' +
      '.nzqs{margin-top:14px;padding:14px 16px;border-radius:22px;background:rgba(214,160,40,.12);border:1px solid rgba(214,160,40,.32)}.nzqs b{font-size:15px}.nzqs .mu{margin-top:2px}.nzqs .row{margin:12px 0 0}.nzqs .row button{flex:1;white-space:nowrap;padding:0 10px}' +
      '.pw .seg{display:flex;padding:4px;border-radius:999px!important;background:var(--cd)!important;border:1.5px solid var(--bd)!important;max-width:100%}' +
      '.pw .seg button{flex:1;justify-content:center;border-radius:999px!important;min-height:40px}' +
      '@media (min-width:860px){.pw .seg{max-width:460px}}' +
      '.tg{display:flex!important;flex-direction:column;gap:10px}.tg .tw{overflow:visible}' +
      'button.tl2{flex-direction:row!important;align-items:center!important;gap:12px!important;min-height:60px;padding:0 16px;border-radius:20px!important;border:1.5px solid var(--bd)}' +
      'button.tl2::before{content:"";width:24px;height:24px;border-radius:50%;border:2px solid var(--mu);box-sizing:border-box;flex:none}' +
      'button.tl2.on::before{border-color:transparent;background:var(--pr) ' + CHK + ' center/14px no-repeat}' +
      'button.tl2 b{flex:1;font-size:15px;font-weight:700}button.tl2 .mu{font-size:15px;font-weight:700;opacity:1}' +
      '.tl2 .tick{display:none}button.tl2.on{border:2px solid var(--pr)!important;box-shadow:none!important}' +
      'button.tl2.add{justify-content:center!important;min-height:56px;border:1.5px dashed var(--bd)!important}button.tl2.add::before{display:none}' +
      '.nzpm{display:block}.nzpa{display:contents}.nzpa .nzsm{display:none}' +
      '.nzpa .pbar b.tt.nzmu{font-size:20px;color:var(--mu)}' +
      '@media (min-width:860px){.nzpm{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:16px;align-items:start}' +
      '.nzpa{display:block;position:sticky;top:16px;margin-top:24px;background:var(--cd);border:1px solid var(--bd);border-radius:22px;padding:18px}' +
      '.nzpa .nzsm{display:block}.nzsm>b{font-size:15px}.nzsm div{display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid var(--bd);font-size:14px}.nzsm div span{color:var(--mu)}' +
      '.nzpa .pbar{position:static;flex-direction:column;align-items:stretch;border:0;background:none;box-shadow:none;padding:14px 0 0}' +
      '.nzpa .pbar .row{flex-direction:column;align-items:stretch}.nzpa .pbar .row button{width:100%}}';
    document.head.appendChild(st);
    var orig = planV;
    planV = function () {
      var h = orig.apply(this, arguments);
      try {
        if (pn.v === 'list' || pn.v === 'week') return h;
        var c = calc(), ready = !!(c.sl || c.dk), applied = pn.st === 'Applied';
        // header: only "All plans" stays; the status moves under the date
        h = h.replace(/<div style="display:flex;gap:8px"><button class="s" onclick="dupPrev\(\)">Copy previous plan<\/button><button class="s" onclick="showWeek\(\)">Weekly menu<\/button>(<button class="s" onclick="showPlans\(\)">All plans<\/button>)<\/div>/, '$1');
        h = h.replace(/(<h1 style="margin:0">Plan meals<\/h1>)<span class="badge[^"]*">[^<]*<\/span>/, '$1');
        // full date + status under the day pills, then the quick-start card
        var dt = new Date(pn.date + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
        var tg = applied ? ['Applied', ''] : pn.st === 'Draft' ? ['Draft', ''] : ready ? ['Not saved', 'w'] : ['Not planned', 'w'];
        var line = '<div class="nzpd"><b>' + esc(dt) + '</b><span class="nzpt ' + tg[1] + '">' + tg[0] + '</span></div>';
        var qs = ready || applied ? '' : '<div class="nzqs"><b>Nothing planned for this day yet</b><div class="mu">Start from a plan you already have.</div><div class="row"><button class="s" onclick="dupPrev()">Copy previous plan</button><button class="s" onclick="showWeek()">Weekly menu</button></div></div>';
        h = h.replace('aria-label="Plan date" onchange="pickD(this.value)"></div>', function (m) { return m + line + qs; });
        // two columns on wide screens: steps on the left, summary on the right
        var a = h.indexOf('<div class="stp"><i>1</i>'), z = h.lastIndexOf('<div class="pbar">');
        if (a > 0 && z > a) {
          var dayS = new Date(pn.date + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
          var sm = '<div class="nzsm"><b>Summary</b><div><span>Day</span><b>' + esc(dayS) + '</b></div><div><span>Salad meal</span><b>' + (c.sl ? esc(c.sl.name) : '—') + '</b></div><div><span>Drink</span><b>' + (c.dk ? esc(c.dk.name) + ' · ' + c.dcs.length : 'None') + '</b></div><div><span>Eligible customers</span><b>' + c.el.length + '</b></div></div>';
          var bar = h.slice(z);
          bar = bar.replace('Apply to customers', 'Apply');
          if (!ready && !applied) bar = bar.replace(/<b class="tt">[^<]*<\/b><div class="mu">No meal<\/div>/, '<b class="tt nzmu">No meal yet</b><div class="mu">Choose a salad meal to continue</div>');
          h = h.slice(0, a) + '<div class="nzpm"><div class="nzpx">' + h.slice(a, z) + '</div><aside class="nzpa">' + sm + bar + '</aside></div>';
        }
        // kitchen: share icon + "WhatsApp" on the button
        h = h.replace(/(<a class="btn s"[^>]*wa\.me[^>]*)>(<svg[\s\S]*?<\/svg>)?Share on WhatsApp/, '$1 aria-label="Share on WhatsApp" title="Share on WhatsApp">' + SHARE + 'WhatsApp');
      } catch (e) { return h; }
      return h;
    };
  })();
  // ---------- Manage salad meals / drinks: delete when off, bigger Save ----------
  (function () {
    var st = document.createElement('style');
    st.textContent = '#md .ib.nzdel{color:#b3261e;background:rgba(179,38,30,.1)}#md .ib.nzdel:hover{background:rgba(179,38,30,.18)}#md .ib[disabled]{opacity:.4}' +
      '#md .nzmsv{width:100%;min-height:56px;font-size:16px;font-weight:800;justify-content:center}';
    document.head.appendChild(st);
    var vis = function (x) { return !x.hide; };
    var om = openMenu;
    openMenu = function (k) {
      var L0 = S.menu[k];
      S.menu[k] = L0.filter(vis);
      try { om.apply(this, arguments); } finally { S.menu[k] = L0; }
      try {
        var m = $('#md'), h = m.innerHTML;
        h = h.replace(/<button class="ib" aria-label="Delete" title="[^"]*"( disabled(?:="")?)? onclick="mDel\('(\w)','([^']+)'\)">/g, function (all, d, kk, id) {
          var x = L0.find(function (y) { return y.id === id; });
          return x && x.off
            ? '<button class="ib nzdel" aria-label="Delete" title="Delete" onclick="mDel(\'' + kk + '\',\'' + id + '\')">'
            : '<button class="ib" aria-label="Delete" title="Switch it off to delete" disabled onclick="mDel(\'' + kk + '\',\'' + id + '\')">';
        });
        h = h.replace('Its price is kept for when it comes back.', 'Its price is kept. Once it is off, you can delete it with the red bin. Old plans keep its name and price.');
        h = h.replace('<div class="row"><button onclick="closeMd()">Done</button></div>', '<div class="row" style="justify-content:stretch"><button class="nzmsv" onclick="closeMd()">Save</button></div>');
        m.innerHTML = h;
      } catch (e) {}
    };
    // delete: only when off. A meal already used in a plan is hidden, not erased, so old plans stay correct.
    var od = mDel;
    mDel = function (k, id) {
      var x = S.menu[k].find(function (y) { return y.id === id; });
      if (!x || !x.off) return;
      var used = Object.values(S.plan).some(function (p) { return p.salad === id || p.drink === id; }) || pn.salad === id || pn.drink === id;
      if (!used) return od(k, id);
      closeMd();
      act((x.name || 'Item') + ' deleted', function () { x.hide = true; });
    };
    // the Settings count ("x in season of y") ignores hidden items
    var tc = teamC;
    teamC = function () {
      var h = tc.apply(this, arguments);
      try {
        var n = [S.menu.s.filter(vis).length, S.menu.d.filter(vis).length], i = 0;
        h = h.replace(/in season of \d+/g, function () { return 'in season of ' + n[i++]; });
      } catch (e) {}
      return h;
    };
  })();
})();
