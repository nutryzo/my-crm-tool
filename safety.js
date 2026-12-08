/* safety.js — two safety nets:
   1. asks "are you sure?" before saving a payment that looks like a typing mistake;
   2. the Kitchen prep card on Plan meals counts the real orders, so a cancelled or deleted order drops/* safety.js — two safety nets:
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
      '.nzrb .sbar{height:12px;border-radius:999px;background:var(--bd);overflow:hidden}.nzrb .sbar i:first-child{background:var(--pr)!important}.nzrb-exp .sbar i:first-child{background:var(--wn)!important}.nzrb .fl{font-size:15px}' +
      '.nzosh{display:flex;align-items:baseline;justify-content:space-between;gap:10px}.nzot3{font-size:13px;font-weight:700;color:var(--mu)}' +
      '.nzo3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:0 0 12px}.nzot2{border:0;border-radius:20px;padding:14px 16px;display:flex;flex-direction:column;gap:2px;box-shadow:none}.nzot2 span{font-size:13px;font-weight:600;color:var(--mu)}.nzot2 b{font-size:28px;line-height:1.1}.nzot2 small{font-size:12px;color:var(--mu)}' +
      '.nzot2.p{background:#FBF1D2}.nzot2.d{background:#DDF3E6}.nzot2.c{background:#E8ECE9}' +
      '.nzosw{margin:0 0 22px}.nzosb{display:flex;gap:3px;height:8px}.nzosb i{display:block;border-radius:2px;min-width:0}.nzosb i:first-child{border-radius:4px 2px 2px 4px}.nzosb i:last-child{border-radius:2px 4px 4px 2px}.nzosb i:only-child{border-radius:4px}.nzosb i[style*="flex:0"]{display:none}.nzosb .p{background:#E0A100}.nzosb .d{background:var(--pr)}.nzosb .c{background:#C4C9C6}' +
      '@media (max-width:559px){.nzo3{gap:8px}.nzot2{padding:12px}.nzot2 b{font-size:24px}.nzot2 small{display:none}.nzosh{flex-direction:column;gap:0}}' +
      '.nzrr{display:flex;gap:12px;align-items:center;flex-wrap:wrap;justify-content:flex-end}.nzrr .nzrf{margin:0;order:-1}.nzrr .nzrf button.pt{width:210px}' +
      '' +
      '.nzrc2>div{display:flex;flex-direction:column}.nzrc2>div>.card{flex:1}.nzot{float:right;font-size:12px;font-weight:700;color:var(--wn);text-transform:none;letter-spacing:0}' +
      '@media (min-width:900px){.g4.nzrp{grid-template-columns:repeat(4,minmax(0,1fr))}.nzrp .stat.t3{grid-column:auto;order:1}.nzrp .stat.t4{order:2}.nzrp .stat.t2{order:3}.nzrp .stat.t1{order:4}}' +
      '@media (max-width:559px){.ph.nzrh{flex-direction:column;align-items:stretch;gap:10px}.ph.nzrh>div{width:100%;flex:none}.nzrr{flex-direction:column;align-items:stretch;gap:10px}.nzrr .nzrf{order:0}.nzrr .nzrf button.pt,.nzrr .nzrf .pop{width:100%}}' +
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
      '.nzbulk .nzbi2 svg{display:none}.nzbulk .w{background:#fff;color:#141414;border:0}.nzbulk .g{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.5)}' +
      '.nzpph{display:inline-flex}' +
      '.nzt .tag{white-space:nowrap}.nzpin{display:none}.nzbulk b,.nzbulk span{white-space:nowrap}.nzbulk button{padding:0 12px!important}' +
      '.nzhd .nzar,.nzhd .nzpy{font-size:12px}' +
      /* phone */
      '@media (max-width:559px){' +
      '.nzhd{display:none}' +
      '.nzbar .pw:first-of-type,.nzbar .pw#nzf{flex:1}.nzbar .pw#nzf .pt{width:100%}.nzsl{display:none!important}.nzdl{width:42px!important;height:42px!important;flex:none}.nzbar .pw .pt{min-width:0}' +
      '.nzrow{grid-template-columns:1fr auto 28px;grid-template-areas:"n du ac" "n st ac";gap:4px 12px;padding:10px 14px;min-height:76px}' +
      '.nzcard.nzsel .nzrow{grid-template-columns:28px 1fr auto 28px;grid-template-areas:"k n du ac" "k n st ac"}' +
      '.nzk{grid-area:k}.nzn{grid-area:n}.nzdu{grid-area:du;justify-self:end;align-self:end}.nzdu.z{display:none}.nzst{grid-area:st;justify-self:end;align-self:start}.nzac{grid-area:ac}' +
      '.nzdu.z+.nzst{align-self:center;grid-row:1 / span 2}' +
      '.nzcard.nzsel .nzk{display:flex}.nzcard.nzsel .nzac{display:none}' +
      '.nzpl,.nzar,.nzpy,.nzac .nzc,.nzco{display:none!important}' +
      '.nzs2{display:block}' +
      '.nzbulk{position:fixed;left:12px;right:12px;bottom:92px;z-index:40;box-shadow:0 12px 30px rgba(2,44,34,.35);margin:0;border-radius:20px;gap:6px;padding:10px 12px}.nzbulk button{padding:0 11px!important;font-size:12.5px}.nzbulk .w svg{display:none}.nzbulk .nzbi2 span{display:none}.nzbulk .nzbi2 svg{display:block}.nzbulk .nzbi2{width:40px;min-height:40px;padding:0!important;display:inline-flex;align-items:center;justify-content:center;flex:none}' +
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
          '<button class="g nzbi2" aria-label="Download selected customers" onclick="nzPdf()"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg><span>Download</span></button>' +
          '<button class="g nzbi2" aria-label="Clear selection" onclick="nzClr()"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg><span>Clear</span></button></div>';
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
        '<button class="ib nzdl" style="border:1.5px solid var(--bd);border-radius:50%;width:44px;height:44px" aria-label="Download customers" title="Download customers as PDF" onclick="nzPdf()"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg></button></div>' +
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
      var out = [['Name', 'Phone', 'Area', 'Payment', 'Plan starts', 'Plan ends', 'Due (Rs)', 'Status', 'Orders delivered', 'Orders pending', 'Orders cancelled', 'Last delivered', 'Next delivery', 'Skip days'].join(',')];
      nzPick().list.forEach(function (c) {
        var e = planEnd(c);
        var os = S.o.filter(function (o) { return o.cid === c.id; });
        out.push([c.name, c.phone, c.area, c.pay, c.sdate || '', e || '', cst(c).due || 0, status(c)[1], os.filter(function (o) { return o.status === 'Delivered'; }).length, os.filter(open).length, os.filter(function (o) { return o.status === 'Rejected'; }).length, os.filter(function (o) { return o.status === 'Delivered'; }).map(function (o) { return o.date; }).sort().pop() || '', os.filter(open).map(function (o) { return o.date; }).sort()[0] || '', Array.from(new Set(c.hol || [])).sort().join(' ')].map(q).join(','));
      });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + out.join('\n')], { type: 'text/csv;charset=utf-8' }));
      a.download = 'nutryzo-customers.csv';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      toast('Customers file downloaded.');
    };

    /* ---- Customers PDF: picks the selected customers (or the whole view), shows a preview, then saves a branded PDF ---- */
    function nzPick() {
      var ids = Object.keys(sel);
      if (!ids.length) return { list: lastL.map(function (x) { return x.c; }), sel: false };
      var seen = {}, out = [];
      lastL.forEach(function (x) { if (sel[x.c.id]) { out.push(x.c); seen[x.c.id] = 1; } });
      S.c.forEach(function (c) { if (sel[c.id] && !seen[c.id]) out.push(c); });
      return { list: out, sel: true };
    }
    function nzPlain(h) { var d = document.createElement('div'); d.innerHTML = h; return (d.textContent || '').replace(/\s+/g, ' ').trim(); }
    function nzRows(list) {
      return list.map(function (c, i) {
        var due = cst(c).due || 0, st = '';
        try { st = String(status(c)[1] || ''); } catch (e) {}
        var os = S.o.filter(function (o) { return o.cid === c.id; }), hol = Array.from(new Set((c.hol || []).filter(Boolean))).sort();
        var dl = os.filter(function (o) { return o.status === 'Delivered'; }).map(function (o) { return o.date; }).sort(), nx = os.filter(open).map(function (o) { return o.date; }).sort();
        return { last: dl.length ? dl[dl.length - 1] : '', next: nx.length ? nx[0] : '', ps: c.sdate || '', pe: planEnd(c) || '', od: os.filter(function (o) { return o.status === 'Delivered'; }).length, op: os.filter(open).length, oc: os.filter(function (o) { return o.status === 'Rejected'; }).length, hol: hol, n: i + 1, name: c.name || '', phone: c.phone || '', area: c.area || '', plan: nzPlain(planCell(c)).replace(/^No fixed plan$/, 'No fixed plan'), pay: c.pay || '', due: due, st: st };
      });
    }
    function nzStC(t) {
      t = t.toLowerCase();
      if (/active|paid/.test(t)) return '#1F7A58';
      if (/trial/.test(t)) return '#3B5BDB';
      if (/end|skip|due|pause/.test(t)) return '#C2410C';
      return '#5B6B63';
    }
    var NZ_BRAND = 'data:image/jpeg;base64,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';
    function nzDraw(list, isSel) {
      var fam = (getComputedStyle(document.body).fontFamily || 'sans-serif');
      var W = 1240, H = 1754, M = 80, RH = 76, SH = 90, BH = RH + SH, brand = (typeof bizN === 'function' ? bizN() : 'Nutryzo'), B = S.biz || {};
      var rows = nzRows(list), tot = rows.reduce(function (a, r) { return a + r.due; }, 0), owing = rows.filter(function (r) { return r.due > 0; }).length;
      var logo = null, brandImg = null;
      function ld(u) { return new Promise(function (res) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = function () { res(null); }; im.src = u; }); }
      var logoP = Promise.all([B.logo ? ld(B.logo) : null, ld(NZ_BRAND)]);
      var fl = document.fonts ? Promise.all([document.fonts.load('400 24px ' + fam), document.fonts.load('600 24px ' + fam), document.fonts.load('700 24px ' + fam)]).catch(function () {}) : Promise.resolve();
      return Promise.all([logoP, fl]).then(function (r) {
        brandImg = r[0][1]; logo = r[0][0] || brandImg;
        var firstCap = Math.floor((H - 110 - 410) / BH), nextCap = Math.floor((H - 110 - 250) / BH);
        var pages = [], i = 0;
        pages.push(rows.slice(0, firstCap)); i = firstCap;
        while (i < rows.length) { pages.push(rows.slice(i, i + nextCap)); i += nextCap; }
        var when = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + ', ' + new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
        var cols = [['#', 50, 'l'], ['Name', 270, 'l'], ['Area', 160, 'l'], ['Plan', 170, 'l'], ['Payment', 110, 'l'], ['Due', 120, 'r'], ['Status', 200, 'l']];
        function F(w, px) { return w + ' ' + px + 'px ' + fam; }
        function rr(x, c, a, y, w, h, rad, fill) { x.beginPath(); x.moveTo(a + rad, y); x.arcTo(a + w, y, a + w, y + h, rad); x.arcTo(a + w, y + h, a, y + h, rad); x.arcTo(a, y + h, a, y, rad); x.arcTo(a, y, a + w, y, rad); x.closePath(); x.fillStyle = fill; x.fill(); }
        function fit(x, t, w) { t = String(t); if (x.measureText(t).width <= w) return t; while (t.length > 1 && x.measureText(t + '…').width > w) t = t.slice(0, -1); return t + '…'; }
        function mark(x, cx, cy, sz, wm) {
          if (logo) { x.save(); x.beginPath(); x.arc(cx, cy, sz / 2, 0, 6.2832); x.clip(); x.drawImage(logo, cx - sz / 2, cy - sz / 2, sz, sz); x.restore(); }
          else { rr(x, 0, cx - sz / 2, cy - sz / 2, sz, sz, sz * .28, '#1F9D55'); x.fillStyle = wm ? '#1F7A58' : '#fff'; if (wm) x.globalAlpha = x.globalAlpha * 2.2; x.font = F(700, Math.round(sz * .55)); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText((brand[0] || 'N').toUpperCase(), cx, cy + 2); x.textAlign = 'left'; }
        }
        return pages.map(function (items, pi) {
          var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
          var x = cv.getContext('2d');
          x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.textBaseline = 'alphabetic';
          // brand watermark: small "Nutryzo" pattern behind everything, then the brand logo faint in the middle
          x.save(); x.globalAlpha = .075; x.fillStyle = '#1F7A58'; x.font = F(700, 30); x.translate(W / 2, H / 2); x.rotate(-0.52);
          for (var gy = -1500, ri = 0; gy < 1500; gy += 118, ri++) for (var gx = -1500; gx < 1500; gx += 250) { x.fillText(brand, gx + (ri % 2 ? 125 : 0), gy); }
          x.restore();
          if (brandImg) { x.save(); x.globalCompositeOperation = 'multiply'; x.globalAlpha = .13; x.drawImage(brandImg, W / 2 - 340, H / 2 - 340, 680, 680); x.restore(); }
          var y;
          if (pi === 0) {
            mark(x, M + 36, 120, 72);
            x.fillStyle = '#10231B'; x.font = F(700, 40); x.fillText(brand, M + 90, 112);
            x.fillStyle = '#5B6B63'; x.font = F(400, 22); x.fillText([B.phone, B.addr].filter(Boolean).join('  ·  ') || 'Healthy breakfast delivery', M + 90, 146);
            x.textAlign = 'right'; x.fillStyle = '#10231B'; x.font = F(700, 30); x.fillText('Customer list', W - M, 108);
            x.fillStyle = '#5B6B63'; x.font = F(400, 21); x.fillText(isSel ? 'Selected customers' : 'Customers in current view', W - M, 138); x.fillStyle = '#10231B'; x.font = F(600, 22); x.fillText(when, W - M, 170); x.textAlign = 'left';
            x.fillStyle = '#D9E6DE'; x.fillRect(M, 196, W - 2 * M, 2);
            var nDel = rows.reduce(function (a, r) { return a + r.od; }, 0), nSk = rows.reduce(function (a, r) { return a + r.hol.length; }, 0);
            var bx = [['Customers', String(rows.length), '#EAF4EE', '#1F7A58'], ['Total due', '₹' + tot.toLocaleString('en-IN'), '#FBF1D2', '#8A5A06'], ['Orders delivered', String(nDel), '#E3EFFB', '#1F4F86'], ['Skip days', String(nSk), '#EEE6F5', '#5B3F8C']], bw = (W - 2 * M - 60) / 4;
            bx.forEach(function (b, k) { var bxx = M + k * (bw + 20); rr(x, 0, bxx, 224, bw, 96, 18, b[2]); x.fillStyle = b[3]; x.font = F(400, 21); x.fillText(b[0], bxx + 24, 258); x.font = F(700, 34); x.fillText(b[1], bxx + 24, 300); });
            y = 346;
          } else {
            mark(x, M + 22, 100, 44); x.fillStyle = '#10231B'; x.font = F(700, 28); x.fillText(brand, M + 60, 110);
            x.textAlign = 'right'; x.fillStyle = '#5B6B63'; x.font = F(400, 21); x.fillText('Customer list', W - M, 108); x.textAlign = 'left';
            x.fillStyle = '#D9E6DE'; x.fillRect(M, 134, W - 2 * M, 2);
            y = 170;
          }
          // table head
          rr(x, 0, M, y, W - 2 * M, 54, 12, '#EAF4EE');
          var cx = M + 16;
          x.fillStyle = '#2D4A3C'; x.font = F(600, 20);
          cols.forEach(function (c) { x.textAlign = c[2] === 'r' ? 'right' : 'left'; x.fillText(c[0], c[2] === 'r' ? cx + c[1] - 24 : cx, y + 35); cx += c[1]; });
          x.textAlign = 'left';
          var ry = y + 54;
          items.forEach(function (r) {
            var cy = ry + 48, cx2 = M + 16;
            x.fillStyle = '#7A8A82'; x.font = F(400, 20); x.fillText(String(r.n), cx2, cy);
            cx2 += cols[0][1];
            x.fillStyle = '#10231B'; x.font = F(600, 24); x.fillText(fit(x, r.name, cols[1][1] - 20), cx2, ry + 36);
            x.fillStyle = '#5B6B63'; x.font = F(400, 19); x.fillText(r.phone || 'No phone', cx2, ry + 62);
            cx2 += cols[1][1];
            x.fillStyle = '#10231B'; x.font = F(400, 22); x.fillText(fit(x, r.area || '—', cols[2][1] - 16), cx2, cy); cx2 += cols[2][1];
            var pdt = function (d) { return d ? new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''; };
            if (r.ps || r.pe) {
              x.fillText(fit(x, r.plan || '—', cols[3][1] - 16), cx2, ry + 36);
              x.fillStyle = '#5B6B63'; x.font = F(400, 18); x.fillText(fit(x, (r.ps ? pdt(r.ps) : '') + (r.ps && r.pe ? ' – ' : r.pe ? 'Ends ' : '') + pdt(r.pe), cols[3][1] - 10), cx2, ry + 62);
              x.fillStyle = '#10231B'; x.font = F(400, 22);
            } else x.fillText(fit(x, r.plan || '—', cols[3][1] - 16), cx2, cy);
            cx2 += cols[3][1];
            x.fillText(fit(x, r.pay || '—', cols[4][1] - 12), cx2, cy); cx2 += cols[4][1];
            x.textAlign = 'right'; x.font = F(700, 23); x.fillStyle = r.due > 0 ? '#C0392B' : '#10231B'; x.fillText('₹' + r.due.toLocaleString('en-IN'), cx2 + cols[5][1] - 24, cy); x.textAlign = 'left'; cx2 += cols[5][1];
            var sc = nzStC(r.st); x.fillStyle = sc; x.beginPath(); x.arc(cx2 + 8, cy - 7, 7, 0, 6.2832); x.fill();
            x.fillStyle = '#10231B'; x.font = F(400, 20); x.fillText(fit(x, r.st || '—', cols[6][1] - 30), cx2 + 24, cy);
            var sy = ry + RH + 14, sx = M + 16 + cols[0][1];
            x.fillStyle = '#5B6B63'; x.font = F(600, 18); x.fillText('Orders', sx, sy + 6);
            var px = sx + 74;
            function pill(t, bg, fg) { x.font = F(600, 18); var w = x.measureText(t).width + 26; rr(x, 0, px, sy - 16, w, 32, 16, bg); x.fillStyle = fg; x.fillText(t, px + 13, sy + 6); px += w + 10; }
            if (r.od + r.op + r.oc === 0) { x.fillStyle = '#7A8A82'; x.font = F(400, 18); x.fillText('No orders yet', px, sy + 6); }
            else { pill(r.od + ' delivered', '#D6EDE3', '#1F7A58'); pill(r.op + ' pending', r.op ? '#FBF1D2' : '#EEF1EF', r.op ? '#8A5A06' : '#6B7A72'); if (r.oc) pill(r.oc + ' cancelled', '#F9DEDC', '#B03A2E'); }
            var fd = function (d) { return d ? new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'None'; };
            var dx = 600;
            function lv(lab, val, on) { x.font = F(600, 18); x.fillStyle = '#5B6B63'; x.fillText(lab, dx, sy + 6); dx += x.measureText(lab).width + 10; x.font = F(400, 18); x.fillStyle = on ? '#10231B' : '#7A8A82'; x.fillText(val, dx, sy + 6); dx += x.measureText(val).width + 34; }
            lv('Last delivered', fd(r.last), r.last); lv('Next delivery', fd(r.next), r.next);
            sy += 40; var kx = sx; x.fillStyle = '#5B6B63'; x.font = F(600, 18); x.fillText('Skip days', kx, sy + 6);
            x.font = F(400, 18); x.fillStyle = r.hol.length ? '#10231B' : '#7A8A82';
            var fmt = function (d) { return new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
            var room = W - M - 16 - (kx + 100), txt, cnt = r.hol.length + (r.hol.length === 1 ? ' day' : ' days') + ' · ';
            if (!r.hol.length) txt = 'None';
            else { var k2 = r.hol.length; txt = cnt + r.hol.map(fmt).join(', '); while (k2 > 1 && x.measureText(txt).width > room) { k2--; txt = cnt + r.hol.slice(0, k2).map(fmt).join(', ') + ' +' + (r.hol.length - k2) + ' more'; } txt = fit(x, txt, room); }
            x.fillText(txt, kx + 100, sy + 6);
            ry += BH; x.fillStyle = '#E3ECE6'; x.fillRect(M, ry - 1, W - 2 * M, 1.5);
          });
          // footer
          x.fillStyle = '#D9E6DE'; x.fillRect(M, H - 96, W - 2 * M, 2);
          x.fillStyle = '#5B6B63'; x.font = F(400, 19); x.fillText(brand + '  ·  Customer list  ·  ' + rows.length + (rows.length === 1 ? ' customer' : ' customers') + '  ·  Generated ' + when, M, H - 58);
          x.textAlign = 'right'; x.fillText('Page ' + (pi + 1) + ' of ' + pages.length, W - M, H - 58); x.textAlign = 'left';
          return cv;
        });
      });
    }
    /* ---- One-customer statement: customer + business details, every meal with paid / outstanding, and a conclusion ---- */
    function nzYmd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    function nzRange(per, fr, to) {
      var T = today(), t = new Date(T + 'T00:00:00'), a = '', b = T, d;
      if (per === 'month') a = nzYmd(new Date(t.getFullYear(), t.getMonth(), 1));
      else if (per === 'last') { a = nzYmd(new Date(t.getFullYear(), t.getMonth() - 1, 1)); b = nzYmd(new Date(t.getFullYear(), t.getMonth(), 0)); }
      else if (per === '3m') { d = new Date(t); d.setMonth(d.getMonth() - 3); a = nzYmd(d); }
      else if (per === 'custom') { a = fr || T; b = to || T; }
      else { a = '0000-00-00'; b = '9999-12-31'; }
      return { a: a, b: b };
    }
    function nzFd(d) { return d ? new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; }
    function nzRs(n) { return '₹' + (Number(n) || 0).toLocaleString('en-IN'); }
    function nzSD(c, per, fr, to) {
      var R = nzRange(per, fr, to);
      var os = S.o.filter(function (o) { return o.cid === c.id && o.status !== 'Rejected'; }).sort(function (x, y) { return String(x.date).localeCompare(String(y.date)) || String(x.id).localeCompare(String(y.id)); });
      var pool = S.t.filter(function (t) { return t.cid === c.id && t.type === 'Income'; }).reduce(function (a, t) { return a + (Number(t.amt) || 0); }, 0), pa = {}, totOut = 0;
      os.forEach(function (o) { if (o.status === 'Delivered') { var a = Math.min(pool, Number(o.amt) || 0); pa[o.id] = a; pool -= a; totOut += (Number(o.amt) || 0) - a; } });
      var inR = function (d) { return d && d >= R.a && d <= R.b; }, rows = [], od = {};
      os.forEach(function (o) {
        od[o.date] = 1;
        if (!inR(o.date)) return;
        var del = o.status === 'Delivered', amt = Number(o.amt) || 0, p = del ? (pa[o.id] || 0) : 0;
        rows.push({ date: o.date, name: o.items || '—', st: del ? 'Delivered' : 'Pending', paid: p, out: del ? amt - p : 0, del: del, amt: del ? amt : 0 });
      });
      Array.from(new Set((c.hol || []).filter(Boolean))).forEach(function (d) { if (inR(d) && !od[d]) rows.push({ date: d, name: 'No meal', st: 'Skipped', paid: 0, out: 0, del: false, amt: 0, skip: true }); });
      rows.sort(function (x, y) { return String(x.date).localeCompare(String(y.date)); });
      rows.forEach(function (r, i) { r.n = i + 1; });
      var sum = function (k) { return rows.reduce(function (a, r) { return a + (r[k] || 0); }, 0); };
      var dl = rows.filter(function (r) { return r.del; }), a0 = per === 'all' ? (rows[0] && rows[0].date) : R.a, b0 = per === 'all' ? (rows.length && rows[rows.length - 1].date) : R.b;
      var outP = sum('out');
      return {
        rows: rows, nDel: dl.length, nSkip: rows.filter(function (r) { return r.skip; }).length, nPend: rows.filter(function (r) { return r.st === 'Pending'; }).length,
        amt: sum('amt'), paid: sum('paid'), out: outP, bal: totOut, other: Math.max(0, totOut - outP), adv: pool > 0 ? pool : 0,
        dFirst: dl.length ? dl[0].date : '', dLast: dl.length ? dl[dl.length - 1].date : '',
        label: a0 && b0 ? nzFd(a0) + ' to ' + nzFd(b0) : 'No meals yet'
      };
    }
    function nzDrawStmt(c, D) {
      var fam = (getComputedStyle(document.body).fontFamily || 'sans-serif');
      var W = 1240, H = 1754, M = 80, RH = 56, brand = (typeof bizN === 'function' ? bizN() : 'Nutryzo'), B = S.biz || {};
      var logo = null, brandImg = null;
      function ld(u) { return new Promise(function (res) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = function () { res(null); }; im.src = u; }); }
      var logoP = Promise.all([B.logo ? ld(B.logo) : null, ld(NZ_BRAND)]);
      var fl = document.fonts ? Promise.all([document.fonts.load('400 24px ' + fam), document.fonts.load('600 24px ' + fam), document.fonts.load('700 24px ' + fam)]).catch(function () {}) : Promise.resolve();
      return Promise.all([logoP, fl]).then(function (r) {
        brandImg = r[0][1]; logo = r[0][0] || brandImg;
        var rows = D.rows, cols = [['S.No', 70, 'l'], ['Name', 270, 'l'], ['Date', 170, 'l'], ['Meal', 130, 'l'], ['Delivered', 160, 'l'], ['Paid', 130, 'r'], ['Outstanding', 150, 'r']];
        var firstCap = Math.floor((1640 - 612) / RH), nextCap = Math.floor((1640 - 224) / RH);
        var pages = [rows.slice(0, firstCap)], i = firstCap;
        while (i < rows.length) { pages.push(rows.slice(i, i + nextCap)); i += nextCap; }
        var lp = pages[pages.length - 1], ls = pages.length === 1 ? 612 : 224;
        if (ls + lp.length * RH + 60 + 36 + 400 > 1640) pages.push([]);
        var when = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + ', ' + new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
        var addr = String(c.addr || '').trim(), pin = String(c.pin || '').trim() || ((addr.match(/\b\d{6}\b/) || [''])[0]);
        function F(w, px) { return w + ' ' + px + 'px ' + fam; }
        function rr(x, a, y, w, h, rad, fill, stroke, lw) { x.beginPath(); x.moveTo(a + rad, y); x.arcTo(a + w, y, a + w, y + h, rad); x.arcTo(a + w, y + h, a, y + h, rad); x.arcTo(a, y + h, a, y, rad); x.arcTo(a, y, a + w, y, rad); x.closePath(); if (fill) { x.fillStyle = fill; x.fill(); } if (stroke) { x.strokeStyle = stroke; x.lineWidth = lw || 2; x.stroke(); } }
        function fit(x, t, w) { t = String(t); if (x.measureText(t).width <= w) return t; while (t.length > 1 && x.measureText(t + '…').width > w) t = t.slice(0, -1); return t + '…'; }
        function wrap(x, t, w, maxL) {
          var words = String(t).split(/\s+/), lines = [], cur = '';
          words.forEach(function (wd) { var tt = cur ? cur + ' ' + wd : wd; if (x.measureText(tt).width > w && cur) { lines.push(cur); cur = wd; } else cur = tt; });
          if (cur) lines.push(cur);
          if (maxL && lines.length > maxL) { lines = lines.slice(0, maxL); lines[maxL - 1] = fit(x, lines[maxL - 1] + '…', w); }
          return lines;
        }
        function mark(x, cx, cy, sz) {
          if (logo) { x.save(); x.beginPath(); x.arc(cx, cy, sz / 2, 0, 6.2832); x.clip(); x.drawImage(logo, cx - sz / 2, cy - sz / 2, sz, sz); x.restore(); }
          else { rr(x, cx - sz / 2, cy - sz / 2, sz, sz, sz * .28, '#1F9D55'); x.fillStyle = '#fff'; x.font = F(700, Math.round(sz * .55)); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText((brand[0] || 'N').toUpperCase(), cx, cy + 2); x.textAlign = 'left'; x.textBaseline = 'alphabetic'; }
        }
        var first = String(c.name || '').trim().split(/\s+/)[0] || 'customer';
        var skp = D.nSkip + D.nPend, parts = [];
        if (D.nSkip) parts.push(D.nSkip + (D.nSkip === 1 ? ' skipped day' : ' skipped days'));
        if (D.nPend) parts.push(D.nPend + (D.nPend === 1 ? ' pending meal' : ' pending meals'));
        var para = 'Dear ' + first + ', thank you for being a valued part of ' + brand + '.' +
          (D.nDel ? ' You had ' + D.nDel + (D.nDel === 1 ? ' meal' : ' meals') + ' delivered between ' + nzFd(D.dFirst) + ' and ' + nzFd(D.dLast) + '.' : ' There are no delivered meals in this period.') +
          (skp ? ' The ' + parts.join(' and ') + (skp === 1 ? ' is' : ' are') + ' not charged.' : '') +
          (D.bal > 0 ? ' We would be grateful if you could settle the balance at your convenience.' : ' Your account is fully settled. Thank you!');
        return pages.map(function (items, pi) {
          var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
          var x = cv.getContext('2d'), isLast = pi === pages.length - 1;
          x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.textBaseline = 'alphabetic';
          x.save(); x.globalAlpha = .075; x.fillStyle = '#1F7A58'; x.font = F(700, 30); x.translate(W / 2, H / 2); x.rotate(-0.52);
          for (var gy = -1500, ri = 0; gy < 1500; gy += 118, ri++) for (var gx = -1500; gx < 1500; gx += 250) { x.fillText(brand, gx + (ri % 2 ? 125 : 0), gy); }
          x.restore();
          if (brandImg) { x.save(); x.globalCompositeOperation = 'multiply'; x.globalAlpha = .13; x.drawImage(brandImg, W / 2 - 340, H / 2 - 340, 680, 680); x.restore(); }
          var y;
          if (pi === 0) {
            var lx = M, lw = W / 2 - 30 - M, vx = lx + 130, ly = 96;
            x.fillStyle = '#1B6B45'; x.font = F(600, 21); x.fillText('Customer details', lx, ly);
            x.fillStyle = '#10231B'; x.font = F(700, 40); x.fillText(fit(x, c.name || '', lw), lx, ly + 52);
            var yy = 180;
            function line(x0, lab, val, vw, maxL) {
              x.font = F(400, 21); x.fillStyle = '#5B6B63'; x.fillText(lab, x0, yy);
              x.fillStyle = '#10231B'; var L = wrap(x, val || '—', vw, maxL || 1);
              L.forEach(function (t, k) { x.fillText(t, x0 + 130, yy + k * 28); });
              yy += 36 + (L.length - 1) * 28;
            }
            line(lx, 'Phone', c.phone || '—', lw - 130, 1); line(lx, 'Address', addr || '—', lw - 130, 2); line(lx, 'Pincode', pin || '—', lw - 130, 1);
            var rx = W / 2 + 40, rw = W - M - rx;
            x.fillStyle = '#D9E6DE'; x.fillRect(W / 2 + 10, 70, 2, 280);
            mark(x, rx + 32, 100, 64);
            x.fillStyle = '#10231B'; x.font = F(700, 40); x.fillText(fit(x, brand, rw - 84), rx + 84, 114);
            yy = 180;
            line(rx, 'Phone', B.phone || '—', rw - 130, 1);
            if (B.addr) line(rx, 'Address', B.addr, rw - 130, 2);
            if (B.email) line(rx, 'Email', B.email, rw - 130, 1);
            if (B.ig) line(rx, 'Instagram', B.ig, rw - 130, 1);
            x.fillStyle = '#D9E6DE'; x.fillRect(M, 372, W - 2 * M, 2);
            x.fillStyle = '#10231B'; x.font = F(600, 30); x.fillText('Meal statement', M, 418);
            x.textAlign = 'right'; x.fillStyle = '#5B6B63'; x.font = F(400, 21); x.fillText(D.label + '  ·  Generated ' + when, W - M, 416); x.textAlign = 'left';
            var bx = [['Delivered', String(D.nDel), '#E4F1E9', '#1B6B45'], ['Skipped days', String(D.nSkip), '#ECE5F5', '#5B3F86'], ['Paid', nzRs(D.paid), '#E1EDF9', '#25557F'], ['Outstanding', nzRs(D.out), '#FBE7E3', '#9A2A1E']], bw = (W - 2 * M - 60) / 4;
            bx.forEach(function (b, k) { var bxx = M + k * (bw + 20); rr(x, bxx, 440, bw, 96, 18, b[2]); x.fillStyle = b[3]; x.font = F(400, 21); x.fillText(b[0], bxx + 24, 474); x.font = F(700, 34); x.fillText(b[1], bxx + 24, 516); });
            y = 558;
          } else {
            mark(x, M + 22, 100, 44); x.fillStyle = '#10231B'; x.font = F(700, 28); x.fillText(brand, M + 60, 110);
            x.textAlign = 'right'; x.fillStyle = '#10231B'; x.font = F(600, 24); x.fillText(c.name || '', W - M, 98); x.fillStyle = '#5B6B63'; x.font = F(400, 20); x.fillText('Meal statement, continued', W - M, 126); x.textAlign = 'left';
            x.fillStyle = '#D9E6DE'; x.fillRect(M, 144, W - 2 * M, 2);
            y = 170;
          }
          var ry = y;
          if (items.length || pi === 0) {
            rr(x, M, y, W - 2 * M, 54, 12, '#E4F1E9');
            var cx = M + 16; x.fillStyle = '#1B4D38'; x.font = F(600, 20);
            cols.forEach(function (cc) { x.textAlign = cc[2] === 'r' ? 'right' : 'left'; x.fillText(cc[0], cc[2] === 'r' ? cx + cc[1] - 24 : cx, y + 35); cx += cc[1]; });
            x.textAlign = 'left'; ry = y + 54;
          }
          if (pi === 0 && !rows.length) { x.fillStyle = '#5B6B63'; x.font = F(400, 22); x.fillText('No meals in this period.', M + 16, ry + 40); ry += RH; }
          items.forEach(function (r) {
            var cy = ry + 36, c2 = M + 16;
            x.fillStyle = '#7A8A82'; x.font = F(400, 20); x.fillText(String(r.n), c2, cy); c2 += cols[0][1];
            x.fillStyle = r.skip ? '#7A8A82' : '#10231B'; x.font = F(400, 22); x.fillText(fit(x, r.name, cols[1][1] - 20), c2, cy); c2 += cols[1][1];
            x.fillStyle = '#10231B'; x.fillText(nzFd(r.date), c2, cy); c2 += cols[2][1];
            x.fillText('Breakfast', c2, cy); c2 += cols[3][1];
            var pc = r.skip ? ['#ECE5F5', '#5B3F86'] : r.del ? ['#E4F1E9', '#1B6B45'] : ['#FBEFCF', '#7A5000'];
            x.font = F(600, 19); var pw = x.measureText(r.st).width + 28; rr(x, c2, ry + 11, pw, 34, 17, pc[0]); x.fillStyle = pc[1]; x.fillText(r.st, c2 + 14, cy - 1); c2 += cols[4][1];
            x.textAlign = 'right'; x.font = F(600, 22);
            x.fillStyle = r.paid > 0 ? '#1B6B45' : '#7A8A82'; x.fillText(r.paid > 0 ? nzRs(r.paid) : '—', c2 + cols[5][1] - 24, cy); c2 += cols[5][1];
            x.fillStyle = r.out > 0 ? '#9A2A1E' : '#7A8A82'; x.fillText(r.out > 0 ? nzRs(r.out) : '—', c2 + cols[6][1] - 24, cy); x.textAlign = 'left';
            ry += RH; x.fillStyle = '#E6EDE8'; x.fillRect(M, ry - 1, W - 2 * M, 1.5);
          });
          if (isLast) {
            if (rows.length) {
              ry += 8; rr(x, M, ry, W - 2 * M, 60, 12, '#F1F6F3');
              var c3 = M + 16 + cols[0][1]; x.fillStyle = '#10231B'; x.font = F(700, 22); x.fillText('Total', c3, ry + 38);
              c3 += cols[1][1] + cols[2][1] + cols[3][1]; x.fillText(D.nDel + ' delivered', c3, ry + 38); c3 += cols[4][1];
              x.textAlign = 'right'; x.fillStyle = '#1B6B45'; x.fillText(nzRs(D.paid), c3 + cols[5][1] - 24, ry + 38); c3 += cols[5][1]; x.fillStyle = '#9A2A1E'; x.fillText(nzRs(D.out), c3 + cols[6][1] - 24, ry + 38); x.textAlign = 'left';
              ry += 60;
            }
            ry += 36;
            var rw2 = 360, lw2 = W - 2 * M - 40 - rw2 - 36;
            x.font = F(400, 22); var PL = wrap(x, para, lw2 - 8, 7);
            var lines = [['Meals delivered (' + D.nDel + ')', nzRs(D.amt), '#10231B'], ['Paid', nzRs(D.paid), '#1B6B45'], ['Outstanding', nzRs(D.out), '#9A2A1E']];
            if (D.other > 0) lines.push(['Unpaid on other dates', nzRs(D.other), '#9A2A1E']);
            if (D.adv > 0) lines.push(['Advance with us', nzRs(D.adv), '#1B6B45']);
            var hh = 28 + 36 + PL.length * 32 + 14 + lines.length * 34 + 24;
            if (hh < 270) hh = 270;
            rr(x, M, ry, W - 2 * M, hh, 22, 'rgba(255,255,255,.88)', '#1B6B45', 3);
            var ix = M + 28, iy = ry + 28 + 24;
            x.fillStyle = '#1B4D38'; x.font = F(700, 28); x.fillText('Conclusion', ix, iy);
            x.font = F(400, 22); x.fillStyle = '#10231B'; iy += 14;
            PL.forEach(function (t) { iy += 32; x.fillText(t, ix, iy); });
            iy += 14;
            lines.forEach(function (l) { iy += 34; x.font = F(400, 22); x.fillStyle = '#5B6B63'; x.fillText(l[0], ix, iy); x.textAlign = 'right'; x.font = F(600, 22); x.fillStyle = l[2]; x.fillText(l[1], ix + lw2 - 8, iy); x.textAlign = 'left'; });
            var bx2 = W - M - 20 - rw2; rr(x, bx2, ry + 20, rw2, hh - 40, 18, '#FBE7E3');
            x.fillStyle = '#9A2A1E'; x.font = F(400, 22); x.fillText('Balance due', bx2 + 28, ry + hh / 2 - 22);
            x.font = F(700, 56); x.fillText(nzRs(D.bal), bx2 + 28, ry + hh / 2 + 36);
            x.fillStyle = '#7A2A20'; x.font = F(400, 20); x.fillText('With thanks, Team ' + brand.replace(/^team\s+/i, ''), bx2 + 28, ry + hh / 2 + 76);
          }
          x.fillStyle = '#D9E6DE'; x.fillRect(M, H - 96, W - 2 * M, 2);
          x.fillStyle = '#5B6B63'; x.font = F(400, 19); x.fillText(brand + '  ·  Meal statement  ·  ' + (c.name || '') + '  ·  Generated ' + when, M, H - 58);
          x.textAlign = 'right'; x.fillText('Page ' + (pi + 1) + ' of ' + pages.length, W - M, H - 58); x.textAlign = 'left';
          return cv;
        });
      });
    }
    var NZS = null;
    function nzSafe(s) { return String(s || '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'customer'; }
    function nzStart(c) {
      NZS = { c: c, per: '3m', fr: '', to: '', pg: 0 };
      var m = $('#md');
      m.innerHTML = '<div class="mdc nzdq"><h2 id="mdt">Download statement</h2><div class="mu">Getting your statement ready…</div></div>';
      m.hidden = false; nzStBuild();
    }
    function nzStBuild() {
      var m = $('#md'), D = nzSD(NZS.c, NZS.per, NZS.fr, NZS.to);
      nzDrawStmt(NZS.c, D).then(function (cvs) {
        var urls = cvs.map(function (cv) { return cv.toDataURL('image/jpeg', .86); });
        NZP = { cvs: cvs, urls: urls, w: cvs[0].width, h: cvs[0].height, sel: true, base: 'Nutryzo-Statement-' + nzSafe(NZS.c.name) + '-' + new Date().toLocaleDateString('en-CA') };
        NZS.D = D; NZS.pg = 0; nzStRender();
      }).catch(function () { m.innerHTML = '<div class="mdc"><h2 id="mdt">Could not make the statement</h2><div class="mu">Please try again.</div><div class="row"><button class="s" onclick="closeMd()">Close</button></div></div>'; });
    }
    function nzStRender() {
      var m = $('#md'), D = NZS.D, u = NZP.urls, n = u.length, pg = NZS.pg;
      var chips = [['month', 'This month'], ['last', 'Last month'], ['3m', 'Last 3 months'], ['all', 'All time'], ['custom', 'Pick dates']].map(function (p) {
        return '<button class="nzchip' + (NZS.per === p[0] ? ' on' : '') + '" aria-pressed="' + (NZS.per === p[0]) + '" onclick="nzStPer(\'' + p[0] + '\')">' + p[1] + '</button>';
      }).join('');
      var dts = NZS.per === 'custom' ? '<div class="nzsdt"><div><label for="nzsf">From</label><input id="nzsf" type="date" value="' + esc(NZS.fr) + '" onchange="nzStDate()"></div><div><label for="nzst">To</label><input id="nzst" type="date" value="' + esc(NZS.to) + '" onchange="nzStDate()"></div></div>' : '';
      m.innerHTML = '<div class="mdc nzdq"><h2 id="mdt">Download statement</h2><div class="mu">' + esc(NZS.c.name || '') + ' · pick how far back to go</div>' +
        '<div class="nzsch" role="group" aria-label="Period">' + chips + '</div>' + '<div class="nzsel"><label for="nzsp">Period</label><select id="nzsp" onchange="nzStPer(this.value)">' + [['month', 'This month'], ['last', 'Last month'], ['3m', 'Last 3 months'], ['all', 'All time'], ['custom', 'Pick dates']].map(function (p) { return '<option value="' + p[0] + '"' + (NZS.per === p[0] ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') + '</select></div>' + dts +
        '<div class="nzdqi"><b>' + D.nDel + (D.nDel === 1 ? ' meal' : ' meals') + ' delivered</b><span>Outstanding ' + inr(D.out) + '</span><span>' + n + (n === 1 ? ' page' : ' pages') + '</span></div>' +
        '<div class="nzdqv"><img src="' + u[pg] + '" alt="Statement page ' + (pg + 1) + ' of ' + n + '"></div>' +
        '<div class="nzspn"><button class="s" aria-label="Previous page" onclick="nzStPg(-1)"' + (pg === 0 ? ' disabled' : '') + '>‹</button><span>Page ' + (pg + 1) + ' of ' + n + '</span><button class="s" aria-label="Next page" onclick="nzStPg(1)"' + (pg >= n - 1 ? ' disabled' : '') + '>›</button></div>' +
        '<div class="row"><button onclick="nzPdfSave()"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg> Download PDF</button>' +
        '<button class="s" onclick="nzImgSave()"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/></svg> Image</button>' +
        '<button class="s" onclick="closeMd()">Close</button></div></div>';
    }
    window.nzStPer = function (p) {
      if (!NZS) return;
      NZS.per = p;
      if (p === 'custom' && !NZS.fr) { var R = nzRange('3m'); NZS.fr = R.a; NZS.to = R.b; }
      nzStBuild();
    };
    window.nzStDate = function () {
      var a = $('#nzsf'), b = $('#nzst'); if (!NZS || !a || !b) return;
      if (!a.value || !b.value) return;
      if (a.value > b.value) { toast('The start date must come before the end date.'); return; }
      NZS.fr = a.value; NZS.to = b.value; nzStBuild();
    };
    window.nzStPg = function (d) { if (!NZS || !NZP) return; NZS.pg = Math.max(0, Math.min(NZP.urls.length - 1, NZS.pg + d)); nzStRender(); };
    function nzPdfBlob(urls, W, H) {
      var enc = new TextEncoder(), parts = [], off = 0, xr = [], n = urls.length;
      function add(v) { var b = typeof v === 'string' ? enc.encode(v) : v; parts.push(b); off += b.length; }
      function obj(i, body) { xr[i] = off; add(i + ' 0 obj\n' + body + '\nendobj\n'); }
      add('%PDF-1.4\n');
      var kids = []; for (var i = 0; i < n; i++) kids.push((3 + i * 3) + ' 0 R');
      obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
      obj(2, '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>');
      urls.forEach(function (u, k) {
        var bin = atob(u.split(',')[1]), by = new Uint8Array(bin.length);
        for (var j = 0; j < bin.length; j++) by[j] = bin.charCodeAt(j);
        var pg = 3 + k * 3, ct = pg + 1, im = pg + 2, cs = 'q 595.28 0 0 841.89 0 0 cm /Im0 Do Q';
        obj(pg, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ' + im + ' 0 R >> >> /Contents ' + ct + ' 0 R >>');
        obj(ct, '<< /Length ' + cs.length + ' >>\nstream\n' + cs + '\nendstream');
        xr[im] = off; add(im + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + W + ' /Height ' + H + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + by.length + ' >>\nstream\n'); add(by); add('\nendstream\nendobj\n');
      });
      var total = 3 + n * 3, xs = off;
      var x = 'xref\n0 ' + total + '\n0000000000 65535 f \n';
      for (var q = 1; q < total; q++) x += ('0000000000' + xr[q]).slice(-10) + ' 00000 n \n';
      add(x + 'trailer\n<< /Size ' + total + ' /Root 1 0 R >>\nstartxref\n' + xs + '\n%%EOF');
      return new Blob(parts, { type: 'application/pdf' });
    }
    var NZP = null;
    window.nzPdf = function () {
      var P = nzPick();
      if (!P.list.length) { toast('There are no customers to download.'); return; }
      if (P.sel && P.list.length === 1) { nzStart(P.list[0]); return; }
      var m = $('#md');
      m.innerHTML = '<div class="mdc nzdq"><h2 id="mdt">Download customers</h2><div class="mu">Getting your PDF ready…</div></div>';
      m.hidden = false;
      nzDraw(P.list, P.sel).then(function (cvs) {
        var urls = cvs.map(function (c) { return c.toDataURL('image/jpeg', .86); });
        var rows = nzRows(P.list), tot = rows.reduce(function (a, r) { return a + r.due; }, 0);
        NZP = { cvs: cvs, urls: urls, w: cvs[0].width, h: cvs[0].height, sel: P.sel };
        m.innerHTML = '<div class="mdc nzdq"><h2 id="mdt">Download customers</h2><div class="mu">Check the details below. The PDF and image will look exactly like this.</div>' +
          '<div class="nzdqi"><b>' + P.list.length + (P.sel ? ' selected ' : ' ') + (P.list.length === 1 ? 'customer' : 'customers') + '</b><span>Total due ' + inr(tot) + '</span><span>' + urls.length + (urls.length === 1 ? ' page' : ' pages') + '</span></div>' +
          '<div class="nzdqv">' + urls.map(function (u, i) { return '<img src="' + u + '" alt="PDF page ' + (i + 1) + ' of ' + urls.length + '">'; }).join('') + '</div>' +
          '<div class="row"><button onclick="nzPdfSave()">' + '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg> Download PDF</button>' +
          '<button class="s" onclick="nzImgSave()"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/></svg> Image</button>' +
          '<button class="s" onclick="nzCsv()">Excel file</button><button class="s" onclick="closeMd()">Close</button></div></div>';
      }).catch(function () { m.innerHTML = '<div class="mdc"><h2 id="mdt">Could not make the PDF</h2><div class="mu">Please try again.</div><div class="row"><button class="s" onclick="closeMd()">Close</button></div></div>'; });
    };
    function nzGet(blob, name) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    }
    // Image: one picture when it is up to 6 pages (easy to send on WhatsApp), otherwise one picture per page
    window.nzImgSave = function () {
      if (!NZP || !NZP.cvs) return;
      var cv = NZP.cvs, d = new Date().toLocaleDateString('en-CA'), base = NZP.base || ('Nutryzo-' + (NZP.sel ? 'Selected-Customers-' : 'Customers-') + d);
      if (cv.length <= 6) {
        var big = document.createElement('canvas'); big.width = cv[0].width; big.height = cv[0].height * cv.length;
        var g = big.getContext('2d'); cv.forEach(function (c, i) { g.drawImage(c, 0, i * c.height); });
        big.toBlob(function (b) { nzGet(b, base + '.png'); closeMd(); toast('Saved ' + base + '.png'); }, 'image/png');
      } else {
        cv.forEach(function (c, i) { setTimeout(function () { c.toBlob(function (b) { nzGet(b, base + '-page-' + (i + 1) + '.png'); }, 'image/png'); }, i * 500); });
        closeMd(); toast('Saved ' + cv.length + ' images, one for each page.');
      }
    };
    window.nzPdfSave = function () {
      if (!NZP) return;
      var blob = nzPdfBlob(NZP.urls, NZP.w, NZP.h), d = new Date().toLocaleDateString('en-CA');
      var name = (NZP.base || ('Nutryzo-' + (NZP.sel ? 'Selected-Customers-' : 'Customers-') + d)) + '.pdf';
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800);
      closeMd();
      toast('Saved ' + name);
    };
    (function () {
      var st = document.createElement('style');
      st.textContent = '.mdc.nzdq{max-width:min(760px,calc(100vw - 24px))!important;width:100%}' +
        '.nzdqi{display:flex;flex-wrap:wrap;gap:6px 16px;align-items:center;margin:12px 0 10px;font-size:14px;color:var(--mu)}.nzdqi b{color:var(--tx);font-size:15px}' +
        '.nzdqv{max-height:min(54vh,560px);overflow:auto;background:var(--bg);border:1px solid var(--bd);border-radius:14px;padding:12px;margin-bottom:14px}' +
        '.nzsch{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.nzchip{background:var(--cd);color:var(--tx);border:1.5px solid var(--bd);border-radius:999px;min-height:44px;padding:8px 14px;font-weight:500}.nzchip.on{background:var(--pr);color:var(--pt);border-color:var(--pr)}' +
        '.nzsel{display:none}@media (max-width:559px){.nzsch{display:none}.nzsel{display:block;margin:12px 0}.nzsel select{min-height:48px}}' +
        '.nzsdt{display:flex;gap:10px;margin:0 0 10px}.nzsdt>div{flex:1}.nzspn{display:flex;align-items:center;justify-content:center;gap:12px;margin:0 0 14px;font-size:14px;color:var(--mu)}.nzspn button{width:44px;min-height:44px;padding:0;border-radius:50%}.nzspn button:disabled{opacity:.4}' +
        '.nzdqv img{display:block;width:100%;height:auto;background:#fff;border-radius:6px;box-shadow:0 1px 6px rgba(0,0,0,.14)}.nzdqv img+img{margin-top:12px}';
      document.head.appendChild(st);
    })();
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
        var top = '';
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
        if (rtab === 'ord') {
          var OO = S.o.filter(function (o) { return inR('rep', o.date); });
          var nP = OO.filter(open).length, nD = OO.filter(function (o) { return o.status === 'Delivered'; }).length, nC = OO.filter(function (o) { return o.status === 'Rejected'; }).length, nT = OO.length;
          var pc = function (n) { return nT ? Math.round(n / nT * 100) + '%' : '0%'; };
          var tile = function (cls, lb, n) { return '<div class="nzot2 ' + cls + '"><span>' + lb + '</span><b>' + n + '</b><small>' + (n ? pc(n) + ' of orders' : 'None') + '</small></div>'; };
          var days = [];
          OO.forEach(function (o) { if (days.indexOf(o.date) < 0) days.push(o.date); });
          days.sort().reverse();
          var rows = days.slice(0, 31).map(function (d) { var o = OO.filter(function (x) { return x.date === d; }); return '<tr><td>' + fd(d) + '</td><td>' + o.length + '</td><td>' + o.filter(function (x) { return x.status === 'Delivered'; }).length + '</td><td>' + o.filter(open).length + '</td><td>' + o.filter(function (x) { return x.status === 'Rejected'; }).length + '</td></tr>'; }).join('');
          body = '<div class="nzosh"><h2>Order status</h2><span class="nzot3">' + nT + (nT === 1 ? ' order' : ' orders') + ' in this period</span></div>' +
            '<div class="nzo3">' + tile('p', 'Pending', nP) + tile('d', 'Delivered', nD) + tile('c', 'Cancelled', nC) + '</div>' +
            (nT ? '<div class="nzosw"><div class="nzosb" aria-hidden="true">' + [['p', nP], ['d', nD], ['c', nC]].filter(function (x) { return x[1] > 0; }).map(function (x) { return '<i class="' + x[0] + '" style="flex:' + x[1] + '"></i>'; }).join('') + '</div></div>' : '') +
            '<h2>Day by day</h2><div class="card" style="padding:0"><div class="tw"><table style="min-width:480px"><thead><tr><th>Date</th><th>Orders</th><th>Delivered</th><th>Pending</th><th>Cancelled</th></tr></thead><tbody>' + (rows || '<tr><td colspan="5" class="empty">No orders in this period.</td></tr>') + '</tbody></table></div></div>';
        }
        top = '<div class="ph nzrh">' + title + '<div class="nzrr">' + rg + filt + '</div></div>';
        var odc = S.c.filter(function (c) { return cst(c).due > 0; }), odt = odc.reduce(function (n, c) { return n + cst(c).due; }, 0);
        if (odc.length) body = body.replace('<h2>Outstanding payments</h2>', '<h2>Outstanding payments<span class="nzot">' + inr(odt) + ' from ' + odc.length + (odc.length === 1 ? ' customer' : ' customers') + '</span></h2>');
        return top + '<div class="nzrb nzrb-' + rtab + '">' + body + '</div>';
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
  // ---------- Delivery page: tidy header, "Needs a rider", rider cards and popups ----------
  (function () {
    var st = document.createElement('style');
    st.textContent =
      /* header: title, then the date picker, then two equal pills */
      '.dvw .dvh{display:block;margin:2px 0 14px}.dvw .dvh>div:first-child{margin-bottom:12px}' +
      '.dvw .dvhr{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.dvw .dvhr .rgb{flex:1 1 100%;margin:0}' +
      '.dvw .dvhr>.ib{display:inline-flex;flex-direction:row;align-items:center;justify-content:center;gap:8px;flex:1 1 0;height:auto;width:auto;min-height:48px;padding:0 16px;border:1.5px solid var(--bd);border-radius:999px;background:var(--cd);color:var(--tx);font-size:15px;font-weight:600;line-height:1}' +
      '.dvw .dvhr .ib[title="Message riders"]::after{content:"Message riders"}.dvw .dvhr .ib[title="Delivery team"]::after{content:"Riders"}' +
      '@media (min-width:640px){.dvw .dvhr .rgb{flex:0 0 400px}.dvw .dvhr .ib[title="Message riders"]{margin-left:auto;flex:0 0 170px}.dvw .dvhr .ib[title="Delivery team"]{flex:0 0 130px}}' +
      '.dvw .dvhr .rgb,.dvw .dvhr .rgb .pw,.dvw .dvhr .rgb .dn{display:flex;width:100%;align-items:center;gap:10px;margin:0}' +
      '.dvw .dvhr .rgb .dn{border:0;background:none;box-shadow:none;padding:0}' +
      '.dvw .dvhr .rgb .dnb{width:48px;height:48px;min-height:0;padding:0;border-radius:50%;border:1.5px solid var(--bd);background:var(--cd);display:inline-flex;align-items:center;justify-content:center;flex:none}' +
      '.dvw .dvhr .rgb .dpb{flex:1;min-height:48px;padding:0 16px;border-radius:999px;border:1.5px solid var(--bd);background:var(--cd);justify-content:flex-start;gap:10px;font-weight:700;font-size:15px;box-shadow:0 6px 18px rgba(29,42,34,.06)}' +
      '.dvw .dvhr .rgb .dpb span{flex:1;text-align:left}' +
      '.nzdu .dvs1 b{color:var(--tx);font-weight:700}.nzdu .dvs2{font-weight:400}.nzdu .nzdm{font-weight:400}.dvsl>.nzdu{align-self:stretch}.nzdu .nzdm{color:var(--tx);font-weight:400}.nzdu .dvs2{color:var(--mu)}' +
      /* earlier days warning */
      '.dvw .nzla{display:flex;flex-direction:column;align-items:stretch;gap:12px;padding:16px 18px;border-radius:22px;background:rgba(214,160,40,.14);border:1px solid rgba(214,160,40,.34);margin:0 0 14px}' +
      '.nzla .nzlt{display:flex;gap:12px;align-items:flex-start}.nzla b{font-size:16px}.nzla .mu{margin-top:2px;font-size:14px}' +
      '.nzla .nzli{width:38px;height:38px;border-radius:50%;background:var(--cd);display:flex;align-items:center;justify-content:center;color:var(--wn);flex:none}' +
      '.nzla>button{min-height:48px;width:100%;border-radius:999px}' +
      /* progress card */
      '.dvw .dvn b{font-size:34px}.dvw .dvbar{height:12px}' +
      /* section titles in plain words */
      '.dvw .dvt{text-transform:none;letter-spacing:0;font-size:17px;font-weight:800;color:var(--tx)}.dvw .dvcount{display:none}' +
      /* stops without a rider */
      '.dvw .dvun{margin-top:0}.dvw .dvun .dvuh{flex-direction:column;align-items:stretch;gap:12px}.dvw .dvun .dvuh>div:first-child b{font-size:17px}' +
      '.dvw .dvun .dvuh .pw button{width:100%;min-height:48px;border-radius:999px}' +
      '@media (min-width:640px){.dvw .dvun .dvuh .pw button{width:auto}}' +
      '.nzav{width:40px;height:40px;border-radius:50%;background:var(--ac);color:var(--gt,var(--pr));display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;flex:none}.nzav.s{width:30px;height:30px;font-size:13px;color:#fff}' +
      '.nzdu .dvs1{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.nzdu .dvs1 b{font-size:16px}.nzdu .dvs2{margin-top:2px}.nzdu .nzdm{font-size:14px;margin-top:2px}' +
      '.nzdt{font-size:12px;font-weight:700;padding:2px 10px;border-radius:999px;background:var(--ac);color:var(--mu);white-space:nowrap}' +
      '.nzdu .nzdr{display:flex;align-items:center;gap:2px;flex:none}' +
      '.nzdu .dvb.pri{background:var(--cd);color:var(--tx);border:1.5px solid var(--bd);border-radius:999px;min-height:40px;padding:0 12px 0 14px}' +
      '.dvw .pop button.pi,.dvw .pop a.pi{justify-content:flex-start;gap:10px;min-height:46px;font-weight:600}.dvw .pop .pi .nzfl{flex:1;text-align:left}.dvw .pop{min-width:270px}.dvw .pop .pd{text-transform:none;letter-spacing:0;font-size:12px;font-weight:700}' +
      /* empty state and rider list */
      '.nzde{display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;padding:26px 20px;background:var(--cd);border:1px solid var(--bd);border-radius:22px}' +
      '.nzde .nzdi{width:56px;height:56px;border-radius:50%;background:var(--ac);color:var(--gt,var(--pr));display:flex;align-items:center;justify-content:center}.nzde b{font-size:18px}.nzde .mu{max-width:280px;line-height:1.45}.nzde button{min-height:48px;border-radius:999px;padding:0 22px}' +
      '.nzdrl{padding:16px 18px 6px}.nzdrl .dvt{margin:0 0 6px}.nzdr1{display:flex;align-items:center;gap:12px;padding:12px 0;border-top:1px solid var(--bd)}.nzdr1>div:nth-child(2){flex:1;min-width:0}.nzdr1 b{font-size:16px}' +
      /* two columns on wide screens */
      '.nzdg{display:block}.nzdc{display:flex;flex-direction:column;gap:14px;min-width:0}.nzdg>.nzdc+.nzdc{margin-top:14px}' +
      '@media (min-width:640px){.nzdg{display:grid;grid-template-columns:300px minmax(0,1fr);gap:16px;align-items:start}.nzdg>.nzdc+.nzdc{margin-top:0}.nzdg.e{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}' +
      '@media (min-width:1100px){.nzdg{grid-template-columns:340px minmax(0,1fr)}.nzdg.e{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}' +
      '.nzdc .dvun,.nzdc .dva,.nzdc .dvrd{margin:0}.nzdc .dvrc{margin-bottom:12px}.nzdc .dvrd .dvt{margin:0 4px 10px}' +
      /* Delivery team popup */
      '.nzch{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:0 14px;border:1.5px solid var(--bd);border-radius:999px;background:var(--cd);color:var(--tx);font:inherit;font-size:14px;font-weight:600;text-decoration:none;cursor:pointer;white-space:nowrap}' +
      '.nzch[disabled]{opacity:.45;cursor:not-allowed}.nzch.dg{color:var(--wn)}.nzch.pr{background:var(--pr);color:var(--pt);border-color:transparent}' +
      '.nztr{padding:14px 0;border-top:1px solid var(--bd)}.nztr .nzth{display:flex;align-items:center;gap:12px}.nztr .nzth b{font-size:16px}.nztr .nzth .mu{font-size:14px}.nztr .nzch-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.nztr .nzno{font-size:12px;color:var(--mu);margin-top:8px}' +
      '.nztr .nzed{display:flex;flex-direction:column;gap:10px}.nztr .nzed input{margin:0}' +
      '#md .nzsv{width:100%;min-height:56px;font-size:16px;font-weight:800;border-radius:999px;justify-content:center}' +
      '#md .nzad{border-top:1px solid var(--bd);padding-top:14px;margin-top:4px;display:flex;flex-direction:column;gap:10px}#md .nzad .nzar{display:flex;gap:10px}#md .nzad .nzar input{flex:1;min-width:0;margin:0}';
    document.head.appendChild(st);
    var SENDI = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 3L3 11l7 3 3 7z"/><path d="M10 14l11-11"/></svg>';
    var ini = function (n) { return esc(String(n || 'R').trim().charAt(0).toUpperCase()); };
    var isTodayDv = function () { try { return inR('del', today()) && R('del').m === 'day'; } catch (e) { return false; } };

    // one stop that has no rider: avatar, name + day, area, meal, Assign menu
    var ods = dvStop;
    dvStop = function (o) {
      var h = ods.apply(this, arguments);
      try {
        if (o.sid || !open(o)) return h;
        var c = cust(o.cid), where = [c.area, c.addr].filter(Boolean)[0] || 'No address';
        var am = h.match(/<div class="pw"><button class="dvb pri"[\s\S]*?<\/div><\/div>/);
        var asg = am ? am[0] : '';
        asg = asg.replace('>Assign</button>', '>Assign' + ic('chd', 15) + '</button>')
          .replace(/(<div class="pop pr" id="ra-[^"]*" hidden>)/, '$1<div class="pd" style="border-top:0;margin-top:0">Give this stop to</div>')
          .replace(/(<button class="pi" onclick="assignTo\('[^']*','([^']*)'\)">)([^<]*)<\/button>/g, function (m0, a, id, nm) {
            var col = ''; try { col = rCol(id); } catch (e) {}
            return a + '<span class="nzav s" style="background:' + col + '">' + ini(nm) + '</span><span class="nzfl">' + nm + '</span></button>';
          });
        var day = '';
        try { if (R('del').m !== 'day') day = '<span class="nzdt">' + esc(new Date(o.date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })) + '</span>'; } catch (e) {}
        var notes = h.match(/<div class="dvsn[\s\S]*?<\/div>/g);
        return '<div class="dvs nzdu"><span class="nzav">' + ini(c.name) + '</span><div class="dvsb"><div class="dvs1"><b>' + esc(c.name) + '</b>' + day + '</div><div class="mu dvs2">' + esc(where) + '</div><div class="nzdm">' + esc(o.items) + '</div>' + (notes ? notes.join('') : '') + '</div><div class="nzdr">' + asg + dvMenu(o) + '</div></div>';
      } catch (e) { return h; }
    };

    // stop menu: icons and short WhatsApp names
    var odm = dvMenu;
    dvMenu = function (o) {
      var h = odm.apply(this, arguments);
      try {
        h = h.replace('>Mark out for delivery</button>', '>' + ic('truck', 16) + 'Mark out for delivery</button>')
          .replace('>Mark delivered</button>', '>' + ic('check', 16) + 'Mark delivered</button>')
          .replace('>Mark as delayed…</button>', '>' + ic('clock', 16) + 'Mark as delayed…</button>')
          .replace('>WhatsApp: getting ready</a>', '>' + ic('chat', 16) + 'Getting ready</a>')
          .replace('>WhatsApp: out for delivery</a>', '>' + ic('chat', 16) + 'Out for delivery</a>')
          .replace(/(<button class="pi[^"]*" onclick="assignTo\([^)]*\)">)([^<]*)(<svg[\s\S]*?<\/svg>)?<\/button>/g, function (m0, a, nm, chk) { return a + ic('users', 16) + '<span class="nzfl">' + nm + '</span>' + (chk || '') + '</button>'; });
      } catch (e) {}
      return h;
    };

    // rider card: shorter WhatsApp item
    var odr = dvRider;
    dvRider = function () {
      var h = odr.apply(this, arguments);
      try { h = h.replace(/(<button class="pi ii"[^>]*>)<svg[\s\S]*?<\/svg>Send rider link on WhatsApp/, '$1' + SENDI + 'Send on WhatsApp'); } catch (e) {}
      return h;
    };

    // the page
    var odv = delivery;
    delivery = function () {
      var h = odv.apply(this, arguments);
      try {
        var t = document.createElement('template'); t.innerHTML = h;
        var w = t.content.querySelector('.dvw'); if (!w) return h;
        var kids = function () { return Array.prototype.slice.call(w.children); };
        var find = function (sel) { return kids().filter(function (k) { return k.matches(sel); })[0] || null; };
        var today1 = isTodayDv();
        var sub = w.querySelector('.dvh .mu');
        if (sub && /^No stops/.test(sub.textContent) && today1) sub.textContent = sub.textContent.replace('No stops', 'No stops today');
        // earlier-days warning
        var bn = find('.bnr');
        if (bn) {
          var nb = bn.querySelector('b'), n = nb ? Number(nb.textContent) || 0 : 0;
          var nw = document.createElement('div'); nw.className = 'bnr nzla';
          nw.innerHTML = '<div class="nzlt"><span class="nzli">' + ic('alert', 19) + '</span><div><b>' + n + (n === 1 ? ' order' : ' orders') + ' not delivered earlier</b><div class="mu">' + (n === 1 ? 'It is' : 'They are') + ' still open from earlier days.</div></div></div><button onclick="showLate()">Review orders</button>';
          bn.replaceWith(nw); bn = nw;
        }
        // "Needs a rider"
        var uh = w.querySelector('.dvun .dvuh > div');
        if (uh) { var cnt = (w.querySelectorAll('.dvun .nzdu').length) || 0; uh.innerHTML = '<b>Needs a rider</b><div class="mu">' + (cnt === 1 ? '1 stop is' : cnt + ' stops are') + ' not given to anyone yet.</div>'; }
        // the plain "Needs your attention" title only when there are alerts
        var dvaS = find('section.dva');
        if (dvaS && !dvaS.querySelector('.lbas')) { var ht = dvaS.querySelector('.dvt'); if (ht) ht.remove(); }
        else if (dvaS) { var ht2 = dvaS.querySelector('.dvt'); if (ht2) ht2.firstChild.textContent = 'Needs your attention'; }
        // empty state
        var emp = find('.empty'), tot = w.querySelector('.dvp') ? 1 : 0;
        if (emp) {
          var e2 = document.createElement('div'); e2.className = 'nzde';
          e2.innerHTML = '<span class="nzdi">' + ic('truck', 26) + '</span><b>' + (today1 ? 'No deliveries today' : 'No deliveries in this period') + '</b><div class="mu">' + (!S.d.length ? 'Add a rider first, then plan today’s meal.' : today1 ? 'Plan today’s meal to create stops for your riders.' : 'Nothing is planned in these days.') + '</div>' + (!S.d.length ? '<button onclick="openTeam()">Add a rider</button>' : '') + '<button' + (!S.d.length ? ' class="s"' : '') + ' onclick="openPlan(today())">Plan today’s meal</button>';
          emp.replaceWith(e2); emp = e2;
          [].slice.call(w.querySelectorAll('.empty')).forEach(function (x) { if (x !== e2) x.remove(); });
        }
        var rd = find('section.dvrd');
        if (!rd && !tot && S.d.length) {
          rd = document.createElement('section'); rd.className = 'dvrd'; rd.setAttribute('aria-label', 'Riders');
          rd.innerHTML = '<div class="card nzdrl"><h2 class="dvt">Riders</h2>' + S.d.map(function (d) {
            var col = ''; try { col = rCol(d.id); } catch (e) {}
            return '<div class="nzdr1"><span class="nzav" style="background:' + col + ';color:#fff">' + ini(d.name) + '</span><div><b>' + esc(d.name) + '</b><div class="mu">No stops today</div></div><div class="pw"><button class="ib" aria-label="More for ' + esc(d.name) + '" onclick="tgp(\'rm-' + d.id + '\')">' + ic('more', 18) + '</button><div class="pop pr" id="rm-' + d.id + '" hidden>' +
              (d.phone ? '<button class="pi ii" onclick="sendRoute(\'' + d.id + '\')">' + SENDI + 'Send on WhatsApp</button>' : '') +
              '<button class="pi ii" onclick="openTeam(\'' + d.id + '\')">' + ic('edit', 16) + 'Edit rider</button><button class="pi ii" onclick="openMsg(\'' + d.id + '\')">' + ic('chat', 16) + 'Send a message</button></div></div></div>';
          }).join('') + '</div>';
          if (emp) emp.before(rd); else w.appendChild(rd);
        }
        // two columns (not on the live-map layout)
        if (!w.classList.contains('has-map')) {
          var hd = find('.dvh'), pg = find('.dvp'), at = find('section.dva'), bn2 = find('.bnr'), rd2 = find('section.dvrd'), em2 = find('.nzde');
          var used = [hd, pg, at, bn2, rd2, em2], rest = kids().filter(function (k) { return used.indexOf(k) < 0; });
          var g = document.createElement('div'), c1 = document.createElement('div'), c2 = document.createElement('div');
          c1.className = 'nzdc'; c2.className = 'nzdc';
          if (pg) { g.className = 'nzdg'; c1.appendChild(pg); [at, rd2].forEach(function (x) { if (x) c2.appendChild(x); }); }
          else { g.className = 'nzdg e'; [bn2, rd2].forEach(function (x) { if (x) c1.appendChild(x); }); if (em2) c2.appendChild(em2); }
          rest.forEach(function (x) { c2.appendChild(x); });
          if (pg && bn2) w.insertBefore(bn2, hd.nextSibling);
          g.appendChild(c1); if (c2.children.length) g.appendChild(c2);
          w.appendChild(g);
        }
        return t.innerHTML;
      } catch (e) { return h; }
    };

    // breadcrumb says "Delivery" like the page title
    var orr = render;
    render = function () {
      var r = orr.apply(this, arguments);
      try { if (tab === 'delivery') { var cb = document.querySelector('.crumbs b[aria-current]'); if (cb && cb.textContent === 'Delivery Management') cb.textContent = 'Delivery'; } } catch (e) {}
      try {
        var dv = document.querySelector('.dvw'); if (dv) dv.classList.toggle('nznor', !S.d.length);
        var ox = document.querySelector('.ordx'); if (ox) ox.classList.toggle('nzoe', !S.o.length);
        if (!S.d.length) [].slice.call(document.querySelectorAll('.nzd-qa')).forEach(function (q) { if (/Message riders/.test(q.textContent)) { q.setAttribute('onclick', 'openTeam()'); var tn = q.lastChild; if (tn && tn.nodeType === 3) tn.textContent = 'Add a rider'; } });
      } catch (e) {}
      return r;
    };

    // Delivery team popup
    openTeam = function (eid) {
      tEi = eid || '';
      var m = $('#md'), used = function (id) { return S.o.some(function (o) { return o.sid === id; }); };
      var row = function (d) {
        var col = ''; try { col = rCol(d.id); } catch (e) {}
        var av = '<span class="nzav" style="background:' + col + ';color:#fff;width:44px;height:44px;font-size:17px">' + ini(d.name) + '</span>';
        if (d.id === tEi) {
          return '<div class="nztr"><div class="nzth">' + av + '<b>Edit ' + esc(d.name) + '</b></div><div class="nzed" style="margin-top:10px"><input class="mn" id="tnn" value="' + esc(d.name) + '" aria-label="Name"><input class="mn" id="tpp" type="tel" value="' + esc(d.phone || '') + '" placeholder="Phone" aria-label="Phone">' +
            '<div style="display:flex;gap:8px"><button class="nzch pr" onclick="tSave(\'' + d.id + '\')">Save</button><button class="nzch" onclick="openTeam()">Cancel</button></div>' + rstL(d) + '</div></div>';
        }
        var op = S.o.filter(function (o) { return o.sid === d.id && open(o); }).length, dt = '';
        try { dt = dutyTxt(d).replace(/^ · /, ''); } catch (e) {}
        var u = used(d.id), tel = String(d.phone || '').replace(/[^\d+]/g, '');
        return '<div class="nztr"><div class="nzth">' + av + '<div style="flex:1;min-width:0"><b>' + esc(d.name) + '</b><div class="mu">' + esc(d.phone || 'No phone') + ' · ' + op + ' open ' + (op === 1 ? 'stop' : 'stops') + '</div>' + (dt ? '<div class="mu" style="font-size:13px">' + dt + '</div>' : '') + '</div></div>' +
          '<div class="nzch-row">' + (d.phone ? '<a class="nzch" href="tel:' + tel + '">' + ic('phone', 16) + 'Call</a>' : '') +
          '<button class="nzch" onclick="sendRoute(\'' + d.id + '\')">' + SENDI + 'Send link</button>' +
          '<button class="nzch" onclick="openTeam(\'' + d.id + '\')">' + ic('edit', 16) + 'Edit</button>' +
          '<button class="nzch dg" ' + (u ? 'disabled' : '') + ' onclick="tDel(\'' + d.id + '\')">' + ic('trash', 16) + 'Remove</button></div>' +
          (u ? '<div class="nzno">Has orders, so it cannot be removed.</div>' : '') + '</div>';
      };
      m.innerHTML = '<div class="mdc" style="max-width:540px"><h2 id="mdt">Delivery team</h2><div class="mu">The people you can assign orders to.</div><div style="margin-top:10px">' + (S.d.map(row).join('') || '<div class="mu" style="padding:10px 0">No delivery people yet.</div>') + '</div>' +
        '<div class="nzad"><b style="font-size:15px">Add a rider</b><div class="nzar"><input class="mn" id="tan" placeholder="Name" aria-label="New name"><input class="mn" id="tap" type="tel" placeholder="Phone" aria-label="New phone"></div><div><button class="nzch pr" onclick="tAdd()">' + ic('plus', 16) + 'Add rider</button></div></div>' +
        '<p class="err" id="merr"></p><div class="row" style="justify-content:stretch"><button class="nzsv" onclick="closeMd()">Save</button></div></div>';
      m.hidden = false; if (tEi) { var f = $('#tnn'); if (f) { f.focus(); f.select(); } }
    };

    // Message riders popup
    var oms = openMsg;
    openMsg = function (id) {
      oms.apply(this, arguments);
      try {
        var m = $('#md'), h = m.innerHTML;
        h = h.replace('Goes to every rider who is on duty or has stops today.', 'Goes to every rider who is on duty or has stops today. They get it as a phone alert.')
          .replace('<div class="chs"', '<div class="mu" style="margin-top:10px">Quick messages</div><div class="chs"')
          .replace(/(<button id="nzmg" onclick="sendMsg\('([^']*)'\)">)[\s\S]*?Send<\/button>/, function (a, b, i) { return b + SENDI + (i ? 'Send' : 'Send to riders') + '</button>'; });
        m.innerHTML = h;
      } catch (e) {}
    };

    // Mark as delayed popup: shows where the stop is
    var odl = openDelay;
    openDelay = function (id) {
      odl.apply(this, arguments);
      try {
        var o = S.o.find(function (x) { return x.id === id; }), c = o && cust(o.cid), m = $('#md');
        var where = c && ([c.area, c.addr].filter(Boolean)[0]);
        if (where) m.innerHTML = m.innerHTML.replace('<div class="mu">' + esc(c.name) + '</div>', '<div class="mu">' + esc(c.name) + ' · ' + esc(where) + '</div>');
      } catch (e) {}
    };
  })();
  // ---------- Orders page: tidy controls, order cards, Show list on wide screens ----------
  (function () {
    if (typeof orders !== 'function' || typeof ordBody !== 'function' || typeof drawO !== 'function') return;
    var st = document.createElement('style');
    st.textContent =
      '.ordx .ordxh{margin:0 0 14px}.ordx .ordxh h1{margin:0 0 4px}' +
      '.ordxc{display:flex;flex-direction:column;gap:10px;margin:0 0 14px}' +
      '.ordxc .rgb,.ordxc .rgb .pw,.ordxc .rgb .dn{display:flex;width:100%;align-items:center;gap:10px;margin:0}' +
      '.ordxc .rgb .dn{border:0;background:none;box-shadow:none;padding:0}' +
      '.ordxc .rgb .dnb{width:48px;height:48px;min-height:0;padding:0;border-radius:50%;border:1.5px solid var(--bd);background:var(--cd);display:inline-flex;align-items:center;justify-content:center;flex:none}' +
      '.ordxc .rgb .dpb{flex:1;min-height:48px;padding:0 16px;border-radius:999px;border:1.5px solid var(--bd);background:var(--cd);justify-content:flex-start;gap:10px;font-weight:700;font-size:15px;box-shadow:0 6px 18px rgba(29,42,34,.06)}' +
      '.ordxc .rgb .dpb span{flex:1;text-align:left}' +
      '.ordxc .sw{width:100%;min-width:0;margin:0;flex:none;height:48px;min-height:48px;border-radius:999px;box-sizing:border-box}' +
      '.ordxr{display:flex;gap:10px;position:relative}.ordxr>.pw{flex:1.35;min-width:0}' +
      '.ordxr>.pw>.pt{width:100%;min-height:48px;box-sizing:border-box;padding:0 16px;border-radius:999px;border:1.5px solid var(--bd);background:var(--cd);box-shadow:none;font-weight:700;justify-content:flex-start;gap:8px;color:var(--tx);white-space:nowrap;text-align:left;font-size:14px}.ordxr>.pw>.pt svg:last-child{margin-left:auto}' +
      '.ordxr>button{flex:0 0 auto;min-height:48px;border-radius:999px;white-space:nowrap;padding:0 16px}#pp-of .pi{justify-content:space-between!important}' +
      '#pp-of{left:0;right:auto}' +
      '.ordx .pop{min-width:270px}.ordx .pop button.pi,.ordx .pop a.pi{justify-content:flex-start;gap:10px;min-height:46px;font-weight:600}.ordx .pop .pi .nzfl{flex:1;text-align:left}.ordx .pop .pd{text-transform:none;letter-spacing:0;font-size:12px;font-weight:700}' +
      '.ordxs{display:none}' +
      '.ordxb{display:flex;flex-direction:column;gap:12px;padding:16px 18px;border-radius:22px;background:rgba(214,160,40,.14);border:1px solid rgba(214,160,40,.34);margin:0 0 12px}' +
      '.ordxb .ordxt{display:flex;gap:12px;align-items:center}.ordxb b{font-size:16px}.ordxb .mu{font-size:14px;margin-top:2px}' +
      '.ordxb .ordxi{width:38px;height:38px;border-radius:50%;background:var(--cd);display:flex;align-items:center;justify-content:center;color:var(--wn);flex:none}' +
      '.ordxb .pw,.ordxb .pw>button{width:100%}.ordxb .pw>button{min-height:48px;border-radius:999px}' +
      '.ordxrows{display:flex;flex-direction:column;gap:12px}' +
      '.ordxrows .orow{display:grid;grid-template-columns:44px minmax(0,1fr) auto;gap:10px 12px;align-items:start;padding:16px 16px 12px;margin:0;border-radius:22px}' +
      '.ordxrows .orow .av{width:44px;height:44px;grid-row:1;grid-column:1}.ordxrows .orow .ob{grid-column:2;min-width:0}.ordxrows .orow .ob b{font-size:16px}.ordxrows .orow .op{grid-column:3;font-size:16px;font-weight:800}' +
      '.ordxm{grid-column:1/4;display:flex;align-items:center;gap:8px;flex-wrap:wrap}.ordxm .od{display:inline!important;font-size:13px}.ordxm .od.warn{font-weight:700;color:var(--wn)}' +
      '.ordxa{grid-column:1/3;display:flex;align-items:center;gap:8px;flex-wrap:wrap}.ordxe{grid-column:3;justify-self:end;align-self:center}' +
      '.ordx .orow .b2{min-height:40px;border-radius:999px;padding:0 14px;font-weight:600;border:1.5px solid var(--bd);background:var(--cd);color:var(--tx);display:inline-flex;align-items:center;gap:6px}' +
      '.ordx .orow .b2.ok{background:var(--pr);color:var(--pt);border-color:transparent;font-weight:800}' +
      '@media (min-width:640px){' +
      '.ordxc{flex-direction:row;flex-wrap:wrap;align-items:center}.ordxc .rgb{flex:0 0 380px;width:380px}.ordxc .sw{flex:1 1 240px;width:auto}' +
      '.ordxr{flex:1 1 100%;justify-content:space-between}.ordxr>.pw{flex:0 0 280px}.ordxr>button{flex:0 0 auto;padding:0 22px}' +
      '.ordxb{flex-direction:row;align-items:center;justify-content:space-between;padding:14px 18px}.ordxb .pw,.ordxb .pw>button{width:auto}.ordxb .pw>button{padding:0 20px}' +
      '.ordxrows{gap:0;background:var(--cd);border:1px solid var(--bd);border-radius:22px;padding:4px 20px;box-shadow:var(--shc,0 6px 18px rgba(29,42,34,.05))}' +
      'html.crm .ordxrows .orow{border:0;border-top:1px solid var(--bd);border-radius:0;box-shadow:none;background:none;padding:16px 0 12px}html.crm .ordxrows .orow:first-child{border-top:0}}' +
      '@media (min-width:1100px){' +
      'html.crm .ordxrows .orow{display:flex;align-items:center;gap:14px;padding:14px 0}' +
      '.ordxrows .orow .ob{flex:1}.ordxrows .orow .op{width:64px;text-align:right}.ordxm{width:122px;flex:none;flex-direction:column;align-items:flex-start;gap:4px}.ordxa{width:auto;min-width:168px;flex:none;flex-wrap:nowrap;justify-content:flex-end}.ordxe{flex:none}' +
      '.ordxc{flex-wrap:nowrap}.ordxr{display:contents}.ordxr>.pw{display:none}.ordxr>button{order:3;flex:0 0 auto}' +
      '.ordxg{display:grid;grid-template-columns:260px minmax(0,1fr);gap:16px;align-items:start}.ordxs{display:block}}' +
      '.ordxs .ordxsc{padding:12px;display:flex;flex-direction:column;gap:2px}.ordxs .ordxsh{font-size:13px;font-weight:700;color:var(--mu);padding:6px 14px}' +
      '.ordxs button{display:flex;align-items:center;gap:10px;min-height:46px;padding:0 14px;border-radius:14px;border:0;background:none;color:var(--tx);font:inherit;font-size:15px;font-weight:600;width:100%;text-align:left;cursor:pointer}' +
      '.ordxs button span{flex:1}.ordxs button b{color:var(--mu)}.ordxs button.on{background:var(--ac);color:var(--pr);font-weight:800}.ordxs button.on b{color:var(--pr)}' +
      '.ordx .empty{background:var(--cd);border:1px solid var(--bd);border-radius:22px;padding:26px 20px;text-align:center}';
    document.head.appendChild(st);
    var isT = function () { try { return R('ord').m === 'day' && inR('ord', today()); } catch (e) { return false; } };
    var ini = function (n) { return esc(String(n || 'R').trim().charAt(0).toUpperCase()); };
    var col = function (id) { try { return rCol(id); } catch (e) { return ''; } };
    function side() {
      var sc = ovScope();
      return '<div class="card ordxsc"><div class="ordxsh">Show</div>' + OV.map(function (v) {
        return '<button class="' + (ov === v[0] ? 'on' : '') + '" onclick="ov=\'' + v[0] + '\';drawO()"><span>' + v[1] + '</span><b>' + sc.filter(ovF[v[0]]).length + '</b></button>';
      }).join('') + '</div>';
    }
    var ob0 = ordBody;
    ordBody = function () {
      var h = ob0.apply(this, arguments);
      try {
        var t = document.createElement('template'); t.innerHTML = h;
        var f = t.content;
        // banner: orders without a rider
        var bn = f.querySelector('.bnr');
        if (bn) {
          var nb = bn.querySelector('b'), n = nb ? Number(nb.textContent) || 0 : 0, pw = bn.querySelector('.pw');
          var nw = document.createElement('div'); nw.className = 'ordxb';
          nw.innerHTML = '<div class="ordxt"><span class="ordxi">' + ic('truck', 19) + '</span><div><b>' + n + (n === 1 ? ' order needs' : ' orders need') + ' a rider</b><div class="mu">Give ' + (n === 1 ? 'it to someone so it can' : 'them to someone so they can') + ' go out.</div></div></div>' + (pw ? pw.outerHTML : '');
          bn.replaceWith(nw);
        }
        // order cards
        var rows = [].slice.call(f.querySelectorAll('.orow'));
        if (rows.length) {
          var box = document.createElement('div'); box.className = 'ordxrows';
          rows[0].before(box);
          rows.forEach(function (r) {
            var kids = [].slice.call(r.children), by = function (c) { return kids.filter(function (k) { return k.classList.contains(c); })[0]; };
            var av = by('av'), ob = by('ob'), op = by('op'), sp = by('sp'), od = by('od');
            var rest = kids.filter(function (k) { return [av, ob, op, sp, od].indexOf(k) < 0; });
            var mv = rest.length ? rest[rest.length - 1] : null, acts = rest.slice(0, -1);
            var m = document.createElement('div'); m.className = 'ordxm';
            if (sp) m.appendChild(sp); if (od) m.appendChild(od);
            var a = document.createElement('div'); a.className = 'ordxa'; acts.forEach(function (x) { a.appendChild(x); });
            var e = document.createElement('div'); e.className = 'ordxe'; if (mv) e.appendChild(mv);
            r.textContent = '';
            [av, ob, op, m, a, e].forEach(function (x) { if (x) r.appendChild(x); });
            box.appendChild(r);
          });
          // assign menu: avatars
          [].slice.call(box.querySelectorAll('.pop[id^="ra-"]')).forEach(function (p) {
            [].slice.call(p.querySelectorAll('button.pi')).forEach(function (b) {
              var mm = /assignTo\('[^']*','([^']*)'\)/.exec(b.getAttribute('onclick') || ''), nm = b.textContent;
              if (mm) b.innerHTML = '<span class="nzav s" style="background:' + col(mm[1]) + '">' + ini(nm) + '</span><span class="nzfl">' + esc(nm) + '</span>';
            });
            p.insertAdjacentHTML('afterbegin', '<div class="pd" style="border-top:0;margin-top:0">Give this order to</div>');
          });
          // row menu: icons and short names
          [].slice.call(box.querySelectorAll('.pop[id^="rm-"]')).forEach(function (p) {
            var x = p.innerHTML;
            x = x.replace('>WhatsApp: getting ready</a>', '>' + ic('chat', 16) + 'Getting ready</a>')
              .replace('>WhatsApp: out for delivery</a>', '>' + ic('chat', 16) + 'Out for delivery</a>')
              .replace('>Mark as delayed</button>', '>' + ic('clock', 16) + 'Mark as delayed…</button>')
              .replace('>Cancel order</button>', '>' + ic('x', 16) + 'Cancel order</button>')
              .replace('>Delete order</button>', '>' + ic('trash', 16) + 'Delete order</button>')
              .replace(/(<button class="pi (?:on)?" onclick="assignTo\([^)]*\)">)([^<]*)(<svg[\s\S]*?<\/svg>)?<\/button>/g, function (m0, a0, nm, chk) { return a0 + ic('users', 16) + '<span class="nzfl">' + nm + '</span>' + (chk || '') + '</button>'; });
            p.innerHTML = x;
          });
        }
        // nothing today
        var em = f.querySelector('.empty');
        if (em && em.querySelector('button[onclick^="openPlan"]')) {
          var today1 = isT();
          em.className = 'nzde'; em.removeAttribute('style');
          em.innerHTML = '<span class="nzdi">' + ic('receipt', 26) + '</span><b>' + (today1 ? 'No orders today' : 'No orders in this period') + '</b><div class="mu">' + (!S.c.length ? 'Add a customer first, then plan today’s meal.' : 'Orders appear here when you apply a daily meal plan.') + '</div>' + (!S.c.length ? '<button onclick="nzd.add()">Add a customer</button><button class="s" onclick="openPlan(today())">Plan today’s meal</button>' : '<button onclick="openPlan(today())">Plan today’s meal</button>');
        }
        return t.innerHTML;
      } catch (e) { return h; }
    };
    var oo = orders;
    orders = function () {
      var h = oo.apply(this, arguments);
      try {
        var t = document.createElement('template'); t.innerHTML = h;
        var f = t.content, top = f.querySelector('.top'), otb = f.querySelector('.otb'), ol = f.querySelector('#ol');
        if (!top || !otb || !ol) return h;
        var plan = top.querySelector('button'), sw = otb.querySelector('.sw'), fl = otb.querySelector('#nzof'), rg = otb.querySelector('.rgb');
        if (!plan || !sw || !rg) return h;
        var n = ovScope().length, sub = (n ? n + (n === 1 ? ' order' : ' orders') : 'No orders') + (isT() ? ' today' : '');
        var w = document.createElement('div'); w.className = 'ordx';
        w.innerHTML = '<div class="ordxh"><h1>Orders</h1><div class="mu">' + sub + '</div></div><div class="ordxc"><div class="ordxr"></div></div><div class="ordxg"><div class="ordxs" id="ordxs">' + side() + '</div></div>';
        var c = w.querySelector('.ordxc'), r = w.querySelector('.ordxr');
        c.insertBefore(rg, r); c.insertBefore(sw, r);
        if (fl) r.appendChild(fl); r.appendChild(plan);
        w.querySelector('.ordxg').appendChild(ol);
        var out = document.createElement('div'); out.appendChild(w);
        top.remove(); otb.remove();
        f.appendChild(w);
        return t.innerHTML;
      } catch (e) { return h; }
    };
    var od0 = drawO;
    drawO = function () {
      od0.apply(this, arguments);
      try { var s = document.getElementById('ordxs'); if (s) s.innerHTML = side(); } catch (e) {}
    };
    // the "receipt" and "x" icons, if the app does not have them yet
    try { if (typeof P === 'object') { if (!P.receipt) P.receipt = '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'; if (!P.x) P.x = '<path d="M6 6l12 12M18 6L6 18"/>'; } } catch (e) {}
  })();
  // ---------- Settings: Import from Excel (old orders of one customer) ----------
  (function () {
    if (typeof settingsV !== 'function') return;
    var st = document.createElement('style');
    st.textContent =
      '.nzim{max-width:720px;margin:0 auto}.nzim .nzimb{display:inline-flex;align-items:center;gap:6px;background:none;border:0;color:var(--pr);font:inherit;font-weight:700;min-height:40px;padding:0;cursor:pointer}' +
      '.nzim h1{margin:4px 0 4px}.nzim .card{margin:0 0 14px;padding:16px 18px}' +
      '.nzim .nzimh{display:flex;align-items:center;gap:12px;margin-bottom:10px}.nzim .nzimh b{font-size:17px}' +
      '.nzim .nzimi{width:40px;height:40px;border-radius:50%;background:var(--ac);color:var(--pr);display:flex;align-items:center;justify-content:center;flex:none}' +
      '.nzim .nzimc{margin-left:auto;font-size:13px;font-weight:700;padding:4px 12px;border-radius:999px;background:var(--ac);color:var(--pr);white-space:nowrap}.nzim .nzimc.w{background:rgba(214,160,40,.18);color:var(--wn)}' +
      '.nzim .nzimr{display:flex;gap:10px;margin-top:12px}.nzim .nzimr button{flex:1;min-height:48px;border-radius:999px;font-weight:700}' +
      '.nzim .nzimr button.off{background:var(--cd);color:var(--tx);border:1.5px solid var(--bd)}' +
      '.nzim .nzimw{margin-top:12px;padding:14px;border-radius:16px;background:rgba(214,160,40,.14);border:1px solid rgba(214,160,40,.34)}.nzim .nzimw .nzimr{margin-top:10px}' +
      '.nzim select,.nzim input[type=date]{width:100%;min-height:48px;border-radius:999px;margin-top:10px;padding:0 16px}' +
      'html.crm .nzim table{width:100%;min-width:0;border-collapse:collapse;font-size:14px;margin-top:6px}html.crm .nzim th{background:none;text-align:left;font-size:12px;text-transform:none;letter-spacing:0;color:var(--mu);font-weight:700;padding:6px 0;border-top:0;border-bottom:1px solid var(--bd)}' +
      'html.crm .nzim tbody tr:hover{background:none}html.crm .nzim td{padding:12px 0;border-bottom:1px solid var(--bd);vertical-align:top;white-space:normal}.nzim th:nth-child(n+2),.nzim td:nth-child(n+2){text-align:right}.nzim td:last-child{font-weight:800}' +
      '.nzim .nzimt{display:inline-block;margin-top:4px;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;background:rgba(214,160,40,.18);color:var(--wn)}.nzim .nzimt.s{background:var(--ac);color:var(--mu)}' +
      '.nzim .nzimtot{display:flex;justify-content:space-between;margin-top:12px;font-weight:800;font-size:16px}' +
      '.nzim .nzimgo{width:100%;min-height:56px;border-radius:999px;font-size:16px;font-weight:800;justify-content:center}' +
      '.nzim .nzimn{text-align:center;color:var(--mu);font-size:14px;margin:10px 0 24px}' +
      '.nzim .nzime{color:var(--wn);font-weight:600;margin:8px 0 0}';
    document.head.appendChild(st);
    var MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    function pDate(v) {
      v = String(v == null ? '' : v).trim(); if (!v) return '';
      var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v); if (m) return m[1] + '-' + m[2] + '-' + m[3];
      m = /^(\d{1,2})[-\/. ]([A-Za-z]{3})[A-Za-z]*[-\/. ,]*(\d{2,4})$/.exec(v);
      if (m && MON[m[2].toLowerCase()]) { var y = +m[3]; if (y < 100) y += 2000; return y + '-' + p2(MON[m[2].toLowerCase()]) + '-' + p2(+m[1]); }
      m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})$/.exec(v);
      if (m) { var y2 = +m[3]; if (y2 < 100) y2 += 2000; return y2 + '-' + p2(+m[2]) + '-' + p2(+m[1]); }
      return '';
    }
    var num = function (v) { var n = Number(String(v == null ? '' : v).replace(/[₹,\s]/g, '')); return isFinite(n) ? n : 0; };
    var fdt = function (d) { try { return new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); } catch (e) { return d; } };
    var fsh = function (d) { try { return new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); } catch (e) { return d; } };
    var norm = function (n) { return String(n || '').toLowerCase().replace(/\s+(sir|madam|mam|anna|akka)$/i, '').replace(/[^a-z0-9]/g, ''); };
    var XL = null;
    function loadX() {
      if (window.XLSX) return Promise.resolve(window.XLSX);
      if (XL) return XL;
      XL = new Promise(function (res, rej) {
        var s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
        s.onload = function () { window.XLSX ? res(window.XLSX) : rej(new Error('x')); };
        s.onerror = function () { XL = null; rej(new Error('net')); };
        document.head.appendChild(s);
      });
      return XL;
    }
    function parse(rows) {
      var hi = -1, i, j;
      for (i = 0; i < Math.min(rows.length, 15); i++) {
        var cells = (rows[i] || []).map(function (c) { return String(c == null ? '' : c).trim().toLowerCase(); });
        if (cells.some(function (c) { return /^date/.test(c); }) && cells.some(function (c) { return /meal/.test(c); })) { hi = i; break; }
      }
      if (hi < 0) return { err: 'I could not find the "Date" and "Meal Price" columns in this file.' };
      var H = rows[hi].map(function (c) { return String(c == null ? '' : c).trim().toLowerCase(); });
      var col = function (re) { for (var k = 0; k < H.length; k++) if (re.test(H[k])) return k; return -1; };
      var cD = col(/^date/), cN = col(/customer|^name/), cM = col(/meal/), cK = col(/drink/), cT = col(/total/);
      var out = [], fileTotal = null;
      for (i = hi + 1; i < rows.length; i++) {
        var r = rows[i] || [], d = pDate(r[cD]);
        if (!d) {
          var txt = r.map(function (c) { return String(c == null ? '' : c); }).join(' ');
          if (/total/i.test(txt)) { for (j = r.length - 1; j >= 0; j--) { var t = num(r[j]); if (t) { fileTotal = t; break; } } }
          continue;
        }
        var meal = cM >= 0 ? num(r[cM]) : 0, drink = cK >= 0 ? num(r[cK]) : 0, tot = cT >= 0 && String(r[cT] || '').trim() !== '' ? num(r[cT]) : meal + drink;
        if (!meal && !drink && !tot) continue;
        out.push({ date: d, meal: meal, drink: drink, tot: tot, name: cN >= 0 ? String(r[cN] || '').trim() : '' });
      }
      if (!out.length) return { err: 'I found the columns but no orders with a date.' };
      var title = ''; for (i = 0; i < hi; i++) { var tt = (rows[i] || []).filter(function (c) { return String(c || '').trim(); })[0]; if (tt) { title = String(tt).trim(); break; } }
      return { rows: out, fileTotal: fileTotal, title: title };
    }
    function mainName(rows, title) {
      var cnt = {}, best = '', bn = 0;
      rows.forEach(function (r) { if (r.name) { cnt[r.name] = (cnt[r.name] || 0) + 1; if (cnt[r.name] > bn) { bn = cnt[r.name]; best = r.name; } } });
      return best || String(title || '').replace(/\s+(sir|madam)$/i, '').replace(/\w\S*/g, function (w) { return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(); });
    }
    function findMatch(name) {
      var k = norm(name); if (!k) return '';
      var c = S.c.filter(function (x) { return norm(x.name) === k; })[0] || S.c.filter(function (x) { var y = norm(x.name); return y && (y.indexOf(k) === 0 || k.indexOf(y) === 0); })[0];
      return c ? c.id : '';
    }
    window.nzImp = null;
    function usable() {
      var I = window.nzImp, cid = I.cmode === 'match' ? I.cmatch : '';
      var own = {}; if (cid) S.o.forEach(function (o) { if (o.cid === cid) own[o.date] = 1; });
      return I.rows.map(function (r) {
        var diff = !!r.name && norm(r.name) !== norm(I.main), st = 'ok';
        if (diff && !I.same) st = 'skip'; else if (own[r.date]) st = 'dup';
        return { r: r, diff: diff, st: st };
      });
    }
    window.nzImpPick = function (inp, from) {
      var f = inp.files && inp.files[0], e = document.getElementById('nzime'); if (!f) return;
      if (e) e.textContent = 'Reading the file…';
      loadX().then(function (X) {
        return new Promise(function (res, rej) {
          var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.onerror = function () { rej(new Error('read')); }; fr.readAsArrayBuffer(f);
        }).then(function (buf) {
          var wb = X.read(buf, { type: 'array', cellDates: true, dateNF: 'yyyy-mm-dd' });
          var ws = wb.Sheets[wb.SheetNames[0]];
          var rows = X.utils.sheet_to_json(ws, { header: 1, raw: false, dateNF: 'yyyy-mm-dd', defval: '' });
          var P = parse(rows);
          if (P.err) { if (e) e.textContent = P.err; inp.value = ''; return; }
          var main = mainName(P.rows, P.title), mid = findMatch(main);
          window.nzImp = { from: from || '', file: f.name, rows: P.rows, fileTotal: P.fileTotal, main: main, cmode: mid ? 'match' : 'new', cmatch: mid, same: true, paid: true, pdate: P.rows.map(function (r) { return r.date; }).sort().pop() };
          tab = 'settings'; render(); window.scrollTo(0, 0);
        });
      }).catch(function (er) {
        if (e) e.textContent = er && er.message === 'net' ? 'Could not load the Excel reader. Check your internet and try again.' : 'I could not read this file. Please save it as .xlsx and try again.';
        inp.value = '';
      });
    };
    window.nzImpSet = function (k, v) { var I = window.nzImp; if (!I) return; I[k] = v; if (k === 'cmode' && v === 'match' && !I.cmatch && S.c.length) I.cmatch = (S.c[0] || {}).id || ''; render(); };
    window.nzImpBack = function () { var fr = window.nzImp && window.nzImp.from; window.nzImp = null; if (fr === 'add') { tab = 'customers'; cv.v = 'add'; } render(); window.scrollTo(0, 0); };
    window.nzImpGo = function () {
      var I = window.nzImp; if (!I) return;
      var U = usable().filter(function (u) { return u.st === 'ok'; });
      if (!U.length) return;
      var cid = I.cmode === 'match' ? I.cmatch : '';
      if (I.cmode === 'match' && !cid) return;
      var total = U.reduce(function (a, u) { return a + u.r.tot; }, 0), pd = I.paid ? (document.getElementById('nzimd') ? document.getElementById('nzimd').value : '') || I.pdate : '';
      var name = I.main, lastId = '';
      window.nzImp = null;
      act(U.length + (U.length === 1 ? ' order' : ' orders') + ' imported', function () {
        var c = cid ? cby(cid) : null;
        if (!c) {
          c = { id: uid(), num: 'C' + String(++S.seq).padStart(3, '0'), name: name, phone: '', email: '', addr: '', addrs: [], kind: 'Customer', pay: 'Postpaid', note: 'Added from an Excel import', st: 'Active', log: [], hol: [], hist: [] };
          lg(c, 'Customer added from Excel'); S.c.unshift(c);
        }
        lastId = c.id;
        U.slice().sort(function (a, b) { return String(b.r.date).localeCompare(String(a.r.date)); }).forEach(function (u) {
          var items = [u.r.meal ? 'Salad: Meal' : '', u.r.drink ? 'Drink: Drink' : ''].filter(Boolean).join(' + ') || 'Order';
          var o = { id: uid(), cid: c.id, items: items, date: u.r.date, amt: u.r.tot, status: 'Delivered', sid: '', pl: '' };
          if (u.r.meal) o.mpr = u.r.meal; if (u.r.drink) o.dpr = u.r.drink;
          S.o.unshift(o);
        });
        lg(c, U.length + (U.length === 1 ? ' old order' : ' old orders') + ' imported from Excel (' + inr(total) + ')');
        if (pd) S.t.unshift({ id: uid(), type: 'Income', k: 'Customer payment', meth: 'Cash', n: 'Imported from Excel', amt: total, date: pd, cid: c.id, cat: 'Payment from ' + c.name + ' (Cash, imported from Excel)' });
      });
      try { if (lastId) { tab = 'customers'; openP(lastId); } } catch (e) {}
    };
    function page() {
      var I = window.nzImp, U = usable(), ok = U.filter(function (u) { return u.st === 'ok'; });
      var dts = I.rows.map(function (r) { return r.date; }).sort(), tot = ok.reduce(function (a, u) { return a + u.r.tot; }, 0);
      var sum = I.rows.reduce(function (a, r) { return a + r.tot; }, 0), match = I.fileTotal == null ? null : Math.abs(I.fileTotal - sum) < 0.5;
      var rng = dts.length ? (dts[0] === dts[dts.length - 1] ? fsh(dts[0]) : fsh(dts[0]) + ' – ' + fsh(dts[dts.length - 1]) + ' ' + dts[dts.length - 1].slice(0, 4)) : '';
      var chip = '<span class="nzimc' + (match === false ? ' w' : '') + '">' + (match === false ? 'File total ' + inr(I.fileTotal) + ' · rows ' + inr(sum) : '✓ ' + inr(sum)) + '</span>';
      var found = I.cmode === 'match' && I.cmatch ? cby(I.cmatch) : null, ex = findMatch(I.main), exc = ex ? cby(ex) : null;
      var cust = '<div class="card"><div class="nzimh"><span class="nzimi">' + ic('users', 20) + '</span><b>Customer</b></div>' +
        '<div>' + (exc ? 'We found <b>' + esc(exc.name) + '</b> in your customers.' : '“' + esc(I.main) + '” isn’t in your customers yet.') + '</div>' +
        '<div class="nzimr"><button class="' + (I.cmode === 'new' ? '' : 'off') + '" onclick="nzImpSet(\'cmode\',\'new\')">' + (I.cmode === 'new' ? ic('check', 16) + ' ' : '') + 'Add as new</button><button class="' + (I.cmode === 'match' ? '' : 'off') + '" onclick="nzImpSet(\'cmode\',\'match\')">' + (I.cmode === 'match' ? ic('check', 16) + ' ' : '') + (exc ? 'Use existing' : 'Match to existing') + '</button></div>' +
        (I.cmode === 'match' ? '<select aria-label="Choose customer" onchange="nzImpSet(\'cmatch\',this.value)"><option value="">Choose a customer…</option>' + S.c.slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); }).map(function (c) { return '<option value="' + c.id + '"' + (c.id === I.cmatch ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select>' : '');
      var diffs = U.filter(function (u) { return u.diff; });
      if (diffs.length) {
        var names = {}; diffs.forEach(function (u) { names[u.r.name] = 1; });
        cust += '<div class="nzimw">' + (diffs.length === 1 ? 'The row on ' + fdt(diffs[0].r.date) : diffs.length + ' rows') + ' says <b>“' + Object.keys(names).map(esc).join('”, “') + '”</b>. Is that the same person?' +
          '<div class="nzimr"><button class="' + (I.same ? '' : 'off') + '" onclick="nzImpSet(\'same\',true)">' + (I.same ? ic('check', 16) + ' ' : '') + 'Yes, same</button><button class="' + (I.same ? 'off' : '') + '" onclick="nzImpSet(\'same\',false)">' + (I.same ? '' : ic('check', 16) + ' ') + 'No</button></div></div>';
      }
      cust += '</div>';
      var anyDrink = I.rows.some(function (r) { return r.drink; });
      var mm = I.rows.filter(function (r) { return r.meal; })[0], dd = I.rows.filter(function (r) { return r.drink; })[0];
      var table = '<div class="card"><div class="nzimh"><span class="nzimi">' + ic('check', 20) + '</span><div><b>Orders found</b><div class="mu" style="font-size:13px">The “Day” column isn’t needed, so it’s skipped.</div></div></div><table><thead><tr><th>Date</th><th>Meal</th>' + (anyDrink ? '<th>Drink</th>' : '') + '<th>Total</th></tr></thead><tbody>' +
        U.map(function (u) {
          var tag = u.st === 'dup' ? '<span class="nzimt s">Already in your CRM</span>' : u.st === 'skip' ? '<span class="nzimt s">Skipped</span>' : (u.diff ? '<span class="nzimt">' + esc(u.r.name) + '</span>' : '');
          return '<tr style="' + (u.st !== 'ok' ? 'opacity:.5' : '') + '"><td>' + fdt(u.r.date) + (tag ? '<br>' + tag : '') + '</td><td>' + (u.r.meal ? inr(u.r.meal) : '—') + '</td>' + (anyDrink ? '<td>' + (u.r.drink ? inr(u.r.drink) : '—') + '</td>' : '') + '<td>' + inr(u.r.tot) + '</td></tr>';
        }).join('') + '</tbody></table><div class="nzimtot"><span>Total</span><span>' + inr(tot) + '</span></div><div class="mu" style="font-size:13px;margin-top:6px">Old prices are kept' + (mm ? ' (' + inr(mm.meal) + ' meal' + (dd ? ', ' + inr(dd.drink) + ' drink' : '') + ')' : '') + '. Today’s price is not used for these.</div></div>';
      var pay = ok.length ? '<div class="card"><div class="nzimh"><span class="nzimi">' + ic('wallet', 20) + '</span><b>Has ' + esc(I.main) + ' paid this ' + inr(tot) + '?</b></div>' +
        '<div class="nzimr" style="margin-top:0"><button class="' + (I.paid ? '' : 'off') + '" onclick="nzImpSet(\'paid\',true)">' + (I.paid ? ic('check', 16) + ' ' : '') + 'Already paid</button><button class="' + (I.paid ? 'off' : '') + '" onclick="nzImpSet(\'paid\',false)">' + (I.paid ? '' : ic('check', 16) + ' ') + 'Still owes</button></div>' +
        (I.paid ? '<label for="nzimd" style="margin-top:12px;display:block">Payment date</label><input id="nzimd" type="date" value="' + I.pdate + '" onchange="nzImp.pdate=this.value"><div class="mu" style="font-size:13px;margin-top:6px">It is saved as a Cash payment.</div>' : '') + '</div>' : '';
      var blocked = !ok.length || (I.cmode === 'match' && !I.cmatch);
      var btn = '<button class="nzimgo" ' + (blocked ? 'disabled' : '') + ' onclick="nzImpGo()">' + ic('check', 18) + ' ' + (ok.length ? 'Add ' + ok.length + (ok.length === 1 ? ' order' : ' orders') : 'Nothing new to add') + '</button><div class="nzimn">Nothing you already have is changed.</div>';
      return '<div class="nzim"><button class="nzimb" onclick="nzImpBack()">' + ic('chev', 16).replace('<svg', '<svg style="transform:rotate(180deg)"') + (I.from === 'add' ? 'Add customer' : 'Settings') + '</button><h1>Import from Excel</h1><div class="mu" style="margin-bottom:14px">Check everything before it’s added.</div>' +
        '<div class="card"><div class="nzimh" style="margin:0"><span class="nzimi">' + ic('copy', 20) + '</span><div style="min-width:0"><b style="word-break:break-all">' + esc(I.file) + '</b><div class="mu" style="font-size:13px">' + I.rows.length + (I.rows.length === 1 ? ' order' : ' orders') + ' · ' + rng + '</div></div>' + chip + '</div></div>' + cust + table + pay + btn + '</div>';
    }
    function card(from) {
      var add = from === 'add';
      return '<div class="card" id="nzimcard"><div class="fsh">' + ic('plus', 18) + '<b>' + (add ? 'Have an old Excel sheet?' : 'Import from Excel') + '</b></div><div class="mu" style="margin:0 0 10px">' + (add ? 'Skip typing. Import a customer and their old orders from Excel. You check everything first.' : 'Add old orders from an Excel sheet. You check everything first, and nothing you already have is changed.') + '</div>' +
        '<div class="row"><button' + (add ? ' class="s"' : '') + ' onclick="document.getElementById(\'nzimf\').click()">Import from Excel</button></div><input id="nzimf" type="file" accept=".xlsx,.xls,.csv" hidden onchange="nzImpPick(this' + (add ? ",'add'" : '') + ')"><p class="mu" id="nzime" style="margin:8px 0 0"></p></div>';
    }
    if (typeof addV === 'function') {
      var a0 = addV;
      addV = function () {
        var h = a0.apply(this, arguments);
        try { return h.replace('<div class="card fcard">', card('add') + '<div class="card fcard">'); } catch (e) { return h; }
      };
    }
    var o0 = settingsV;
    settingsV = function () {
      if (window.nzImp) { try { return page(); } catch (e) { window.nzImp = null; } }
      var h = o0.apply(this, arguments);
      try { return h.replace('<div class="setg"><div class="stack">', '<div class="setg"><div class="stack">' + card()); } catch (e) { return h; }
    };
  })();
  /* ===== Customer calendar: edit any day (meal, delivery, payments) ===== */
  (function () {
    if (typeof mcInfo !== 'function' || typeof openPay !== 'function' || typeof mcCard !== 'function') return;
    var st = document.createElement('style');
    st.textContent = '#md .nzcd{max-width:520px;max-height:92vh;overflow:auto}#md .nzcd h2{margin:0}' +
      '.nzcd .nzcdh{display:flex;align-items:center;gap:8px;margin:6px 0 0;flex-wrap:wrap}.nzcd .nzcdc{font-size:12px;font-weight:700;padding:3px 10px;border-radius:999px;background:var(--ac);color:var(--pr)}' +
      '.nzcd .nzcds{border-top:1px solid var(--bd);padding-top:14px;margin-top:14px}.nzcd .nzcds>b{display:block;font-size:15px;margin-bottom:6px}' +
      '.nzcd .nzcdg{display:grid;grid-template-columns:1fr 1fr;gap:10px}.nzcd label{display:block;font-size:13px;font-weight:600;margin:10px 0 4px}' +
      '.nzcd input,.nzcd select{width:100%;min-height:46px;border-radius:14px;box-sizing:border-box}' +
      '.nzcd .nzcdt{display:flex;justify-content:space-between;font-weight:800;margin-top:10px}' +
      '.nzcd .nzcdp{display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--bd)}.nzcd .nzcdp>div{flex:1;min-width:0}' +
      '.nzcd .nzcdw{width:100%;min-height:46px;margin-top:10px;border-radius:999px}' +
      '.nzcd .nzcdx{color:var(--wn);font-weight:700;background:none;border:0;min-height:44px;padding:0;cursor:pointer;margin-top:6px}' +
      '.nzcd .nzcdf{display:flex;gap:10px;margin-top:18px}.nzcd .nzcdf button{flex:1;min-height:52px;border-radius:999px;font-weight:800}' +
      '.nzcd .nzcdb{margin-top:8px}.nzcd .nzcdb+.nzcdb{border-top:1px dashed var(--bd);padding-top:8px;margin-top:14px}' +
      '.nzcd .nzcdk{display:flex;align-items:center;gap:10px;margin-top:12px;font-weight:600}.nzcd .nzcdk input{width:22px;min-height:22px;height:22px;flex:none}.nzcd .nzcdn{margin-top:8px;font-size:13px;color:var(--mu)}' +
      '.nzcd .nzdw{display:flex;gap:5px;margin-top:10px}.nzcd .nzdw button{flex:1;min-width:0;min-height:44px;padding:0;border-radius:999px;font-size:13px;font-weight:700;background:var(--cd);color:var(--tx);border:1.5px solid var(--bd)}.nzcd .nzdw button.on{background:var(--ac);border-color:var(--pr);color:var(--pr);font-weight:800}' +
      '.mci .cpa button:not(.s){margin-right:8px}';
    document.head.appendChild(st);

    var LB = { 'New': 'Planned', 'Preparing': 'Preparing', 'Out for delivery': 'Out for delivery', 'Delivered': 'Delivered', 'Delayed': 'Delayed', 'Rejected': 'Cancelled' };
    var D = null, delArm = '';
    function split(it) {
      var s = String(it || ''), free = s.indexOf(FREE_TAG) >= 0; s = s.replace(FREE_TAG, '');
      var dm = /(?:^|\+\s*)Drink:\s*(.*)$/.exec(s), mm = /^Salad:\s*(.*?)\s*(?:\+\s*Drink:.*)?$/.exec(s);
      if (!dm && !mm) return { raw: true, m: s, d: '', free: free };
      return { raw: false, m: mm ? mm[1] : '', d: dm ? dm[1] : '', free: free };
    }
    function nm(x) { return Number(x) > 0 ? Number(x) : 0; }
    function block(o, c, k) {
      var id = o ? o.id : 'new', p = o ? split(o.items) : { raw: false, m: '', d: '', free: false };
      var mp = o ? (o.mpr != null ? o.mpr : (o.dpr != null ? Math.max(0, (o.amt || 0) - o.dpr) : (o.amt || 0))) : (c.pm || ''), dp = o ? (o.dpr != null ? o.dpr : 0) : (c.pd || '');
      var stt = o ? o.status : (k < today() ? 'Delivered' : 'New');
      var items = p.raw ? '<label>Meal</label><input class="nzcd-m" value="' + esc(p.m) + '">' : '<label>Meal name</label><input class="nzcd-m" value="' + esc(p.m) + '" placeholder="e.g. Veg bowl"><label>Drink name (optional)</label><input class="nzcd-d" value="' + esc(p.d) + '" placeholder="e.g. Lemon juice">';
      var rid = o ? o.sid : '';
      return '<div class="nzcdb" data-o="' + esc(id) + '">' + items +
        '<div class="nzcdg"><div><label>Meal price (₹)</label><input class="nzcd-mp" type="number" inputmode="decimal" min="0" value="' + esc(mp) + '" oninput="nzCdT(this)"></div><div><label>Drink price (₹)</label><input class="nzcd-dp" type="number" inputmode="decimal" min="0" value="' + (dp === 0 ? '' : esc(dp)) + '" oninput="nzCdT(this)"></div></div>' +
        '<div class="nzcdt"><span>Total for this day</span><span class="nzcd-tt">' + inr(nm(mp) + nm(dp)) + '</span></div>' +
        '<div class="nzcdg"><div><label>Status</label><select class="nzcd-s">' + ST.map(function (x) { return '<option value="' + x + '"' + (x === stt ? ' selected' : '') + '>' + LB[x] + '</option>'; }).join('') + '</select></div>' +
        '<div><label>Delivery person</label><select class="nzcd-r"><option value="">Not assigned</option>' + S.d.map(function (d) { return '<option value="' + d.id + '"' + (d.id === rid ? ' selected' : '') + '>' + esc(d.name) + '</option>'; }).join('') + '</select></div></div>' +
        (o ? '<label>Day of this meal</label><input class="nzcd-dt" type="date" value="' + esc(o.date) + '"><div class="mu" style="font-size:12px;margin-top:4px">Change the day to move this meal.</div>' +
          '<button class="nzcdx" onclick="nzDayDel(\'' + o.id + '\')">' + (delArm === o.id ? 'Tap again to delete this meal' : 'Delete this meal') + '</button>' : '') + '</div>';
    }
    function draw() {
      var c = cby(D.cid); if (!c) return closeMd();
      var k = D.k, os = S.o.filter(function (o) { return o.cid === c.id && o.date === k; }), hol = (c.hol || []).indexOf(k) >= 0;
      var cov = (window.nzPayCover ? window.nzPayCover(c, k) : []);
      var ps = S.t.filter(function (t) { return t.cid === c.id && (cov.indexOf(t.id) >= 0 || (t.type === 'Income' && (t.date === k || (window.nzPayDay && window.nzPayDay(t) === k)))); });
      var body = os.length ? os.map(function (o) { return block(o, c, k); }).join('') : (D.add ? block(null, c, k) : '<div class="mu" style="margin:2px 0 8px">No meal on this day.</div><button class="s nzcdw" onclick="nzDayAdd()">' + ic('plus', 16) + ' Add a meal on this day</button>');
      var pay = ps.map(function (x) {
        var sh = window.nzPayShare ? window.nzPayShare(c, k, x.id) : 0, part = sh > 0 && sh < (Number(x.amt) || 0) - 0.01;
        var lab = part ? '<b>' + inr(sh) + '</b> <span class="mu">of ' + inr(x.amt) + '</span>' : '<b>' + inr(x.amt) + '</b>';
        var sub = esc(x.meth || 'Payment') + (x.n ? ' · ' + esc(x.n) : '') + (x.date !== k ? ' · paid on ' + esc(fd(x.date)) : '');
        var ed = part ? 's' : 'e', dl = part ? 'x' : 'd', arm = part && payArm === x.id;
        return '<div class="nzcdp"><div>' + lab + '<div class="mu" style="font-size:13px">' + sub + (part ? ' · only this day' : '') + '</div></div><button class="ib" aria-label="Edit payment" onclick="nzDayPay(\'' + ed + '\',\'' + x.id + '\')">' + ic('edit', 18) + '</button><button class="ib nzdel" aria-label="' + (part ? 'Remove this day\'s payment' : 'Delete payment') + '" style="' + (arm ? 'width:auto;padding:0 12px;font-weight:700' : '') + '" onclick="nzDayPay(\'' + dl + '\',\'' + x.id + '\')">' + (arm ? 'Tap again' : ic('trash', 18)) + '</button></div>';
      }).join('');
      var chip = os.length ? '<span class="nzcdc">' + LB[os[0].status] + '</span>' : hol ? '<span class="nzcdc">Skip day</span>' : '';
      $('#md').innerHTML = '<div class="mdc nzcd" role="dialog" aria-labelledby="mdt"><h2 id="mdt">' + esc(cpD(k)) + '</h2><div class="nzcdh"><span class="mu">' + esc(c.name) + '</span>' + chip + '</div>' +
        '<div class="nzcds" style="border:0;padding:0;margin-top:8px"><b>Meal and delivery</b>' + body + '</div>' +
        ((os.length || D.add) ? '<div class="nzcds"><b>Apply to more days</b><div class="mu" style="font-size:13px">Pick a start and an end date, then the days of the week. The meal above is added to the ticked days in between.</div><div class="nzcdg"><div><label for="nzcdf">From</label><input id="nzcdf" type="date" value="' + k + '" oninput="nzCdN()"></div><div><label for="nzcdt">To</label><input id="nzcdt" type="date" value="' + k + '" oninput="nzCdN()"></div></div>' + dwHtml('a') + '<label class="nzcdk"><input id="nzcdr" type="checkbox"> Also replace meals that already exist</label><div class="nzcdn" id="nzcdn">Only this day.</div></div>' : '') +
        '<div class="nzcds"><b>Payments on this day</b>' + (pay || '<div class="mu">No payment on this day.</div>') + '<button class="s nzcdw" onclick="nzDayPay(\'n\')">' + ic('plus', 16) + ' Record a payment for this day</button></div>' +
        '<div class="nzcds"><b>Skip day</b><div class="mu" style="font-size:13px">A skip day means no delivery and no charge.</div><div class="nzcdg" style="margin-top:6px"><div><label for="nzcdf2">From</label><input id="nzcdf2" type="date" value="' + k + '"></div><div><label for="nzcdt2">To</label><input id="nzcdt2" type="date" value="' + k + '"></div></div>' + dwHtml('h') + '<button class="s nzcdw" onclick="nzDayHol()">' + (hol ? 'Remove skip day' : 'Mark as skip day') + '</button></div>' +
        '<div class="nzcdf"><button class="s" onclick="closeMd()">Cancel</button><button onclick="nzDaySave()">Save changes</button></div></div>';
      $('#md').hidden = false;
    }
    window.nzDayEdit = function (cid, k) { D = { cid: cid, k: k, add: false }; delArm = ''; payArm = ''; DW.a = [1, 1, 1, 1, 1, 1, 0]; DW.h = [1, 1, 1, 1, 1, 1, 0]; draw(); };
    window.nzDayAdd = function () { D.add = true; draw(); };
    window.nzCdT = function (el) {
      var b = el.closest('.nzcdb'); if (!b) return;
      var t = b.querySelector('.nzcd-tt'); if (t) t.textContent = inr(nm(b.querySelector('.nzcd-mp').value) + nm(b.querySelector('.nzcd-dp').value));
    };
    /* read every meal block on the sheet; returns {err} or {list} */
    function read() {
      var list = [], bad = '';
      document.querySelectorAll('#md .nzcdb').forEach(function (b) {
        var q = function (s) { var e = b.querySelector(s); return e ? e.value : ''; };
        var mp = q('.nzcd-mp'), dp = q('.nzcd-dp');
        if ((mp !== '' && !(Number(mp) >= 0)) || (dp !== '' && !(Number(dp) >= 0))) bad = 'Prices must be 0 or more.';
        list.push({ id: b.getAttribute('data-o'), m: q('.nzcd-m').trim(), d: q('.nzcd-d').trim(), hasD: !!b.querySelector('.nzcd-d'), mp: nm(mp), dp: nm(dp), s: q('.nzcd-s'), r: q('.nzcd-r'), dt: q('.nzcd-dt') });
      });
      return bad ? { err: bad } : { list: list };
    }
    /* apply the sheet to the data; no render. returns a short text of what changed, or '' */
    function apply(R, c, k) {
      var did = [], moved = '';
      R.list.forEach(function (v) {
        if (v.id === 'new') {
          if (!v.m && !v.d && !v.mp && !v.dp) return;
          var it = v.hasD ? [v.m ? 'Salad: ' + v.m : '', v.d ? 'Drink: ' + v.d : ''].filter(Boolean).join(' + ') : v.m;
          var o = { id: uid(), cid: c.id, items: it || 'Meal', date: k, amt: v.mp + v.dp, mpr: v.mp, dpr: v.dp, status: v.s, sid: v.r, pl: '' };
          o.sat = timeNow(); o.satAt = new Date().toISOString();
          S.o.unshift(o); did.push('meal added'); return;
        }
        var o2 = S.o.find(function (x) { return x.id === v.id; }); if (!o2) return;
        var p = split(o2.items), it2 = v.hasD ? [v.m ? 'Salad: ' + v.m : '', v.d ? 'Drink: ' + v.d : ''].filter(Boolean).join(' + ') : v.m;
        if (p.free) it2 += FREE_TAG;
        if (it2 && it2 !== o2.items) { o2.items = it2; did.push('meal'); }
        if (v.mp !== nm(o2.mpr != null ? o2.mpr : o2.amt) || v.dp !== nm(o2.dpr) || v.mp + v.dp !== nm(o2.amt)) { o2.mpr = v.mp; o2.dpr = v.dp; o2.amt = v.mp + v.dp; did.push('price'); }
        if ((v.r || '') !== (o2.sid || '')) { o2.sid = v.r; did.push('delivery person'); }
        if (v.s && v.s !== o2.status) {
          o2.status = v.s; o2.sat = timeNow(); o2.satAt = new Date().toISOString();
          if (v.s !== 'Delivered') { delete o2.dat; delete o2.ddist; } else { delete o2.ret; }
          did.push('status');
        }
        if (v.dt && v.dt !== o2.date) { o2.date = v.dt; moved = v.dt; did.push('day'); }
      });
      if (did.length) lg(c, 'Day ' + k + ' edited: ' + did.join(', '));
      return { did: did, moved: moved };
    }
    var payArm = '';
    var DWN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], DW = { a: [1, 1, 1, 1, 1, 1, 0], h: [1, 1, 1, 1, 1, 1, 0] };
    function dwi(d) { return (new Date(d + 'T00:00:00').getDay() + 6) % 7; }
    function dwHtml(g) { return '<div class="nzdw" role="group" aria-label="Days of the week">' + DWN.map(function (n, i) { return '<button type="button" class="' + (DW[g][i] ? 'on' : '') + '" aria-pressed="' + (DW[g][i] ? 'true' : 'false') + '" onclick="nzDw(\'' + g + '\',' + i + ',this)">' + n + '</button>'; }).join('') + '</div>'; }
    window.nzDw = function (g, i, b) { DW[g][i] = DW[g][i] ? 0 : 1; b.classList.toggle('on', !!DW[g][i]); b.setAttribute('aria-pressed', DW[g][i] ? 'true' : 'false'); if (g === 'a') window.nzCdN(); };
    function pick(L, g, k) { return L.filter(function (d) { return DW[g][dwi(d)] || d === k; }); }
    function rng(a, b) {
      var L = []; if (!a || !b || a > b) return L;
      for (var d = a, n = 0; d <= b && n < 120; d = addDay(d, 1), n++) L.push(d);
      return L;
    }
    function rv() { var f = document.getElementById('nzcdf'), t = document.getElementById('nzcdt'); return f && t ? [f.value, t.value] : null; }
    window.nzCdN = function () {
      var r = rv(), e = document.getElementById('nzcdn'); if (!r || !e) return;
      if (r[0] && r[1] && r[0] > r[1]) { e.textContent = 'The end date must be after the start date.'; return; }
      var n = pick(rng(r[0], r[1]), 'a', D.k).length;
      e.textContent = n > 1 ? n + ' days (' + cpD(r[0]) + ' to ' + cpD(r[1]) + ')' : 'Only this day.';
    };
    /* put the first meal on the sheet onto another day */
    function fillDay(c, d, v, rep) {
      var os = S.o.filter(function (o) { return o.cid === c.id && o.date === d; });
      if (!os.length) {
        if (!v.m && !v.d && !v.mp && !v.dp) return 0;
        var it = v.hasD ? [v.m ? 'Salad: ' + v.m : '', v.d ? 'Drink: ' + v.d : ''].filter(Boolean).join(' + ') : v.m;
        var o = { id: uid(), cid: c.id, items: it || 'Meal', date: d, amt: v.mp + v.dp, mpr: v.mp, dpr: v.dp, status: v.s, sid: v.r, pl: '' };
        o.sat = timeNow(); o.satAt = new Date().toISOString(); S.o.unshift(o); return 1;
      }
      if (!rep) return 0;
      os.forEach(function (o2) {
        var p = split(o2.items), it2 = v.hasD ? [v.m ? 'Salad: ' + v.m : '', v.d ? 'Drink: ' + v.d : ''].filter(Boolean).join(' + ') : v.m;
        if (it2) { if (p.free) it2 += FREE_TAG; o2.items = it2; }
        o2.mpr = v.mp; o2.dpr = v.dp; o2.amt = v.mp + v.dp; o2.sid = v.r;
        if (v.s && v.s !== o2.status) { o2.status = v.s; o2.sat = timeNow(); o2.satAt = new Date().toISOString(); if (v.s !== 'Delivered') { delete o2.dat; delete o2.ddist; } else { delete o2.ret; } }
      });
      return 2;
    }
    window.nzDaySave = function () {
      var c = cby(D.cid), k = D.k, R = read(); if (!c) return;
      if (R.err) { toast(R.err); return; }
      var r = rv(), days = [], rep = !!(document.getElementById('nzcdr') || {}).checked;
      if (r) {
        if (r[0] && r[1] && r[0] > r[1]) { toast('The end date must be after the start date.'); return; }
        days = pick(rng(r[0], r[1]), 'a', k).filter(function (d) { return d !== k; });
        if (days.length > 90) { toast('Please pick 90 days or fewer at a time.'); return; }
      }
      var mv = '', tpl = R.list[0];
      closeMd();
      act(days.length ? 'Day and ' + days.length + ' more days updated' : 'Day updated', function () {
        var x = apply(R, c, k); mv = x.moved;
        if (days.length && tpl) {
          var add = 0, upd = 0;
          days.forEach(function (d) { var z = fillDay(c, d, tpl, rep); if (z === 1) add++; else if (z === 2) upd++; });
          if (add || upd) lg(c, 'Days ' + days[0] + ' to ' + days[days.length - 1] + ': ' + (add ? add + ' meals added' : '') + (add && upd ? ', ' : '') + (upd ? upd + ' meals replaced' : ''));
        }
      });
      if (mv) { mcSl[c.id] = mv; mcMo[c.id] = mv.slice(0, 7); render(); }
    };
    window.nzDayDel = function (id) {
      if (delArm !== id) { delArm = id; draw(); return; }
      var c = cby(D.cid); delArm = '';
      closeMd();
      act('Meal deleted', function () { S.o = S.o.filter(function (o) { return o.id !== id; }); if (c) lg(c, 'Meal deleted on ' + D.k); });
    };
    window.nzDayPay = function (w, id) {
      var c = cby(D.cid), k = D.k, R = read(); if (!c) return;
      if (R.err) { toast(R.err); return; }
      var r = apply(R, c, k); if (r.did.length) { save(); render(); }
      if (w === 'x') {
        if (payArm !== id) { payArm = id; draw(); return; }
        payArm = ''; var sh = window.nzPayShare(c, k, id), x = S.t.find(function (t) { return t.id === id; }); if (!x || !(sh > 0)) { draw(); return; }
        closeMd();
        act('Payment for this day removed', function () { window.nzPayTick = (window.nzPayTick || 0) + 1; x.amt = Math.round(((Number(x.amt) || 0) - sh) * 100) / 100; if (x.amt <= 0.01) S.t = S.t.filter(function (t) { return t.id !== id; }); S.t.forEach(function (t) { if (t.cid !== c.id) return; if (t.id === id && window.nzPayDay(t) === k) t.cat = String(t.cat || '').replace(/\s*\[for:\d{4}-\d\d-\d\d\]/, ''); if (String(t.cat || '').indexOf('[skip:' + k + ']') < 0) t.cat = String(t.cat || '') + ' [skip:' + k + ']'; }); lg(c, 'Removed ' + inr(sh) + ' of a payment for ' + k); });
        return;
      }
      if (w === 's') {
        var sh2 = window.nzPayShare(c, k, id), y = S.t.find(function (t) { return t.id === id; }); if (!y || !(sh2 > 0)) { openPay(id); return; }
        var nt = Object.assign({}, y, { id: uid(), amt: sh2, cat: String(y.cat || '').replace(/\s*\[for:[^\]]*\]/, '') + ' [for:' + k + ']' });
        y.amt = Math.round(((Number(y.amt) || 0) - sh2) * 100) / 100; S.t.unshift(nt); window.nzPayTick = (window.nzPayTick || 0) + 1; save(); render();
        openPay(nt.id); window.nzPF = k; nzPfNote(k); return;
      }
      if (w === 'd') { closeMd(); delM(id); return; }
      if (w === 'e') { openPay(id); window.nzPF = k; nzPfNote(k); return; }
      openPay(''); var d = document.getElementById('pdt'); if (d) d.value = k;
      window.nzPF = k; nzPfNote(k);
    };
    window.nzPayDayOpen = function (k, amt) {
      openPay(''); var a = document.getElementById('pa'); if (a && amt > 0) a.value = amt;
      window.nzPF = k; nzPfNote(k);
    };
    window.nzPayDay = function (t) { var m = String(t.cat || '').match(/\[for:(\d{4}-\d\d-\d\d)\]/); return m ? m[1] : ''; };
    window.nzPF = '';
    function nzPfNote(k) {
      var e = document.getElementById('err'); if (!e || document.getElementById('nzpfn')) return;
      var n = document.createElement('div'); n.id = 'nzpfn'; n.className = 'mu'; n.style.cssText = 'margin:10px 0 0;padding:10px 12px;border-radius:12px;background:rgba(6,95,70,.1);font-size:13px';
      n.innerHTML = 'This payment is for <b>' + esc(fd(k)) + '</b>. That day is marked paid first.'; e.parentNode.insertBefore(n, e);
      var g = document.createElement('div'); g.id = 'nzprg'; g.style.cssText = 'margin:10px 0 0';
      g.innerHTML = '<label style="display:block;margin-top:0">Pay for these days</label><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><div><label for="nzprf">From</label><input id="nzprf" type="date" value="' + k + '" oninput="nzPrN()"></div><div><label for="nzprt">To</label><input id="nzprt" type="date" value="' + k + '" oninput="nzPrN()"></div></div><div id="nzprs" class="mu" style="margin-top:8px;font-size:13px">Only this day.</div><div id="nzprb"></div>';
      n.parentNode.insertBefore(g, e);
      var a = document.getElementById('pa'); if (a) a.addEventListener('input', nzPrN);
    }
    /* the days a payment is shared over: Sundays and skip days are off, the From day is always in */
    function prDays(c, f, t) {
      var H = c.hol || [], r = [], k = f;
      for (var i = 0; i < 400 && k <= t; i++, k = addDay(k, 1)) { if (k === f || (new Date(k + 'T00:00:00').getDay() !== 0 && H.indexOf(k) < 0)) r.push(k); }
      return r;
    }
    function prCost(c, d) {
      var os = S.o.filter(function (o) { return o.cid === c.id && o.date === d && o.status !== 'Rejected'; });
      return os.length ? os.reduce(function (a, o) { return a + (Number(o.amt) || 0); }, 0) : c2Price(c);
    }
    window.nzPrN = function () {
      var c = cby(cv.id), fe = document.getElementById('nzprf'), te = document.getElementById('nzprt'), s = document.getElementById('nzprs'), b = document.getElementById('nzprb'), nt = document.getElementById('nzpfn');
      if (!c || !fe || !te || !s) return;
      var f = fe.value, t = te.value, a = Number((document.getElementById('pa') || {}).value) || 0; b.innerHTML = '';
      if (!f || !t) { s.textContent = 'Pick both dates.'; return; }
      if (t < f) { s.innerHTML = '<span style="color:var(--dg,#B3261E)">The To date must be on or after the From date.</span>'; return; }
      if (f === t) { s.textContent = 'Only this day.'; if (nt) nt.innerHTML = 'This payment is for <b>' + esc(fd(f)) + '</b>. That day is marked paid first.'; return; }
      var L = prDays(c, f, t), tot = L.reduce(function (x, d) { return x + prCost(c, d); }, 0);
      var off = Math.round((new Date(t + 'T00:00:00') - new Date(f + 'T00:00:00')) / 864e5) + 1 - L.length;
      var m = '<b>' + L.length + ' days</b> · ' + inr(tot) + ' needed' + (off > 0 ? ' · ' + off + ' day' + (off > 1 ? 's' : '') + ' off (Sunday or skip)' : '');
      if (a > 0) { m += a >= tot - 0.01 ? (a > tot + 0.01 ? '<br>' + inr(a - tot) + ' extra goes to the next unpaid days.' : '<br>All these days will be paid.') : '<br>' + inr(tot - a) + ' short. The last days stay unpaid or part paid.'; }
      s.innerHTML = m; if (nt) nt.innerHTML = 'This payment is shared over the days below, oldest day first.';
      b.innerHTML = '<button type="button" class="s" style="margin-top:8px" onclick="document.getElementById(\'pa\').value=' + tot + ';nzPrN()">Use ' + inr(tot) + '</button>';
    };
    var _op2 = openPay;
    openPay = function () { window.nzPF = ''; return _op2.apply(this, arguments); };
    var _sp2 = savePay;
    savePay = function () {
      var f = window.nzPF || '', id = (typeof pe !== 'undefined' && pe) || '', n0 = S.t.length;
      var oldT = id ? S.t.find(function (t) { return t.id === id; }) : null, oldSk = oldT ? (String(oldT.cat || '').match(/\[skip:\d{4}-\d\d-\d\d\]/g) || []) : [];
      var r = _sp2.apply(this, arguments);
      if (oldT && oldSk.length) { try { var nx = S.t.find(function (t) { return t.id === id; }); if (nx) oldSk.forEach(function (m) { if (String(nx.cat || '').indexOf(m) < 0) nx.cat = String(nx.cat || '') + ' ' + m; }); } catch (e0) { } }
      try {
        var md = document.getElementById('md');
        if (f && (!md || md.hidden)) {
          var x = id ? S.t.find(function (t) { return t.id === id; }) : (S.t.length > n0 ? S.t[0] : null);
          if (x) { x.cat = String(x.cat || '').replace(/\s*\[for:[^\]]*\]/, '') + ' [for:' + f + ']'; window.nzPF = ''; window.nzPayTick = (window.nzPayTick || 0) + 1; save(); render(); }
        }
      } catch (e) { }
      return r;
    };
    var _sp3 = savePay;
    savePay = function () {
      var fe = document.getElementById('nzprf'), te = document.getElementById('nzprt');
      if (!fe || !te || !window.nzPF) return _sp3.apply(this, arguments);
      var f = fe.value, t = te.value;
      if (!f || !t) return err('Pick both dates.');
      if (t < f) return err('The To date must be on or after the From date.');
      if (f === t) { window.nzPF = f; return _sp3.apply(this, arguments); }
      var c = cby(cv.id), a = Number(val('pa')), m = val('pm') || 'Cash', d = val('pdt') || today(), n = val('pn');
      if (!c) return;
      if (!(a > 0)) return err('Enter an amount above 0.');
      var L = prDays(c, f, t), left = a, made = [], oid = (typeof pe !== 'undefined' && pe) || '';
      function mk(amt, day) { return { id: uid(), type: 'Income', k: 'Customer payment', meth: m, n: n, amt: Math.round(amt * 100) / 100, date: d, cid: c.id, cat: 'Payment from ' + c.name + ' (' + m + (n ? ', ' + n : '') + ')' + (day ? ' [for:' + day + ']' : '') }; }
      L.forEach(function (day) { var tk = Math.min(left, prCost(c, day)); if (tk > 0.001) { made.push(mk(tk, day)); left -= tk; } });
      if (left > 0.01) made.push(mk(left, ''));
      closeMd(); window.nzPF = '';
      var go = function () { if (oid) S.t = S.t.filter(function (x) { return x.id !== oid; }); made.slice().reverse().forEach(function (x) { S.t.unshift(x); }); window.nzPayTick = (window.nzPayTick || 0) + 1; };
      if (oid) { pe = ''; act('Payment updated', go); }
      else { go(); lg(c, 'Payment recorded ' + inr(a) + ' (' + m + ')'); save(); render(); }
    };
    window.nzDayHol = function () {
      var c = cby(D.cid), k = D.k, R = read(); if (!c) return;
      if (R.err) { toast(R.err); return; }
      var f = (document.getElementById('nzcdf2') || {}).value || k, t = (document.getElementById('nzcdt2') || {}).value || k;
      if (f > t) { toast('The end date must be after the start date.'); return; }
      var days = pick(rng(f, t), 'h', k); if (days.length > 90) { toast('Please pick 90 days or fewer at a time.'); return; }
      if (days.length < 2 && f === k) { apply(R, c, k); closeMd(); toggH(k); return; }
      var on = (c.hol || []).indexOf(k) < 0; apply(R, c, k); closeMd();
      act(on ? days.length + ' skip days marked' : 'Skip days removed', function () {
        c.hol = c.hol || []; c.hist = c.hist || [];
        days.forEach(function (d) { var i = c.hol.indexOf(d); if (on && i < 0) c.hol.push(d); else if (!on && i >= 0) c.hol.splice(i, 1); });
        c.hist.unshift({ d: today(), t: (on ? 'Skip days marked: ' : 'Skip days removed: ') + f + ' to ' + t });
      });
    };
    var i0 = mcInfo;
    mcInfo = function (c, k) {
      var h = i0.apply(this, arguments);
      try { return h.replace('<div class="cpa">', '<div class="cpa"><button onclick="nzDayEdit(\'' + c.id + '\',\'' + k + '\')">' + ic('edit', 16) + 'Edit this day</button>'); } catch (e) { return h; }
    };
    var m0 = mcCard;
    mcCard = function (c) {
      var h = m0.apply(this, arguments);
      try { return h.replace('Tap a day to see what happened.', 'Tap any day to see it or change it.'); } catch (e) { return h; }
    };
  })();
  /* ===== Meal calendar: paid and not paid days ===== */
  (function () {
    if (typeof mcDay !== 'function' || typeof mcCard !== 'function' || typeof mcInfo !== 'function') return;
    var st = document.createElement('style');
    st.textContent = '.crm .mcd.dl.pd{background:#065F46;color:#fff}' +
      '.crm .mcd.dl.up{background:#F6EBCC;color:#8A6100;border-color:#E7C97A}' +
      '.crm .mcd.pp{background:#D6EDE3;color:#065F46}.crm .mcd.pa{background:#FBF3DC;color:#8A6100;border:1.5px dashed #D9B45A}' +
      '.crm .mcd.pt{background-image:radial-gradient(circle at calc(100% - 8px) 8px,#C77DB5 4px,#fff 4.4px,#fff 5.8px,transparent 6.2px)}' +
      '.mcs.pd{background:#065F46;border-color:#065F46}.mcs.up{background:#F6EBCC;border-color:#E7C97A}.mcs.pp{background:#D6EDE3;border-color:#9FD3B0}.mcs.pt{background:#6B2E5F;border-color:#6B2E5F;border-radius:50%}' +
      '.mcsum2{font-size:13px;margin-top:4px;color:var(--mu)}.mcsum2 b{color:var(--tx)}.mcsum2 .w{color:#A86A00;font-weight:700}' +
      ':root.crm[data-theme="dark"] .mcd.dl.pd{background:#1F7A58;color:#fff}:root.crm[data-theme="dark"] .mcd.dl.up{background:#3A2A12;color:#F4C27A;border-color:#6b5224}:root.crm[data-theme="dark"] .mcd.pp{background:#173323;color:#86D7A5}' +
      '@media (prefers-color-scheme:dark){html.crm:not([data-theme="light"]) .mcd.dl.pd{background:#1F7A58;color:#fff}html.crm:not([data-theme="light"]) .mcd.dl.up{background:#3A2A12;color:#F4C27A;border-color:#6b5224}html.crm:not([data-theme="light"]) .mcd.pp{background:#173323;color:#86D7A5}}';
    document.head.appendChild(st);

    var cache = null;
    /* Payments are used for the oldest meals first. Anything left over covers the coming plan days. */
    function skipOf(t) { var r = [], re = /\[skip:(\d{4}-\d\d-\d\d)\]/g, m; while ((m = re.exec(String(t.cat || '')))) r.push(m[1]); return r; }
    function pmap(c) {
      if (cache && cache.id === c.id && cache.k === window.nzPayTick) return cache.m;
      var T = today(), mine = S.t.filter(function (t) { return t.cid === c.id; });
      var paid = mine.reduce(function (a, t) { return a + (Number(t.amt) || 0); }, 0);
      var os = S.o.filter(function (o) { return o.cid === c.id && o.status !== 'Rejected'; }).sort(function (a, b) { return String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)); });
      var end = c.kind === 'Trial' ? '' : planEnd(c), H = new Set(c.hol || []), pr = c2Price(c);
      var d = {}, last = '', cred = {}, pcred = {}, cb = {}, cba = {}, pre = {}, tg = {}, tgi = {}, chunks = [], shares = {};
      /* money chosen for one day goes to that day first (only that day's cost, the rest is used as usual) */
      mine.forEach(function (t) { var f = window.nzPayDay && window.nzPayDay(t); if (f) { (tgi[f] = tgi[f] || []).push(t); } });
      Object.keys(tgi).forEach(function (day) {
        var dos = os.filter(function (o) { return o.date === day; });
        var need = dos.reduce(function (a, o) { return a + (Number(o.amt) || 0); }, 0), fut = false;
        if (!dos.length && end && c.sdate && day >= T && day >= c.sdate && day <= end && !H.has(day)) { need = pr; fut = true; }
        var tot = need, got = 0;
        tgi[day].forEach(function (t) {
          var a = Number(t.amt) || 0, tk = Math.min(a, need); need -= tk; got += tk;
          (shares[day] = shares[day] || {})[t.id] = tk;
          if (a - tk > 0.001) chunks.push({ id: t.id, left: a - tk, no: skipOf(t) });
        });
        var left = got;
        dos.forEach(function (o) { var tk = Math.min(left, Number(o.amt) || 0); pre[o.id] = tk; left -= tk; });
        if (fut && got > 0.001) { if (got >= tot - 0.01) { cred[day] = 1; if (day > last) last = day; } else pcred[day] = { part: got, need: tot }; cb[day] = Object.keys(shares[day]); cba[day] = shares[day]; }
      });
      /* everything else is used for the oldest meals first */
      mine.slice().sort(function (a, b) { return String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)); }).forEach(function (t) {
        if (window.nzPayDay && window.nzPayDay(t)) return;
        var a = Number(t.amt) || 0; if (a > 0) chunks.push({ id: t.id, left: a, no: skipOf(t) });
      });
      function rem(day) { return chunks.reduce(function (a, x) { return a + ((day && x.no.indexOf(day) >= 0) ? 0 : x.left); }, 0); }
      function draw(n, ids, amts, day) {
        var got = 0;
        for (var i = 0; i < chunks.length && got < n - 0.001; i++) {
          var x = chunks[i]; if (x.left <= 0 || (day && x.no.indexOf(day) >= 0)) continue;
          var t = Math.min(x.left, n - got); x.left -= t; got += t; if (ids.indexOf(x.id) < 0) ids.push(x.id); amts[x.id] = (amts[x.id] || 0) + t;
        }
        return got;
      }
      os.forEach(function (o) {
        var need = Number(o.amt) || 0, have = pre[o.id] || 0, e = d[o.date];
        if (!e) e = d[o.date] = { paid: true, part: 0, need: 0, by: [], amts: {} };
        var take = (tgi[o.date] ? 0 : draw(Math.max(0, need - have), e.by, e.amts, o.date)) + have;
        var sh = shares[o.date] || {}; Object.keys(sh).forEach(function (id) { if (e.by.indexOf(id) < 0) e.by.push(id); e.amts[id] = sh[id]; });
        e.paid = e.paid && take >= need - 0.01; e.part += take; e.need += need;
      });
      Object.keys(d).forEach(function (k) { if (d[k].paid && k > last) last = k; });
      if (end && rem() > 0.01 && c.sdate) {
        var k = T > c.sdate ? T : c.sdate;
        for (var i = 0; i < 400 && k <= end && rem() > 0.01; i++, k = addDay(k, 1)) {
          if (H.has(k) || d[k] || cred[k] || pcred[k]) continue;
          var ids = [], am = {}, r0 = rem(k);
          if (r0 <= 0.01) continue;
          if (r0 >= pr - 0.01) { draw(pr, ids, am, k); cred[k] = 1; cb[k] = ids; cba[k] = am; if (k > last) last = k; }
          else { var g = draw(r0, ids, am, k); pcred[k] = { part: g, need: pr }; cb[k] = ids; cba[k] = am; break; }
        }
      }
      var unpaid = Object.keys(d).filter(function (k) { return !d[k].paid; }).length;
      var m = { d: d, cred: cred, pcred: pcred, cb: cb, cba: cba, last: last, paid: paid, unpaid: unpaid };
      cache = { id: c.id, m: m, k: window.nzPayTick }; setTimeout(function () { cache = null; }, 0);
      return m;
    }
    /* which payments pay for this day, and how much of each (used by the day sheet) */
    window.nzPayCover = function (c, k) { var P = pmap(c), q = P.d[k]; return (q && q.by) || P.cb[k] || []; };
    window.nzPayShare = function (c, k, id) { var P = pmap(c), q = P.d[k], a = (q && q.amts) || P.cba[k] || {}; return Math.round((a[id] || 0) * 100) / 100; };
    var d0 = mcDay;
    mcDay = function (c, k) {
      var r = d0.apply(this, arguments);
      try {
        var P = pmap(c), q = P.d[k], cl = r[0], lb = r[1], pt = k === P.last && P.last ? ' pt' : '';
        if (cl === 'dl' && q) return q.paid ? ['dl pd' + pt, 'Delivered, paid' + (pt ? ', paid till this day' : '')] : ['dl up' + pt, q.part > 0 ? 'Delivered, part paid' : 'Delivered, not paid'];
        if (cl === 'pl' && q && q.paid) return ['pl pp' + pt, lb + ', paid' + (pt ? ', paid till this day' : '')];
        if (cl === 'fu' && P.pcred[k]) return ['fu pa', 'Plan day, part paid'];
        if (cl === 'fu' && P.cred[k]) return ['fu pp' + pt, 'Plan day, paid' + (pt ? ', paid till this day' : '')];
        if (pt) return [cl + pt, lb + (lb ? ', ' : '') + 'paid till this day'];
      } catch (e) {}
      return r;
    };
    var m0 = mcCard;
    mcCard = function (c) {
      var h = m0.apply(this, arguments);
      try {
        var P = pmap(c), T = today(), ym = (typeof mcMo !== 'undefined' && mcMo[c.id]) || T.slice(0, 7), due = cst(c).due;
        var ks = Object.keys(P.d).filter(function (k) { return k.slice(0, 7) === ym; });
        var dl = S.o.filter(function (o) { return o.cid === c.id && o.date.slice(0, 7) === ym && o.status === 'Delivered'; }).length;
        var up = ks.filter(function (k) { return !P.d[k].paid && S.o.some(function (o) { return o.cid === c.id && o.date === k && o.status === 'Delivered'; }); }).length;
        var sk = (c.hol || []).filter(function (x) { return x.slice(0, 7) === ym && !S.o.some(function (o) { return o.cid === c.id && o.date === x; }); }).length;
        var line1 = [dl ? dl + ' delivered' : '', up ? '<span style="color:#A86A00">' + up + ' not paid</span>' : '', sk ? sk + ' skipped' : ''].filter(Boolean).join(' · ') || 'No meals this month yet';
        var line2 = (P.last ? 'Paid till <b>' + esc(cpD(P.last)) + '</b>' : 'Nothing paid ahead') + (due > 0 ? ' · <span class="w">' + inr(due) + ' to collect</span>' : ' · <b>All paid up</b>');
        h = h.replace(/<div class="mcsum">[\s\S]*?<\/div>/, '<div class="mcsum">' + line1 + '</div><div class="mcsum2">' + line2 + '</div>');
        var lg = [['dl pd', 'Delivered · paid'], ['dl up', 'Delivered · not paid'], ['pp', 'Paid · still to come'], ['pa', 'Part paid'], ['pl', 'Planned'], ['fu', 'Plan day'], ['sk', 'Skip day'], ['rt', 'Returned'], ['pt', 'Paid till'], ['en', 'Last day']];
        h = h.replace(/<div class="mcl">[\s\S]*?<\/div>/, '<div class="mcl">' + lg.map(function (x) { return '<span><i class="mcs ' + x[0] + '"></i>' + x[1] + '</span>'; }).join('') + '</div>');
      } catch (e) {}
      return h;
    };
    var i1 = mcInfo;
    mcInfo = function (c, k) {
      var h = i1.apply(this, arguments);
      try {
        var P = pmap(c), q = P.d[k], pc = P.pcred[k], line = '', btn = '', w = 'color:#A86A00;font-weight:700';
        var pb = function (amt) { return '<button class="s" onclick="nzPayDayOpen(\'' + k + '\',' + Math.round(amt * 100) / 100 + ')">' + ic('plus', 16) + 'Record payment</button>'; };
        if (q && q.need > 0) {
          if (q.paid) line = '<div class="mu" style="color:var(--gt,var(--pr));font-weight:700">Paid ' + inr(q.need) + '</div>';
          else { line = '<div class="mu" style="' + w + '">' + (q.part > 0 ? 'Part paid · ' + inr(q.part) + ' of ' + inr(q.need) + ' · ' + inr(q.need - q.part) + ' to pay' : 'Not paid · ' + inr(q.need)) + '</div>'; btn = pb(q.need - q.part); }
        } else if (pc) { line = '<div class="mu" style="' + w + '">Part paid in advance · ' + inr(pc.part) + ' of ' + inr(pc.need) + ' · ' + inr(pc.need - pc.part) + ' to pay</div>'; btn = pb(pc.need - pc.part); }
        else if (P.cred[k]) line = '<div class="mu" style="color:var(--gt,var(--pr));font-weight:700">Paid in advance</div>';
        if (k === P.last && P.last) line += '<div class="mu">Last day covered by what was paid.</div>';
        h = h.replace('<div class="cpa">', line + '<div class="cpa">');
        if (btn) h = h.replace(/(<div class="cpa">)/, '$1' + btn);
      } catch (e) {}
      return h;
    };
  })();
  /* ===== Customer profile: layout from the canvas design ===== */
  (function () {
    if (typeof profV !== 'function' || typeof ovV !== 'function' || typeof mcCard !== 'function') return;
    var st = document.createElement('style');
    st.textContent = 'html.crm .cpg{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;align-items:stretch}' +
      '@media (min-width:760px){html.crm .cpg{grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}html.crm .cpg>.mcc,html.crm .cpg>.rfc{grid-column:1/-1}html.crm .cpg>.nzo1{order:1}html.crm .cpg>.nzo2{order:2}html.crm .cpg>.nzo3{order:3}html.crm .cpg>.nzo4{order:4}html.crm .cpg>.nzo5{order:5}html.crm .cpg>.nzo6{order:6}html.crm .cpg>.nzo7{order:7}html.crm .cpg>.nzo8{order:8}}' +
      '@media (min-width:1000px){html.crm .cpg{grid-template-columns:repeat(3,minmax(0,1fr))}html.crm .cpg>.nzw1{order:1}html.crm .cpg>.nzw2{order:2}html.crm .cpg>.nzw3{order:3}html.crm .cpg>.nzw4{order:4}html.crm .cpg>.nzw5{order:5}html.crm .cpg>.nzw6{order:6}html.crm .cpg>.nzw7{order:7}html.crm .cpg>.nzw8{order:8}html.crm .cpg>.nzw4{grid-column:1/-1}}' +
      'html.crm .cpg>.cpc{margin:0;min-width:0;height:auto;box-sizing:border-box}' +
      'html.crm .nzph{padding:18px;margin-bottom:14px}.nzph .nzph-t{display:flex;gap:16px;align-items:center;min-width:0}' +
      '.nzph .av.big{width:72px;height:72px;font-size:28px;flex:none}.nzph .nzph-i{min-width:0;flex:1}' +
      '.nzph .nzph-n{font-size:22px;font-weight:800;line-height:1.15;word-break:break-word}.nzph .nzph-m{color:var(--mu);font-size:14px;margin-top:4px}' +
      '.nzph .nzph-c{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}' +
      '.nzpc{font-size:12px;font-weight:700;padding:4px 12px;border-radius:999px;background:var(--ac);color:var(--mu);white-space:nowrap}.nzpc.g{background:#D6EDE3;color:#065F46}.nzpc.w{background:#F6EBCC;color:#8A6100}' +
      ':root.crm[data-theme="dark"] .nzpc.g{background:#173323;color:#86D7A5}:root.crm[data-theme="dark"] .nzpc.w{background:#3A2A12;color:#F4C27A}' +
      '@media (prefers-color-scheme:dark){html.crm:not([data-theme="light"]) .nzpc.g{background:#173323;color:#86D7A5}html.crm:not([data-theme="light"]) .nzpc.w{background:#3A2A12;color:#F4C27A}}' +
      '.nzph .ca{display:flex;flex-wrap:nowrap;gap:8px;align-items:center;margin-top:16px}' +
      '.nzph .ca>button:first-child{flex:1 1 0;min-width:0;padding:0 8px;white-space:nowrap;min-height:52px;border-radius:999px;font-weight:800;justify-content:center}.nzph .ca .ib,.nzph .ca .pw>.ib{width:44px!important;min-width:44px!important;height:44px;min-height:44px;padding:0!important;margin:0!important;flex:none;border-radius:50%!important;background:var(--cd)!important;border:1.5px solid var(--bd)!important;display:inline-flex;align-items:center;justify-content:center}.nzph .ca .ib:hover{background:var(--ac)!important}@media (max-width:480px){.nzph .ca{gap:6px}.nzph .ca .ib,.nzph .ca .pw>.ib{width:40px!important;min-width:40px!important;height:40px;min-height:40px}.nzph .ca>button:first-child{font-size:14px;gap:4px;padding:0 6px}}.nzph .ca .pw{flex:none}' +
      '.nzph .ca.nzdue>button:first-child{background:#7A5600;border-color:#7A5600;color:#fff}' +
      '.nzph .ca:not(.nzdue)>button:first-child{background:#065F46;border-color:#065F46;color:#fff}' +
      '.nzph .nzph-s{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:14px;padding-top:14px;border-top:1px solid var(--bd)}.nzph .nzph-s>div{min-width:0}.nzph .nzph-s b{display:block;font-size:18px;font-weight:800;line-height:1.2}.nzph .nzph-s span{display:block;font-size:12px;color:var(--mu);margin-top:2px}' +
      'html.crm .tabs.nzpt{display:flex;flex-wrap:nowrap;gap:2px;overflow:visible;border:0;padding:6px;margin:0 0 14px;border-radius:999px;background:var(--cd);box-shadow:0 6px 18px rgba(29,42,34,.07)}' +
      'html.crm .nzpt .tab,html.crm .nzpt .pw>.tab{min-width:0;margin:0;flex:none;min-height:44px;padding:0 12px;font-size:14px;border-radius:999px;border:0;background:transparent;color:var(--mu);font-weight:700;display:inline-flex;align-items:center;gap:6px;box-shadow:none}' +
      'html.crm .nzpt .tab.on{background:linear-gradient(150deg,#022c22,#065f46);color:#fff}html.crm .nzpt .tab.on .cn{background:rgba(255,255,255,.2);color:#fff}' +
      '.nzpt .pw{position:relative;display:inline-block}.nzpt .pop{min-width:200px}' +
      '.nzmch{display:flex;flex-wrap:wrap;gap:6px;margin:2px 0 8px}';
    document.head.appendChild(st);

    var p0 = profV;
    profV = function (c) {
      var h = p0.apply(this, arguments);
      try {
        var t = document.createElement('template'); t.innerHTML = h.trim();
        var root = t.content, hd = root.firstElementChild, tabs = root.querySelector('.tabs');
        if (!hd || !tabs || !hd.querySelector('.ca')) return h;
        var s = cst(c), av = hd.querySelector('.av'), ca = hd.querySelector('.ca');
        var tg = document.createElement('div'); tg.innerHTML = (typeof cTagH === 'function' ? cTagH(c) : '');
        tg.querySelectorAll('.tag.x').forEach(function (e) { e.remove(); });
        var chips = (c.pay ? '<span class="nzpc g">' + esc(c.pay) + '</span>' : '') + (s.due > 0 ? '<span class="nzpc w">Owes ' + inr(s.due) + '</span>' : '') +
          [].map.call(tg.children, function (e) { return '<span class="nzpc ' + (/w/.test(e.className) ? 'w' : '') + '">' + e.innerHTML + '</span>'; }).join('') +
          (c.sdate ? '<span class="nzpc">Since ' + esc(new Date(c.sdate + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })) + '</span>' : '');
        var nh = document.createElement('div'); nh.className = 'card nzph';
        nh.innerHTML = '<div class="nzph-t">' + av.outerHTML + '<div class="nzph-i"><div class="nzph-n">' + esc(c.name) + '</div><div class="nzph-m">' + esc([c.num || '', c.phone || 'No phone', c.area || ''].filter(Boolean).join(' · ')) + '</div><div class="nzph-c">' + chips + '</div></div></div>';
        var mo = S.o.filter(function (o) { return o.cid === c.id; }), bl = mo.filter(function (o) { return o.status !== 'Rejected'; }).reduce(function (x, o) { return x + (Number(o.amt) || 0); }, 0);
        nh.insertAdjacentHTML('beforeend', '<div class="nzph-s"><div><b>' + mo.length + '</b><span>Total orders</span></div><div><b>' + inr(bl) + '</b><span>Total billed</span></div><div><b>' + inr(s.paid) + '</b><span>Total paid</span></div></div>');
        if (s.due > 0) ca.classList.add('nzdue');
        nh.appendChild(ca);
        hd.replaceWith(nh);
        var os = S.o.filter(function (o) { return o.cid === c.id; }).length, on = cv.tab;
        var more = [['pricing', 'Pricing'], ['addresses', 'Addresses'], ['activity', 'Timeline'], ['issues', 'Issues']];
        var go = function (k) { return "cv.tab='" + k + "';cv.ea=-1;render()"; };
        var iss = (typeof isOpenC === 'function' && isOpenC(c)) ? '<span class="cn isocn">' + isOpenC(c) + '</span>' : '';
        var inMore = more.some(function (m) { return m[0] === on; });
        var nt = document.createElement('div'); nt.className = 'tabs nzpt'; nt.setAttribute('role', 'tablist');
        nt.innerHTML = [['overview', 'Overview'], ['orders', 'Orders'], ['payments', 'Money']].map(function (m) { return '<button class="tab ' + (on === m[0] ? 'on' : '') + '" onclick="' + go(m[0]) + '">' + m[1] + (m[0] === 'orders' ? '<span class="cn">' + os + '</span>' : '') + '</button>'; }).join('') +
          '<div class="pw"><button class="tab ' + (inMore ? 'on' : '') + '" onclick="tgp(\'tm-more\')">' + (inMore ? esc((more.filter(function (m) { return m[0] === on; })[0] || ['', 'More'])[1]) : 'More') + iss + ic('chd', 16) + '</button><div class="pop pr" id="tm-more" hidden>' + more.map(function (m) { return '<button class="pi" onclick="' + go(m[0]) + '">' + m[1] + (m[0] === 'issues' ? iss : '') + '</button>'; }).join('') + '</div></div>';
        tabs.replaceWith(nt);
        return t.innerHTML;
      } catch (e) { return h; }
    };
    var o0 = ovV;
    ovV = function (c, os) {
      var h = o0.apply(this, arguments);
      try {
        var t = document.createElement('template'); t.innerHTML = h; var g = t.content.querySelector('.cpg'); if (!g) return h;
        var order = ['Plan', 'Money', 'Location', 'Meal calendar', 'Skip days', 'Food', 'Feedback', 'Referrals'];
        var rk = function (e) { var b = e.querySelector('.cph b,b,h2'), x = b ? b.textContent.trim() : ''; var i = order.findIndex(function (o) { return x.indexOf(o) === 0; }); return i < 0 ? 99 : i; };
        var wide = [0, 1, 3, 2, 4, 5, 6, 7], lap = [2, 0, 4, 3, 1, 5, 6, 7];
        [].slice.call(g.children).sort(function (a, b) { return rk(a) - rk(b); }).forEach(function (e) { e.classList.add('nzo' + (wide[rk(e)] + 1), 'nzw' + (lap[rk(e)] + 1)); g.appendChild(e); });
        return t.innerHTML;
      } catch (e) { return h; }
    };
    var m1 = mcCard;
    mcCard = function (c) {
      var h = m1.apply(this, arguments);
      try {
        return h.replace(/<div class="mcsum">([\s\S]*?)<\/div>\s*<div class="mcsum2">([\s\S]*?)<\/div>/, function (all, a, b) {
          var tx = document.createElement('div'); tx.innerHTML = a + ' · ' + b;
          var parts = tx.textContent.split(' · ').map(function (x) { return x.trim(); }).filter(Boolean);
          return '<div class="nzmch">' + parts.map(function (x) { var k = /not paid|to collect|owed/i.test(x) ? 'w' : /paid till|paid up|all paid/i.test(x) ? 'g' : ''; return '<span class="nzpc ' + k + '">' + esc(x) + '</span>'; }).join('') + '</div>';
        });
      } catch (e) { return h; }
    };
  })();

  /* ---- expense split: pick several categories, give each its own amount, save as one card ---- */
  (function () {
    if (typeof MC === 'undefined' || typeof entryUI !== 'function' || typeof openEntry !== 'function') return;
    var oi = MC.Expense.indexOf('Other expense'); if (MC.Expense.indexOf('Miscellaneous') < 0) MC.Expense.splice(oi < 0 ? MC.Expense.length : oi, 0, 'Miscellaneous');
    try { CI.Miscellaneous = 'more'; } catch (e) { }
    var fresh = true;
    function gid(x) { var m = String((x && x.cat) || '').match(/\[grp:([a-z0-9]+)\]/); return m ? m[1] : ''; }
    function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    var st = document.createElement('style');
    st.textContent = '#esb{margin:12px 0 0;padding:12px;border:1px solid var(--bd);border-radius:14px;background:var(--ac)}#esb .esr{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px}#esb .esr input{width:110px;text-align:right}#esb b{font-weight:700}#espn{margin-top:10px;font-size:13px;font-weight:600}#espn.ok{color:#065F46}#espn.no{color:#8A6100}';
    document.head.appendChild(st);
    var _er = eRead;
    eRead = function () { _er.apply(this, arguments); if (ef && ef.ks) { ef.sp = ef.sp || {}; ef.ks.forEach(function (c, i) { var e = document.getElementById('esp' + i); if (e) ef.sp[c] = e.value; }); } };
    window.nzSpN = function () {
      var t = num((document.getElementById('ea') || {}).value), el = document.getElementById('espn'); if (!el || !ef || !ef.ks) return;
      var sum = 0; ef.ks.forEach(function (c, i) { var e = document.getElementById('esp' + i); sum += e ? num(e.value) : 0; });
      var d = Math.round((t - sum) * 100) / 100;
      if (!(t > 0)) { el.className = 'no'; el.textContent = 'Enter the total amount above first.'; }
      else if (Math.abs(d) < 0.01) { el.className = 'ok'; el.textContent = inr(sum) + ' of ' + inr(t) + ' split. Nothing left.'; }
      else if (d > 0) { el.className = 'no'; el.textContent = inr(sum) + ' of ' + inr(t) + ' split. ' + inr(d) + ' left.'; }
      else { el.className = 'no'; el.textContent = inr(sum) + ' of ' + inr(t) + ' split. ' + inr(-d) + ' too much.'; }
    };
    function decorate() {
      var m = document.getElementById('md'); if (!m) return;
      var btns = [].slice.call(m.querySelectorAll('button.ch2')).filter(function (b) { return /^eCat\(/.test(b.getAttribute('onclick') || ''); });
      if (!btns.length) return;
      btns.forEach(function (b) { var c = ((b.getAttribute('onclick') || '').match(/eCat\('([^']+)'\)/) || [])[1]; var on = ef.ks.indexOf(c) >= 0; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
      var lab = m.querySelector('label:not([for])'); if (lab && /^Category/.test(lab.textContent)) lab.textContent = 'Category (pick one or more)';
      var ea = document.getElementById('ea'); if (ea) ea.addEventListener('input', window.nzSpN);
      if (ef.ks.length < 2) return;
      var blk = document.createElement('div'); blk.id = 'esb';
      blk.innerHTML = '<b>Split the amount</b><div class="mu" style="font-size:12px;margin-top:2px">Enter how much went to each one.</div>' +
        ef.ks.map(function (c, i) { return '<div class="esr"><label for="esp' + i + '" style="margin:0">' + esc(c) + '</label><input id="esp' + i + '" type="number" inputmode="decimal" min="0" placeholder="0" value="' + esc(String((ef.sp && ef.sp[c]) || '')) + '" oninput="nzSpN()"></div>'; }).join('') + '<div id="espn"></div>';
      btns[0].parentElement.insertAdjacentElement('afterend', blk); window.nzSpN();
    }
    var _eu = entryUI;
    entryUI = function () {
      _eu.apply(this, arguments);
      try {
        if (!ef || ef.t !== 'Expense' || (me && !ef.grp)) return;
        if (fresh || !ef.ks) { ef.ks = [ef.k]; ef.sp = {}; }
        fresh = false; decorate();
      } catch (e) { }
    };
    var _ec = eCat;
    eCat = function (c) {
      if (!ef || ef.t !== 'Expense' || (me && !ef.grp)) return _ec.apply(this, arguments);
      eRead(); var ks = ef.ks || [ef.k], i = ks.indexOf(c);
      if (!ef.tch) { /* first tap replaces the starting category */ } else if (i >= 0) { if (ks.length > 1) ks.splice(i, 1); } else ks.push(c);
      if (!ef.tch) { ks = [c]; ef.tch = true; } 
      ef.ks = ks; ef.k = ks[0]; entryUI();
    };
    var _sw = eSw;
    eSw = function () { if (ef && ef.grp) return; fresh = true; return _sw.apply(this, arguments); };
    var _oe = openEntry;
    openEntry = function (type, eid, dup) {
      var e = eid && S.t.find(function (x) { return x.id === eid; }), g = e ? gid(e) : '';
      fresh = true;
      if (!g) return _oe.apply(this, arguments);
      var mem = S.t.filter(function (x) { return gid(x) === g; });
      _oe.apply(this, arguments);
      ef.a = Math.round(mem.reduce(function (a, x) { return a + num(x.amt); }, 0) * 100) / 100; ef.ks = mem.map(function (x) { return x.k; }); ef.sp = {};
      mem.forEach(function (x) { ef.sp[x.k] = x.amt; }); ef.grp = dup ? '' : g; ef.tch = true; ef.gm = mem.map(function (x) { return x.id; }); fresh = false; entryUI();
    };
    var _es = eSave;
    eSave = function () {
      if (!ef || ef.t !== 'Expense' || !ef.ks || ef.ks.length < 2 || (me && !ef.grp)) return _es.apply(this, arguments);
      eRead();
      var a = num(ef.a); if (!(a > 0)) return err('Enter an amount above 0.');
      var parts = [], sum = 0, i;
      for (i = 0; i < ef.ks.length; i++) { var v = num(ef.sp && ef.sp[ef.ks[i]]); if (!(v > 0)) return err('Enter an amount for ' + ef.ks[i] + '.'); parts.push([ef.ks[i], Math.round(v * 100) / 100]); sum += v; }
      if (Math.abs(sum - a) > 0.01) return err('The split adds up to ' + inr(sum) + ', not ' + inr(a) + '.');
      if (ef.ks.indexOf('Other expense') >= 0 && !ef.n) return err('Enter a description.');
      var g = ef.grp || uid().replace(/[^a-z0-9]/gi, '').slice(0, 10).toLowerCase(), d = ef.d || today(), gm = ef.gm || [];
      var recs = parts.map(function (x) { var k = x[0]; return { id: uid(), type: 'Expense', cat: (k.indexOf('Other') === 0 ? ef.n : k + (ef.n ? ' · ' + ef.n : '')) + ' [grp:' + g + ']', k: k, n: ef.n, meth: ef.m, amt: x[1], date: d }; });
      closeMd();
      var go = function () { if (gm.length) S.t = S.t.filter(function (x) { return gm.indexOf(x.id) < 0; }); recs.slice().reverse().forEach(function (r) { S.t.unshift(r); }); };
      if (me) { me = ''; act('Entry updated', go); } else { go(); save(); render(); }
    };
    var _dm = delM;
    delM = function (id) {
      var x = S.t.find(function (t) { return t.id === id; }), g = gid(x);
      if (!g) return _dm.apply(this, arguments);
      act('Entry deleted', function () { S.t = S.t.filter(function (t) { return gid(t) !== g; }); });
    };
    if (typeof finBody === 'function') {
      var _fb = finBody;
      finBody = function () {
        var real = S.t, seen = {}, out = [];
        real.forEach(function (x) {
          var g = gid(x); if (!g) { out.push(x); return; }
          if (seen[g]) return; seen[g] = 1;
          var mem = real.filter(function (y) { return gid(y) === g; });
          if (mem.length < 2) { out.push(x); return; }
          var tot = Math.round(mem.reduce(function (a, y) { return a + num(y.amt); }, 0) * 100) / 100, note = (mem[0].n || '');
          out.push(Object.assign({}, x, { k: mem.map(function (y) { return y.k; }).join(', '), n: mem.map(function (y) { return y.k + ' ' + inr(y.amt); }).join(' · ') + (note ? ' · ' + note : ''), amt: tot }));
        });
        S.t = out;
        try { return _fb.apply(this, arguments); } finally { S.t = real; }
      };
    }
  })();

  /* ---- empty CRM: layouts that suit a page with no data yet ---- */
  (function () {
    var st = document.createElement('style');
    st.textContent = '@media (min-width:560px){.nzd:not(.nzd-full){max-width:none}}' +
      '.dvw.nznor .dvhr .ib[title="Message riders"]{display:none}.dvw.nznor .dvhr .ib[title="Delivery team"]{display:none}' +
      '@media (min-width:640px){.nzdg.e{grid-template-columns:minmax(0,1fr)}.nzdg.e>.nzdc:empty{display:none}.nzdg.e>.nzdc{max-width:none;margin:0;width:100%}}' +
      '.nzde .s{background:var(--cd);color:var(--tx);border:1.5px solid var(--bd)}' +
      '.ordx.nzoe .ordxr>.pw{display:none}@media (max-width:1099px){.ordx.nzoe .ordxr{width:100%}.ordx.nzoe .ordxr>button{width:100%;justify-content:center}}.nzde .mu{max-width:none}.ordx.nzoe .ordxs{display:none}.ordx.nzoe .ordxg{grid-template-columns:minmax(0,1fr)}.ordx.nzoe .ordxg>div{width:100%}' +
      '.ordxc .sw input{height:48px;min-height:48px;box-sizing:border-box}';
    document.head.appendChild(st);
  })();
  /* ===== Settings: sections (list on the left on tablet and laptop, full pages on phone) ===== */
  (function () {
    if (typeof settingsV !== 'function' || typeof go !== 'function' || typeof render !== 'function') return;
    var SECS = [
      ['biz', 'Business', 'Name, phone, UPI ID, goal and address', ['Business details']],
      ['menu', 'Menu and team', 'Meals, drinks, riders and weekly menu', ['Menu and delivery team']],
      ['msg', 'Messages', 'WhatsApp messages sent to customers', ['WhatsApp messages']],
      ['bell', 'Notifications', 'Alerts and reminder times', ['Phone notifications']],
      ['data', 'Data and backup', 'Excel import, backup and restore', ['Import from Excel', 'Backup as text']],
      ['acct', 'Account', 'Password, log out, day and night mode', ['Admin account', 'Day and night mode']]
    ];
    var IC = {
      biz: '<path d="M4 9l1-4h14l1 4"/><path d="M5 9v10h14V9"/><path d="M10 19v-5h4v5"/>',
      menu: '<path d="M5 19c0-8 5-14 14-14 0 9-6 14-14 14z"/><path d="M5 19l8-8"/>',
      msg: '<path d="M4 5h16v11H9l-5 4z"/>',
      bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15z"/><path d="M10 21h4"/>',
      data: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3 3 7 3s7-1.3 7-3V6"/><path d="M5 12c0 1.7 3 3 7 3s7-1.3 7-3"/>',
      acct: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.6 3-6 7-6s7 2.4 7 6"/>'
    };
    function sv(k, n) { return '<svg width="' + n + '" height="' + n + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IC[k] + '</svg>'; }
    var CH = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
    var BK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>';
    var st = document.createElement('style');
    st.textContent =
      '.nzq{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;align-items:start}' +
      '.nzq .nzql{background:var(--cd,#fff);border:1px solid var(--bd);border-radius:20px;padding:6px 14px}' +
      '.nzq .nzqi{display:flex;align-items:center;gap:12px;width:100%;min-height:64px;padding:8px 0;border:0;border-bottom:1px solid var(--bd);background:none;color:var(--tx);font:inherit;text-align:left;cursor:pointer;border-radius:0}' +
      '.nzq .nzqi:last-child{border-bottom:0}' +
      '.nzq .nzqi .nzqc{width:40px;height:40px;border-radius:50%;background:var(--ac);color:var(--pr);display:flex;align-items:center;justify-content:center;flex:none}' +
      '.nzq .nzqi .nzqt{flex:1;min-width:0}.nzq .nzqi .nzqt b{display:block;font-size:16px}.nzq .nzqi .nzqt span{display:block;font-size:13px;color:var(--mu,#56645b);overflow-wrap:anywhere}' +
      '.nzq .nzqi>svg{color:var(--mu,#56645b);flex:none}' +
      '.nzq .nzqp{min-width:0}.nzq .nzqp .nzqh{display:flex;align-items:center;gap:8px;margin:0 0 12px}.nzq .nzqp .nzqh h2{margin:0;font-size:20px;text-transform:none;letter-spacing:0;color:var(--tx)}' +
      '.nzq .nzqb{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:50%;border:1px solid var(--bd);background:var(--cd,#fff);color:var(--tx);cursor:pointer;padding:0;flex:none}' +
      '.nzq .nzqp .card{margin:0 0 14px}' +
      '@media (max-width:699px){.nzq:not(.open) .nzqp{display:none}.nzq.open .nzql{display:none}}' +
      '@media (min-width:700px){.nzq{grid-template-columns:minmax(240px,300px) minmax(0,1fr);gap:20px}.nzq .nzqb{display:none}.nzq .nzqp .nzqh{display:none}.nzq .nzqi .nzqc{width:24px;height:24px;background:none;border-radius:0;color:var(--tx)}.nzq .nzqi.on .nzqc{color:var(--pr)}.nzq .nzql{position:sticky;top:16px}' +
      '.nzq .nzqi{padding:8px 10px;border:0;border-radius:14px;min-height:56px}.nzq .nzqi>svg{display:none}.nzq .nzqi.on{background:var(--ac)}.nzq .nzqi.on .nzqt b{color:var(--pr)}.nzq .nzqi .nzqt span{display:none}.nzq .nzql{padding:8px}}';
    document.head.appendChild(st);
    window.nzSetGo = function (k) { window.nzSet = k; render(); window.scrollTo(0, 0); };
    var og = go;
    go = function (t) { if (t === 'settings') window.nzSet = null; return og.apply(this, arguments); };
    var o0 = settingsV;
    settingsV = function () {
      var h = o0.apply(this, arguments);
      try {
        if (h.indexOf('class="setg"') < 0) return h;
        var d = document.createElement('div'); d.innerHTML = h;
        var cards = [].slice.call(d.querySelectorAll('.setg .card'));
        var used = {}, cur = window.nzSet || 'biz', list = '', body = '', sec;
        function head(c) { var b = c.querySelector('b'); return b ? b.textContent.trim() : ''; }
        SECS.forEach(function (s) {
          list += '<button class="nzqi' + (s[0] === cur ? ' on' : '') + '" onclick="nzSetGo(\'' + s[0] + '\')"><span class="nzqc">' + sv(s[0], 20) + '</span><span class="nzqt"><b>' + s[1] + '</b><span>' + s[2] + '</span></span>' + CH + '</button>';
          if (s[0] === cur) sec = s;
        });
        var inner = '';
        cards.forEach(function (c, i) { if (sec[3].indexOf(head(c)) >= 0) { inner += c.outerHTML; used[i] = 1; } });
        if (cur === 'data') cards.forEach(function (c, i) { var t = head(c); if (!used[i] && SECS.every(function (s) { return s[3].indexOf(t) < 0; })) { inner += c.outerHTML; used[i] = 1; } });
        var ph = d.querySelector('.ph');
        return (ph ? ph.outerHTML : '<h1>Settings</h1>') +
          '<div class="nzq' + (window.nzSet ? ' open' : '') + '"><div class="nzql">' + list + '</div><div class="nzqp"><div class="nzqh"><button class="nzqb" aria-label="Back to Settings" onclick="nzSetGo(null)">' + BK + '</button><h2>' + sec[1] + '</h2></div>' + inner + '</div></div>';
      } catch (e) { return h; }
    };
  })();
  /* ===== Issues page: summary tiles, Open / Solved / All tabs, tagged cards, complimentary gift wording ===== */
  (function () {
    if (typeof issuesV !== 'function' || typeof IS === 'undefined') return;
    var st = document.createElement('style');
    st.textContent =
      '.nzis-t{display:flex;gap:10px;margin:0 0 14px}' +
      '.nzis-t>div{flex:1;min-width:0;border-radius:18px;padding:14px 16px}' +
      '.nzis-t b{display:block;font-size:28px;line-height:1;font-weight:800}' +
      '.nzis-t span{display:block;font-size:13px;margin-top:6px;color:var(--tx)}' +
      '.nzis-t .o{background:#FBF1D2}.nzis-t .o b{color:#7a5600}.nzis-t .s{background:#DDF3E6}.nzis-t .s b{color:#03382b}' +
      '.nzis-b{display:flex;gap:6px;padding:4px;background:var(--ac);border-radius:999px;align-self:flex-start;max-width:100%;width:max-content;margin:0 0 14px}' +
      '.nzis-b button{min-height:40px;padding:0 14px;border-radius:999px;border:0;background:none;color:var(--mu);font:inherit;font-weight:700;display:inline-flex;align-items:center;gap:8px;cursor:pointer;box-shadow:none}' +
      '.nzis-b button.on{background:var(--cd,#fff);color:var(--tx);box-shadow:0 2px 8px rgba(29,42,34,.1)}' +
      '.nzis-b button i{font-style:normal;font-size:12px;border-radius:999px;padding:1px 8px;background:var(--bd);color:var(--tx)}' +
      '.nzis-b button.on i{background:var(--ac);color:var(--pr)}' +
      '.isw .isc .isi{width:40px;height:40px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;flex:none}' +
      '.isw .isc.k-pb .isi{background:#FBF1D2;color:#7a5600}.isw .isc.k-ok .isi{background:#DDF3E6;color:var(--pr)}' +
      '.isw .isc .nzis-g{font-size:12px;font-weight:700;padding:3px 10px;border-radius:999px;background:var(--ac);color:var(--tx);white-space:nowrap}' +
      '.isw .isc .nzis-g.r{background:#E3EFFB;color:#1a4a7a}' +
      '.isw .isc .isp{display:none}' +
      'html.crm[data-theme="dark"] .nzis-t .o{background:#3a2f12}html.crm[data-theme="dark"] .nzis-t .o b{color:#f0c96a}html.crm[data-theme="dark"] .nzis-t .s{background:#12352a}html.crm[data-theme="dark"] .nzis-t .s b{color:#8be0b5}html.crm[data-theme="dark"] .isw .isc.k-pb .isi{background:#3a2f12;color:#f0c96a}html.crm[data-theme="dark"] .isw .isc.k-ok .isi{background:#12352a;color:#8be0b5}html.crm[data-theme="dark"] .isw .isc .nzis-g.r{background:#1b3550;color:#a9d0f5}' +
      '@media (prefers-color-scheme:dark){html.crm:not([data-theme="light"]) .nzis-t .o{background:#3a2f12}html.crm:not([data-theme="light"]) .nzis-t .o b{color:#f0c96a}html.crm:not([data-theme="light"]) .nzis-t .s{background:#12352a}html.crm:not([data-theme="light"]) .nzis-t .s b{color:#8be0b5}html.crm:not([data-theme="light"]) .isw .isc.k-pb .isi{background:#3a2f12;color:#f0c96a}html.crm:not([data-theme="light"]) .isw .isc.k-ok .isi{background:#12352a;color:#8be0b5}html.crm:not([data-theme="light"]) .isw .isc .nzis-g.r{background:#1b3550;color:#a9d0f5}}';
    document.head.appendChild(st);
    var oi = issuesV;
    issuesV = function () {
      var h = oi.apply(this, arguments);
      try {
        var d = document.createElement('div'); d.innerHTML = h;
        var hd = d.querySelector('.dvh'); if (!hd) return h;
        var week = Date.now() - 7 * 864e5, open = 0, sol = 0;
        IS.forEach(function (i) { if (i.st === 'Open') open++; else if (i.sat && new Date(i.sat).getTime() >= week) sol++; });
        var f = (window.ISV && ISV.f) || 'open', n = { open: 0, solved: 0, all: IS.length };
        IS.forEach(function (i) { if (i.st === 'Open') n.open++; else n.solved++; });
        var tabs = '<div class="nzis-b" role="tablist">' + [['open', 'Open'], ['solved', 'Solved'], ['all', 'All']].map(function (t) {
          return '<button role="tab" aria-selected="' + (f === t[0]) + '" class="' + (f === t[0] ? 'on' : '') + '" onclick="ISV.f=\'' + t[0] + '\';render()">' + t[1] + '<i>' + n[t[0]] + '</i></button>';
        }).join('') + '</div>';
        var tiles = '<div class="nzis-t"><div class="o"><b>' + open + '</b><span>Open now</span></div><div class="s"><b>' + sol + '</b><span>Solved this week</span></div></div>';
        var pw = d.querySelector('.nzrf'); if (pw) pw.parentNode.removeChild(pw);
        var oldChs = d.querySelector('.chs'); if (oldChs) oldChs.parentNode.removeChild(oldChs);
        hd.insertAdjacentHTML('afterend', tiles + tabs);
        [].forEach.call(d.querySelectorAll('.isc'), function (c) {
          var m = c.querySelector('.ism'), hh = c.querySelector('.ish');
          if (m && hh) { var r = /^Reported by/.test(m.textContent.trim()); hh.insertAdjacentHTML('beforeend', '<span class="nzis-g' + (r ? ' r' : '') + '">' + (r ? 'Rider report' : 'Office') + '</span>'); }
        });
        [].forEach.call(d.querySelectorAll('.isr b'), function (b) { b.textContent = b.textContent.replace(/free (days?)\b/, 'complimentary $1'); });
        return d.innerHTML;
      } catch (e) { return h; }
    };
    if (typeof solveIssue === 'function') {
      var os = solveIssue;
      solveIssue = function () {
        var r = os.apply(this, arguments);
        try {
          var m = document.getElementById('md');
          if (m) m.innerHTML = m.innerHTML
            .replace('Give free extra days on the plan?', 'Add a complimentary gift?')
            .replace(/>No<\/button>/, '>Nothing</button>')
            .replace('Free days are only for prepaid plans.', 'Complimentary gifts are only for prepaid plans.')
            .replace('so free days can’t be added here.', 'so complimentary days can’t be added here.');
        } catch (e) {}
        return r;
      };
    }
  })();
  /* ===== Toast and Undo: dark pill, green-tinted Undo button, thin timer bar ===== */
  (function () {
    var st = document.createElement('style');
    st.textContent =
      '.crm .toast{background:#14231c;color:#fff;border:1px solid rgba(255,255,255,.08);padding:8px 8px 8px 20px;gap:14px;box-shadow:0 14px 36px rgba(20,35,28,.32);font-weight:600}' +
      'html.crm[data-theme="dark"] .toast{background:#1d3128;border-color:#2d4a3b}' +
      '@media (prefers-color-scheme:dark){html.crm:not([data-theme="light"]) .toast{background:#1d3128;border-color:#2d4a3b}}' +
      '.crm .toast button{display:inline-flex;align-items:center;gap:0!important;column-gap:0!important;min-height:40px;padding:0 16px;border-radius:999px;background:#d6ede3;color:#03382b;text-decoration:none;font-weight:800;border:0;white-space:nowrap}' +
      '.crm .toast button span{display:inline;margin:0;padding:0;font-variant-numeric:tabular-nums}' +
            '.crm .toast .tbar{height:3px;background:#8be0b5;opacity:.9}.crm .toast{z-index:60}@media (max-width:559px){.crm .toast{bottom:calc(168px + env(safe-area-inset-bottom,0px));max-width:calc(100vw - 28px);width:max-content;white-space:normal;overflow-wrap:anywhere;border-radius:20px;font-size:14px;line-height:1.35}}';
    document.head.appendChild(st);
  })();
  /* ===== Stat cards: no coloured top stroke on any page, only a featured card keeps its colour ===== */
  (function () {
    var st = document.createElement('style');
    st.textContent = 'html.crm .stat.t1,html.crm .stat.t2,html.crm .stat.t3,html.crm .stat.t4{box-shadow:var(--shc)}' +
      'html.crm .nzrp .stat{border-color:transparent;box-shadow:none}html.crm .nzrp .stat.t3{background:#D6EDE3}html.crm .nzrp .stat.t4{background:#E3EFFB}html.crm .nzrp .stat.t2{background:#FBF1D2}html.crm .nzrp .stat.t1{background:#EEE6F5}' +
      'html.crm[data-theme="dark"] .nzrp .stat.t3{background:#12352a}html.crm[data-theme="dark"] .nzrp .stat.t4{background:#1b3550}html.crm[data-theme="dark"] .nzrp .stat.t2{background:#3a2f12}html.crm[data-theme="dark"] .nzrp .stat.t1{background:#2f2545}' +
      '@media (prefers-color-scheme:dark){html.crm:not([data-theme="light"]) .nzrp .stat.t3{background:#12352a}html.crm:not([data-theme="light"]) .nzrp .stat.t4{background:#1b3550}html.crm:not([data-theme="light"]) .nzrp .stat.t2{background:#3a2f12}html.crm:not([data-theme="light"]) .nzrp .stat.t1{background:#2f2545}}';
    document.head.appendChild(st);
  })();
  /* ===== Reports chart: rounded gradient bars, light grid lines, dashed striped bar for the period still in progress ===== */
  (function () {
    if (typeof trend !== 'function') return;
    trend = function (k, L) {
      var b = rgB(k), ds = S.t.map(function (x) { return x.date; }).concat(S.o.map(function (o) { return o.date; })).sort(), T = today();
      var s = b && b[0] !== '0000-01-01' ? b[0] : (ds[0] || T), e = b && b[1] !== '9999-12-31' ? b[1] : T;
      if (e < s) e = s;
      var n = Math.round((new Date(e + 'T00:00:00') - new Date(s + 'T00:00:00')) / 864e5) + 1, u = n <= 31 ? 'd' : n <= 180 ? 'w' : 'm';
      var mon = function (d) { return addDay(d, -((new Date(d + 'T00:00:00').getDay() + 6) % 7)); };
      var key = function (d) { return u === 'd' ? d : u === 'w' ? mon(d) : d.slice(0, 7); };
      var keys = [], seen = {}, cur = s;
      while (cur <= e) { var kk = key(cur); if (!seen[kk]) { seen[kk] = 1; keys.push(kk); } cur = addDay(cur, 1); }
      var m = {};
      keys.forEach(function (kk) { m[kk] = { i: 0, e: 0 }; });
      L.forEach(function (x) { var kk = key(x.date); if (m[kk]) { if (x.type === 'Income') m[kk].i += x.amt; else m[kk].e += x.amt; } });
      var lab = function (kk) { return u === 'd' ? (n <= 7 ? new Date(kk + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short' }) : kk.slice(8)) : u === 'w' ? fs(kk) : new Date(kk + '-01T00:00:00').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }); };
      var mx = Math.max.apply(null, [1].concat(keys.map(function (kk) { return Math.max(m[kk].i, m[kk].e); })));
      if (!L.length) return '<div class="mu" style="padding:20px 0">No income or expenses in this period.</div>';
      var nowK = key(T), hasNow = keys.length > 1 && keys.indexOf(nowK) > -1;
      var size = keys.length <= 7 ? 'nzc-l' : keys.length <= 16 ? 'nzc-m' : 'nzc-s';
      var H = 132;
      return '<div class="rch nzcb ' + size + '">' + keys.map(function (kk) {
        var v = m[kk], now = hasNow && kk === nowK;
        return '<div class="rb' + (now ? ' nzc-now' : '') + '" title="' + lab(kk) + ': income ' + inr(v.i) + ', expenses ' + inr(v.e) + (now ? ' (still in progress)' : '') + '">' +
          '<div class="rbs"><i class="ri" style="height:' + (v.i ? Math.max(14, v.i / mx * H) : 0) + 'px"></i><i class="re" style="height:' + (v.e ? Math.max(14, v.e / mx * H) : 0) + 'px"></i></div><span>' + lab(kk) + '</span></div>';
      }).join('') + '</div>' + (hasNow ? '<div class="nzc-note"><i></i>Dashed bar: this ' + (u === 'd' ? 'day' : u === 'w' ? 'week' : 'month') + ' is still in progress</div>' : '');
    };
    var st = document.createElement('style');
    st.textContent =
      'html.crm .rch.nzcb{gap:0;padding:0 0 2px;min-height:0;align-items:flex-start}' +
      'html.crm .nzcb .rb{flex:1 0 auto;min-width:0;gap:8px;align-items:stretch}' +
      'html.crm .nzcb .rbs{height:132px;justify-content:center;gap:4px;padding:0 6px;box-sizing:content-box;border-bottom:1px solid var(--bd);background:linear-gradient(var(--bd) 1px,transparent 1px) 0 0/100% 33px repeat-y;opacity:1}' +
      'html.crm .nzcb .rb span{text-align:center}' +
      'html.crm .nzcb .ri,html.crm .nzcb .re{border-radius:999px;box-sizing:border-box;opacity:1;width:var(--nzw,10px)}' +
      'html.crm .nzcb.nzc-l{--nzw:22px}html.crm .nzcb.nzc-m{--nzw:13px}html.crm .nzcb.nzc-s{--nzw:8px}html.crm .nzcb.nzc-s .rbs{gap:2px;padding:0 3px}html.crm .nzcb.nzc-s .rb{min-width:22px}' +
      '@media (max-width:520px){html.crm .nzcb.nzc-l{--nzw:15px}html.crm .nzcb.nzc-l .rbs{gap:3px;padding:0 3px}html.crm .nzcb.nzc-l .rb{min-width:0}html.crm .nzcb.nzc-m{--nzw:9px}html.crm .nzcb.nzc-m .rbs{gap:2px;padding:0 2px}html.crm .nzcb.nzc-m .rb{min-width:0}}' +
      'html.crm .nzcb.nzc-m .rb{min-width:34px}html.crm .nzcb.nzc-l .rb{min-width:44px}' +
      'html.crm .nzcb .ri{background:linear-gradient(180deg,#03382B 0%,#05523B 55%,#A5D2BC 100%)}' +
      'html.crm .nzcb .re{background:linear-gradient(180deg,#7A4B08 0%,#C88A1C 55%,#F2DCA5 100%)}' +
      'html.crm .nzcb .nzc-now .ri{background:repeating-linear-gradient(135deg,rgba(5,82,59,.22) 0 5px,rgba(5,82,59,.07) 5px 10px);border:1.5px dashed #05523B}' +
      'html.crm .nzcb .nzc-now .re{background:repeating-linear-gradient(135deg,rgba(200,138,28,.28) 0 5px,rgba(200,138,28,.08) 5px 10px);border:1.5px dashed #B07A18}' +
      '.nzc-note{display:flex;align-items:center;gap:8px;margin-top:10px;font-size:12px;color:var(--mu)}.nzc-note i{width:18px;height:12px;border-radius:999px;border:1.5px dashed #05523B;background:repeating-linear-gradient(135deg,rgba(5,82,59,.22) 0 4px,rgba(5,82,59,.07) 4px 8px)}' +
      'html.crm .nzrb .card>.mu:first-child .sw2:nth-of-type(1){background:linear-gradient(180deg,#03382B,#A5D2BC)!important}' +
      'html.crm .nzrb .card>.mu:first-child .sw2:nth-of-type(2){background:linear-gradient(180deg,#7A4B08,#F2DCA5)!important;opacity:1!important}' +
      'html.crm[data-theme="dark"] .nzcb .ri{background:linear-gradient(180deg,#3BB284 0%,#2A8A66 50%,#1A4A39 100%)}' +
      'html.crm[data-theme="dark"] .nzcb .re{background:linear-gradient(180deg,#E8AE48 0%,#B98228 50%,#4A3714 100%)}' +
      'html.crm[data-theme="dark"] .nzcb .nzc-now .ri{background:repeating-linear-gradient(135deg,rgba(59,178,132,.3) 0 5px,rgba(59,178,132,.1) 5px 10px);border-color:#3BB284}' +
      'html.crm[data-theme="dark"] .nzcb .nzc-now .re{background:repeating-linear-gradient(135deg,rgba(232,174,72,.3) 0 5px,rgba(232,174,72,.1) 5px 10px);border-color:#E8AE48}' +
      'html.crm[data-theme="dark"] .nzc-note i{border-color:#3BB284}' +
      'html.crm[data-theme="dark"] .nzrb .card>.mu:first-child .sw2:nth-of-type(1){background:linear-gradient(180deg,#3BB284,#1A4A39)!important}html.crm[data-theme="dark"] .nzrb .card>.mu:first-child .sw2:nth-of-type(2){background:linear-gradient(180deg,#E8AE48,#4A3714)!important}' +
      '@media (prefers-color-scheme:dark){html.crm:not([data-theme="light"]) .nzcb .ri{background:linear-gradient(180deg,#3BB284 0%,#2A8A66 50%,#1A4A39 100%)}html.crm:not([data-theme="light"]) .nzcb .re{background:linear-gradient(180deg,#E8AE48 0%,#B98228 50%,#4A3714 100%)}' +
      'html.crm:not([data-theme="light"]) .nzcb .nzc-now .ri{background:repeating-linear-gradient(135deg,rgba(59,178,132,.3) 0 5px,rgba(59,178,132,.1) 5px 10px);border-color:#3BB284}html.crm:not([data-theme="light"]) .nzcb .nzc-now .re{background:repeating-linear-gradient(135deg,rgba(232,174,72,.3) 0 5px,rgba(232,174,72,.1) 5px 10px);border-color:#E8AE48}' +
      'html.crm:not([data-theme="light"]) .nzrb .card>.mu:first-child .sw2:nth-of-type(1){background:linear-gradient(180deg,#3BB284,#1A4A39)!important}html.crm:not([data-theme="light"]) .nzrb .card>.mu:first-child .sw2:nth-of-type(2){background:linear-gradient(180deg,#E8AE48,#4A3714)!important}}';
    document.head.appendChild(st);
  })();
  /* ===== Minimal motion: page change, chart bars, dialogs, menus, press feedback, sync bar. All off when the device asks for reduced motion ===== */
  (function () {
    var css = '@media (prefers-reduced-motion:no-preference){' +
      '@keyframes nzin{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}' +
      '@keyframes nzfade{from{opacity:0}to{opacity:1}}' +
      '@keyframes nzpop{from{opacity:0;transform:translateY(14px) scale(.985)}to{opacity:1;transform:none}}' +
      '@keyframes nzmenu{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}' +
      '@keyframes nzgrow{from{transform:scaleY(.04);opacity:.4}to{transform:none;opacity:1}}' +
      '@keyframes nzslide{0%{left:-35%}100%{left:100%}}' +
      '#app.nzmv>*{animation:nzin .26s cubic-bezier(.2,.7,.2,1) backwards}' +
      '#app.nzmv>*:nth-child(2){animation-delay:.04s}#app.nzmv>*:nth-child(3){animation-delay:.08s}#app.nzmv>*:nth-child(4){animation-delay:.12s}#app.nzmv>*:nth-child(5){animation-delay:.16s}#app.nzmv>*:nth-child(n+6){animation-delay:.2s}' +
      '#app.nzmv .nzcb .ri,#app.nzmv .nzcb .re{transform-origin:50% 100%;animation:nzgrow .55s cubic-bezier(.2,.7,.2,1) backwards}' +
      '#app.nzmv .nzcb .rb:nth-child(1) i{animation-delay:0.13s}#app.nzmv .nzcb .rb:nth-child(2) i{animation-delay:0.18s}#app.nzmv .nzcb .rb:nth-child(3) i{animation-delay:0.23s}#app.nzmv .nzcb .rb:nth-child(4) i{animation-delay:0.28s}#app.nzmv .nzcb .rb:nth-child(5) i{animation-delay:0.33s}#app.nzmv .nzcb .rb:nth-child(6) i{animation-delay:0.38s}#app.nzmv .nzcb .rb:nth-child(7) i{animation-delay:0.43s}#app.nzmv .nzcb .rb:nth-child(8) i{animation-delay:0.48s}#app.nzmv .nzcb .rb:nth-child(9) i{animation-delay:0.53s}#app.nzmv .nzcb .rb:nth-child(10) i{animation-delay:0.58s}#app.nzmv .nzcb .rb:nth-child(11) i{animation-delay:0.63s}#app.nzmv .nzcb .rb:nth-child(12) i{animation-delay:0.68s}' +
      '.mdb:not([hidden]){animation:nzfade .18s ease}.mdb:not([hidden])>*{animation:nzpop .24s cubic-bezier(.2,.8,.2,1)}' +
      '.pop:not([hidden]){animation:nzmenu .15s ease-out}' +
      'html.crm button:not(:disabled):active,html.crm .btn:active{transform:scale(.97)}' +
      '#nzsyb i{animation:nzslide 1s ease-in-out infinite}' +
      '}' +
      '#nzsyb{position:fixed;left:0;right:0;top:0;height:2px;z-index:9999;overflow:hidden;opacity:0;transition:opacity .25s;pointer-events:none}html.nz-sync #nzsyb{opacity:1}' +
      '#nzsyb i{position:absolute;top:0;bottom:0;left:-35%;width:35%;background:linear-gradient(90deg,transparent,#2a8a66,transparent)}';
    var st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);

    // one soft fade-and-rise each time you open a page or switch a Reports view or Settings section
    var last = '';
    if (typeof render === 'function') {
      var oR = render;
      render = function () {
        var k = (typeof tab !== 'undefined' ? tab : '') + '|' + (typeof rtab !== 'undefined' ? rtab : '') + '|' + (window.nzSet || '');
        var changed = k !== last; last = k;
        var r = oR.apply(this, arguments);
        if (changed) { var a = document.getElementById('app'); if (a) { a.classList.remove('nzmv'); void a.offsetWidth; a.classList.add('nzmv'); } }
        return r;
      };
    }

    // thin green line at the top while data is being saved or loaded
    var bar = document.createElement('div');
    bar.id = 'nzsyb'; bar.setAttribute('aria-hidden', 'true'); bar.innerHTML = '<i></i>';
    document.body.appendChild(bar);
    var busy = 0;
    function mark() { document.documentElement.classList.toggle('nz-sync', busy > 0); }
    ['push', 'pull', 'runSync'].forEach(function (nm) {
      var f = window[nm];
      if (typeof f !== 'function') return;
      window[nm] = function () {
        var r = f.apply(this, arguments);
        if (r && typeof r.then === 'function') { busy++; mark(); var d = function () { busy = Math.max(0, busy - 1); mark(); }; r.then(d, d); }
        return r;
      };
    });
  })();
  /* ---- Business details: email and Instagram for customer statements ---- */
  (function () {
    if (typeof bizC !== 'function' || typeof bizSave !== 'function') return;
    var oC = bizC, oS = bizSave;
    bizC = function () {
      var b = S.biz || {};
      return oC().replace('<label for="ba">Address</label>',
        '<div class="fg2"><div><label for="bem">Email (shown on customer statements)</label><input id="bem" type="email" inputmode="email" placeholder="e.g. hello@nutryzo.com" value="' + esc(b.email || '') + '"></div>' +
        '<div><label for="big">Instagram ID</label><input id="big" placeholder="e.g. @nutryzo" value="' + esc(b.ig || '') + '"></div></div><label for="ba">Address</label>');
    };
    bizSave = function () {
      var e = $('#bem'), g = $('#big');
      if (e && g && val('bn')) { S.biz = S.biz || {}; S.biz.email = String(e.value || '').trim(); S.biz.ig = String(g.value || '').trim(); }
      oS();
    };
  })();
  /* ---- Phone back button / swipe-back closes an open dialog instead of leaving the website ---- */
  (function () {
    var md = document.getElementById('md');
    if (!md || !window.MutationObserver || !history.pushState) return;
    var open = false, popping = false;
    new MutationObserver(function () {
      var vis = !md.hidden;
      if (vis && !open) { open = true; try { history.pushState({ nzmd: 1 }, ''); } catch (e) {} }
      else if (!vis && open) { open = false; if (!popping && history.state && history.state.nzmd) { try { history.back(); } catch (e) {} } }
    }).observe(md, { attributes: true, attributeFilter: ['hidden'] });
    window.addEventListener('popstate', function () { if (open) { popping = true; md.hidden = true; open = false; popping = false; } });
  })();
})(); out;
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
      '.nzrb .sbar{height:12px;border-radius:999px;background:var(--bd);overflow:hidden}.nzrb .sbar i:first-child{background:var(--pr)!important}.nzrb-exp .sbar i:first-child{background:var(--wn)!important}.nzrb .fl{font-size:15px}' +
      '.nzosh{display:flex;align-items:baseline;justify-content:space-between;gap:10px}.nzot3{font-size:13px;font-weight:700;color:var(--mu)}' +
      '.nzo3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:0 0 12px}.nzot2{border:0;border-radius:20px;padding:14px 16px;display:flex;flex-direction:column;gap:2px;box-shadow:none}.nzot2 span{font-size:13px;font-weight:600;color:var(--mu)}.nzot2 b{font-size:28px;line-height:1.1}.nzot2 small{font-size:12px;color:var(--mu)}' +
      '.nzot2.p{background:#FBF1D2}.nzot2.d{background:#DDF3E6}.nzot2.c{background:#E8ECE9}' +
      '.nzosw{margin:0 0 22px}.nzosb{display:flex;gap:3px;height:8px}.nzosb i{display:block;border-radius:2px;min-width:0}.nzosb i:first-child{border-radius:4px 2px 2px 4px}.nzosb i:last-child{border-radius:2px 4px 4px 2px}.nzosb i:only-child{border-radius:4px}.nzosb i[style*="flex:0"]{display:none}.nzosb .p{background:#E0A100}.nzosb .d{background:var(--pr)}.nzosb .c{background:#C4C9C6}' +
      '@media (max-width:559px){.nzo3{gap:8px}.nzot2{padding:12px}.nzot2 b{font-size:24px}.nzot2 small{display:none}.nzosh{flex-direction:column;gap:0}}' +
      '.nzrr{display:flex;gap:12px;align-items:center;flex-wrap:wrap;justify-content:flex-end}.nzrr .nzrf{margin:0;order:-1}.nzrr .nzrf button.pt{width:210px}' +
      '' +
      '.nzrc2>div{display:flex;flex-direction:column}.nzrc2>div>.card{flex:1}.nzot{float:right;font-size:12px;font-weight:700;color:var(--wn);text-transform:none;letter-spacing:0}' +
      '@media (min-width:900px){.g4.nzrp{grid-template-columns:repeat(4,minmax(0,1fr))}.nzrp .stat.t3{grid-column:auto;order:1}.nzrp .stat.t4{order:2}.nzrp .stat.t2{order:3}.nzrp .stat.t1{order:4}}' +
      '@media (max-width:559px){.ph.nzrh{flex-direction:column;align-items:stretch;gap:10px}.ph.nzrh>div{width:100%;flex:none}.nzrr{flex-direction:column;align-items:stretch;gap:10px}.nzrr .nzrf{order:0}.nzrr .nzrf button.pt,.nzrr .nzrf .pop{width:100%}}' +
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
      '.nzbulk .nzbi2 svg{display:none}.nzbulk .w{background:#fff;color:#141414;border:0}.nzbulk .g{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.5)}' +
      '.nzpph{display:inline-flex}' +
      '.nzt .tag{white-space:nowrap}.nzpin{display:none}.nzbulk b,.nzbulk span{white-space:nowrap}.nzbulk button{padding:0 12px!important}' +
      '.nzhd .nzar,.nzhd .nzpy{font-size:12px}' +
      /* phone */
      '@media (max-width:559px){' +
      '.nzhd{display:none}' +
      '.nzbar .pw:first-of-type,.nzbar .pw#nzf{flex:1}.nzbar .pw#nzf .pt{width:100%}.nzsl{display:none!important}.nzdl{width:42px!important;height:42px!important;flex:none}.nzbar .pw .pt{min-width:0}' +
      '.nzrow{grid-template-columns:1fr auto 28px;grid-template-areas:"n du ac" "n st ac";gap:4px 12px;padding:10px 14px;min-height:76px}' +
      '.nzcard.nzsel .nzrow{grid-template-columns:28px 1fr auto 28px;grid-template-areas:"k n du ac" "k n st ac"}' +
      '.nzk{grid-area:k}.nzn{grid-area:n}.nzdu{grid-area:du;justify-self:end;align-self:end}.nzdu.z{display:none}.nzst{grid-area:st;justify-self:end;align-self:start}.nzac{grid-area:ac}' +
      '.nzdu.z+.nzst{align-self:center;grid-row:1 / span 2}' +
      '.nzcard.nzsel .nzk{display:flex}.nzcard.nzsel .nzac{display:none}' +
      '.nzpl,.nzar,.nzpy,.nzac .nzc,.nzco{display:none!important}' +
      '.nzs2{display:block}' +
      '.nzbulk{position:fixed;left:12px;right:12px;bottom:92px;z-index:40;box-shadow:0 12px 30px rgba(2,44,34,.35);margin:0;border-radius:20px;gap:6px;padding:10px 12px}.nzbulk button{padding:0 11px!important;font-size:12.5px}.nzbulk .w svg{display:none}.nzbulk .nzbi2 span{display:none}.nzbulk .nzbi2 svg{display:block}.nzbulk .nzbi2{width:40px;min-height:40px;padding:0!important;display:inline-flex;align-items:center;justify-content:center;flex:none}' +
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
          '<button class="g nzbi2" aria-label="Download selected customers" onclick="nzPdf()"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg><span>Download</span></button>' +
          '<button class="g nzbi2" aria-label="Clear selection" onclick="nzClr()"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg><span>Clear</span></button></div>';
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
        '<button class="ib nzdl" style="border:1.5px solid var(--bd);border-radius:50%;width:44px;height:44px" aria-label="Download customers" title="Download customers as PDF" onclick="nzPdf()"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg></button></div>' +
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
      var out = [['Name', 'Phone', 'Area', 'Payment', 'Plan starts', 'Plan ends', 'Due (Rs)', 'Status', 'Orders delivered', 'Orders pending', 'Orders cancelled', 'Last delivered', 'Next delivery', 'Skip days'].join(',')];
      nzPick().list.forEach(function (c) {
        var e = planEnd(c);
        var os = S.o.filter(function (o) { return o.cid === c.id; });
        out.push([c.name, c.phone, c.area, c.pay, c.sdate || '', e || '', cst(c).due || 0, status(c)[1], os.filter(function (o) { return o.status === 'Delivered'; }).length, os.filter(open).length, os.filter(function (o) { return o.status === 'Rejected'; }).length, os.filter(function (o) { return o.status === 'Delivered'; }).map(function (o) { return o.date; }).sort().pop() || '', os.filter(open).map(function (o) { return o.date; }).sort()[0] || '', Array.from(new Set(c.hol || [])).sort().join(' ')].map(q).join(','));
      });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + out.join('\n')], { type: 'text/csv;charset=utf-8' }));
      a.download = 'nutryzo-customers.csv';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      toast('Customers file downloaded.');
    };

    /* ---- Customers PDF: picks the selected customers (or the whole view), shows a preview, then saves a branded PDF ---- */
    function nzPick() {
      var ids = Object.keys(sel);
      if (!ids.length) return { list: lastL.map(function (x) { return x.c; }), sel: false };
      var seen = {}, out = [];
      lastL.forEach(function (x) { if (sel[x.c.id]) { out.push(x.c); seen[x.c.id] = 1; } });
      S.c.forEach(function (c) { if (sel[c.id] && !seen[c.id]) out.push(c); });
      return { list: out, sel: true };
    }
    function nzPlain(h) { var d = document.createElement('div'); d.innerHTML = h; return (d.textContent || '').replace(/\s+/g, ' ').trim(); }
    function nzRows(list) {
      return list.map(function (c, i) {
        var due = cst(c).due || 0, st = '';
        try { st = String(status(c)[1] || ''); } catch (e) {}
        var os = S.o.filter(function (o) { return o.cid === c.id; }), hol = Array.from(new Set((c.hol || []).filter(Boolean))).sort();
        var dl = os.filter(function (o) { return o.status === 'Delivered'; }).map(function (o) { return o.date; }).sort(), nx = os.filter(open).map(function (o) { return o.date; }).sort();
        return { last: dl.length ? dl[dl.length - 1] : '', next: nx.length ? nx[0] : '', ps: c.sdate || '', pe: planEnd(c) || '', od: os.filter(function (o) { return o.status === 'Delivered'; }).length, op: os.filter(open).length, oc: os.filter(function (o) { return o.status === 'Rejected'; }).length, hol: hol, n: i + 1, name: c.name || '', phone: c.phone || '', area: c.area || '', plan: nzPlain(planCell(c)).replace(/^No fixed plan$/, 'No fixed plan'), pay: c.pay || '', due: due, st: st };
      });
    }
    function nzStC(t) {
      t = t.toLowerCase();
      if (/active|paid/.test(t)) return '#1F7A58';
      if (/trial/.test(t)) return '#3B5BDB';
      if (/end|skip|due|pause/.test(t)) return '#C2410C';
      return '#5B6B63';
    }
    var NZ_BRAND = 'data:image/jpeg;base64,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';
    function nzDraw(list, isSel) {
      var fam = (getComputedStyle(document.body).fontFamily || 'sans-serif');
      var W = 1240, H = 1754, M = 80, RH = 76, SH = 90, BH = RH + SH, brand = (typeof bizN === 'function' ? bizN() : 'Nutryzo'), B = S.biz || {};
      var rows = nzRows(list), tot = rows.reduce(function (a, r) { return a + r.due; }, 0), owing = rows.filter(function (r) { return r.due > 0; }).length;
      var logo = null, brandImg = null;
      function ld(u) { return new Promise(function (res) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = function () { res(null); }; im.src = u; }); }
      var logoP = Promise.all([B.logo ? ld(B.logo) : null, ld(NZ_BRAND)]);
      var fl = document.fonts ? Promise.all([document.fonts.load('400 24px ' + fam), document.fonts.load('600 24px ' + fam), document.fonts.load('700 24px ' + fam)]).catch(function () {}) : Promise.resolve();
      return Promise.all([logoP, fl]).then(function (r) {
        brandImg = r[0][1]; logo = r[0][0] || brandImg;
        var firstCap = Math.floor((H - 110 - 410) / BH), nextCap = Math.floor((H - 110 - 250) / BH);
        var pages = [], i = 0;
        pages.push(rows.slice(0, firstCap)); i = firstCap;
        while (i < rows.length) { pages.push(rows.slice(i, i + nextCap)); i += nextCap; }
        var when = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + ', ' + new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
        var cols = [['#', 50, 'l'], ['Name', 270, 'l'], ['Area', 160, 'l'], ['Plan', 170, 'l'], ['Payment', 110, 'l'], ['Due', 120, 'r'], ['Status', 200, 'l']];
        function F(w, px) { return w + ' ' + px + 'px ' + fam; }
        function rr(x, c, a, y, w, h, rad, fill) { x.beginPath(); x.moveTo(a + rad, y); x.arcTo(a + w, y, a + w, y + h, rad); x.arcTo(a + w, y + h, a, y + h, rad); x.arcTo(a, y + h, a, y, rad); x.arcTo(a, y, a + w, y, rad); x.closePath(); x.fillStyle = fill; x.fill(); }
        function fit(x, t, w) { t = String(t); if (x.measureText(t).width <= w) return t; while (t.length > 1 && x.measureText(t + '…').width > w) t = t.slice(0, -1); return t + '…'; }
        function mark(x, cx, cy, sz, wm) {
          if (logo) { x.save(); x.beginPath(); x.arc(cx, cy, sz / 2, 0, 6.2832); x.clip(); x.drawImage(logo, cx - sz / 2, cy - sz / 2, sz, sz); x.restore(); }
          else { rr(x, 0, cx - sz / 2, cy - sz / 2, sz, sz, sz * .28, '#1F9D55'); x.fillStyle = wm ? '#1F7A58' : '#fff'; if (wm) x.globalAlpha = x.globalAlpha * 2.2; x.font = F(700, Math.round(sz * .55)); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText((brand[0] || 'N').toUpperCase(), cx, cy + 2); x.textAlign = 'left'; }
        }
        return pages.map(function (items, pi) {
          var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
          var x = cv.getContext('2d');
          x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.textBaseline = 'alphabetic';
          // brand watermark: small "Nutryzo" pattern behind everything, then the brand logo faint in the middle
          x.save(); x.globalAlpha = .075; x.fillStyle = '#1F7A58'; x.font = F(700, 30); x.translate(W / 2, H / 2); x.rotate(-0.52);
          for (var gy = -1500, ri = 0; gy < 1500; gy += 118, ri++) for (var gx = -1500; gx < 1500; gx += 250) { x.fillText(brand, gx + (ri % 2 ? 125 : 0), gy); }
          x.restore();
          if (brandImg) { x.save(); x.globalCompositeOperation = 'multiply'; x.globalAlpha = .13; x.drawImage(brandImg, W / 2 - 340, H / 2 - 340, 680, 680); x.restore(); }
          var y;
          if (pi === 0) {
            mark(x, M + 36, 120, 72);
            x.fillStyle = '#10231B'; x.font = F(700, 40); x.fillText(brand, M + 90, 112);
            x.fillStyle = '#5B6B63'; x.font = F(400, 22); x.fillText([B.phone, B.addr].filter(Boolean).join('  ·  ') || 'Healthy breakfast delivery', M + 90, 146);
            x.textAlign = 'right'; x.fillStyle = '#10231B'; x.font = F(700, 30); x.fillText('Customer list', W - M, 108);
            x.fillStyle = '#5B6B63'; x.font = F(400, 21); x.fillText(isSel ? 'Selected customers' : 'Customers in current view', W - M, 138); x.fillStyle = '#10231B'; x.font = F(600, 22); x.fillText(when, W - M, 170); x.textAlign = 'left';
            x.fillStyle = '#D9E6DE'; x.fillRect(M, 196, W - 2 * M, 2);
            var nDel = rows.reduce(function (a, r) { return a + r.od; }, 0), nSk = rows.reduce(function (a, r) { return a + r.hol.length; }, 0);
            var bx = [['Customers', String(rows.length), '#EAF4EE', '#1F7A58'], ['Total due', '₹' + tot.toLocaleString('en-IN'), '#FBF1D2', '#8A5A06'], ['Orders delivered', String(nDel), '#E3EFFB', '#1F4F86'], ['Skip days', String(nSk), '#EEE6F5', '#5B3F8C']], bw = (W - 2 * M - 60) / 4;
            bx.forEach(function (b, k) { var bxx = M + k * (bw + 20); rr(x, 0, bxx, 224, bw, 96, 18, b[2]); x.fillStyle = b[3]; x.font = F(400, 21); x.fillText(b[0], bxx + 24, 258); x.font = F(700, 34); x.fillText(b[1], bxx + 24, 300); });
            y = 346;
          } else {
            mark(x, M + 22, 100, 44); x.fillStyle = '#10231B'; x.font = F(700, 28); x.fillText(brand, M + 60, 110);
            x.textAlign = 'right'; x.fillStyle = '#5B6B63'; x.font = F(400, 21); x.fillText('Customer list', W - M, 108); x.textAlign = 'left';
            x.fillStyle = '#D9E6DE'; x.fillRect(M, 134, W - 2 * M, 2);
            y = 170;
          }
          // table head
          rr(x, 0, M, y, W - 2 * M, 54, 12, '#EAF4EE');
          var cx = M + 16;
          x.fillStyle = '#2D4A3C'; x.font = F(600, 20);
          cols.forEach(function (c) { x.textAlign = c[2] === 'r' ? 'right' : 'left'; x.fillText(c[0], c[2] === 'r' ? cx + c[1] - 24 : cx, y + 35); cx += c[1]; });
          x.textAlign = 'left';
          var ry = y + 54;
          items.forEach(function (r) {
            var cy = ry + 48, cx2 = M + 16;
            x.fillStyle = '#7A8A82'; x.font = F(400, 20); x.fillText(String(r.n), cx2, cy);
            cx2 += cols[0][1];
            x.fillStyle = '#10231B'; x.font = F(600, 24); x.fillText(fit(x, r.name, cols[1][1] - 20), cx2, ry + 36);
            x.fillStyle = '#5B6B63'; x.font = F(400, 19); x.fillText(r.phone || 'No phone', cx2, ry + 62);
            cx2 += cols[1][1];
            x.fillStyle = '#10231B'; x.font = F(400, 22); x.fillText(fit(x, r.area || '—', cols[2][1] - 16), cx2, cy); cx2 += cols[2][1];
            var pdt = function (d) { return d ? new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''; };
            if (r.ps || r.pe) {
              x.fillText(fit(x, r.plan || '—', cols[3][1] - 16), cx2, ry + 36);
              x.fillStyle = '#5B6B63'; x.font = F(400, 18); x.fillText(fit(x, (r.ps ? pdt(r.ps) : '') + (r.ps && r.pe ? ' – ' : r.pe ? 'Ends ' : '') + pdt(r.pe), cols[3][1] - 10), cx2, ry + 62);
              x.fillStyle = '#10231B'; x.font = F(400, 22);
            } else x.fillText(fit(x, r.plan || '—', cols[3][1] - 16), cx2, cy);
            cx2 += cols[3][1];
            x.fillText(fit(x, r.pay || '—', cols[4][1] - 12), cx2, cy); cx2 += cols[4][1];
            x.textAlign = 'right'; x.font = F(700, 23); x.fillStyle = r.due > 0 ? '#C0392B' : '#10231B'; x.fillText('₹' + r.due.toLocaleString('en-IN'), cx2 + cols[5][1] - 24, cy); x.textAlign = 'left'; cx2 += cols[5][1];
            var sc = nzStC(r.st); x.fillStyle = sc; x.beginPath(); x.arc(cx2 + 8, cy - 7, 7, 0, 6.2832); x.fill();
            x.fillStyle = '#10231B'; x.font = F(400, 20); x.fillText(fit(x, r.st || '—', cols[6][1] - 30), cx2 + 24, cy);
            var sy = ry + RH + 14, sx = M + 16 + cols[0][1];
            x.fillStyle = '#5B6B63'; x.font = F(600, 18); x.fillText('Orders', sx, sy + 6);
            var px = sx + 74;
            function pill(t, bg, fg) { x.font = F(600, 18); var w = x.measureText(t).width + 26; rr(x, 0, px, sy - 16, w, 32, 16, bg); x.fillStyle = fg; x.fillText(t, px + 13, sy + 6); px += w + 10; }
            if (r.od + r.op + r.oc === 0) { x.fillStyle = '#7A8A82'; x.font = F(400, 18); x.fillText('No orders yet', px, sy + 6); }
            else { pill(r.od + ' delivered', '#D6EDE3', '#1F7A58'); pill(r.op + ' pending', r.op ? '#FBF1D2' : '#EEF1EF', r.op ? '#8A5A06' : '#6B7A72'); if (r.oc) pill(r.oc + ' cancelled', '#F9DEDC', '#B03A2E'); }
            var fd = function (d) { return d ? new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'None'; };
            var dx = 600;
            function lv(lab, val, on) { x.font = F(600, 18); x.fillStyle = '#5B6B63'; x.fillText(lab, dx, sy + 6); dx += x.measureText(lab).width + 10; x.font = F(400, 18); x.fillStyle = on ? '#10231B' : '#7A8A82'; x.fillText(val, dx, sy + 6); dx += x.measureText(val).width + 34; }
            lv('Last delivered', fd(r.last), r.last); lv('Next delivery', fd(r.next), r.next);
            sy += 40; var kx = sx; x.fillStyle = '#5B6B63'; x.font = F(600, 18); x.fillText('Skip days', kx, sy + 6);
            x.font = F(400, 18); x.fillStyle = r.hol.length ? '#10231B' : '#7A8A82';
            var fmt = function (d) { return new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
            var room = W - M - 16 - (kx + 100), txt, cnt = r.hol.length + (r.hol.length === 1 ? ' day' : ' days') + ' · ';
            if (!r.hol.length) txt = 'None';
            else { var k2 = r.hol.length; txt = cnt + r.hol.map(fmt).join(', '); while (k2 > 1 && x.measureText(txt).width > room) { k2--; txt = cnt + r.hol.slice(0, k2).map(fmt).join(', ') + ' +' + (r.hol.length - k2) + ' more'; } txt = fit(x, txt, room); }
            x.fillText(txt, kx + 100, sy + 6);
            ry += BH; x.fillStyle = '#E3ECE6'; x.fillRect(M, ry - 1, W - 2 * M, 1.5);
          });
          // footer
          x.fillStyle = '#D9E6DE'; x.fillRect(M, H - 96, W - 2 * M, 2);
          x.fillStyle = '#5B6B63'; x.font = F(400, 19); x.fillText(brand + '  ·  Customer list  ·  ' + rows.length + (rows.length === 1 ? ' customer' : ' customers') + '  ·  Generated ' + when, M, H - 58);
          x.textAlign = 'right'; x.fillText('Page ' + (pi + 1) + ' of ' + pages.length, W - M, H - 58); x.textAlign = 'left';
          return cv;
        });
      });
    }
    /* ---- One-customer statement: customer + business details, every meal with paid / outstanding, and a conclusion ---- */
    function nzYmd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    function nzRange(per, fr, to) {
      var T = today(), t = new Date(T + 'T00:00:00'), a = '', b = T, d;
      if (per === 'month') a = nzYmd(new Date(t.getFullYear(), t.getMonth(), 1));
      else if (per === 'last') { a = nzYmd(new Date(t.getFullYear(), t.getMonth() - 1, 1)); b = nzYmd(new Date(t.getFullYear(), t.getMonth(), 0)); }
      else if (per === '3m') { d = new Date(t); d.setMonth(d.getMonth() - 3); a = nzYmd(d); }
      else if (per === 'custom') { a = fr || T; b = to || T; }
      else { a = '0000-00-00'; b = '9999-12-31'; }
      return { a: a, b: b };
    }
    function nzFd(d) { return d ? new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; }
    function nzRs(n) { return '₹' + (Number(n) || 0).toLocaleString('en-IN'); }
    function nzSD(c, per, fr, to) {
      var R = nzRange(per, fr, to);
      var os = S.o.filter(function (o) { return o.cid === c.id && o.status !== 'Rejected'; }).sort(function (x, y) { return String(x.date).localeCompare(String(y.date)) || String(x.id).localeCompare(String(y.id)); });
      var pool = S.t.filter(function (t) { return t.cid === c.id && t.type === 'Income'; }).reduce(function (a, t) { return a + (Number(t.amt) || 0); }, 0), pa = {}, totOut = 0;
      os.forEach(function (o) { if (o.status === 'Delivered') { var a = Math.min(pool, Number(o.amt) || 0); pa[o.id] = a; pool -= a; totOut += (Number(o.amt) || 0) - a; } });
      var inR = function (d) { return d && d >= R.a && d <= R.b; }, rows = [], od = {};
      os.forEach(function (o) {
        od[o.date] = 1;
        if (!inR(o.date)) return;
        var del = o.status === 'Delivered', amt = Number(o.amt) || 0, p = del ? (pa[o.id] || 0) : 0;
        rows.push({ date: o.date, name: o.items || '—', st: del ? 'Delivered' : 'Pending', paid: p, out: del ? amt - p : 0, del: del, amt: del ? amt : 0 });
      });
      Array.from(new Set((c.hol || []).filter(Boolean))).forEach(function (d) { if (inR(d) && !od[d]) rows.push({ date: d, name: 'No meal', st: 'Skipped', paid: 0, out: 0, del: false, amt: 0, skip: true }); });
      rows.sort(function (x, y) { return String(x.date).localeCompare(String(y.date)); });
      rows.forEach(function (r, i) { r.n = i + 1; });
      var sum = function (k) { return rows.reduce(function (a, r) { return a + (r[k] || 0); }, 0); };
      var dl = rows.filter(function (r) { return r.del; }), a0 = per === 'all' ? (rows[0] && rows[0].date) : R.a, b0 = per === 'all' ? (rows.length && rows[rows.length - 1].date) : R.b;
      var outP = sum('out');
      return {
        rows: rows, nDel: dl.length, nSkip: rows.filter(function (r) { return r.skip; }).length, nPend: rows.filter(function (r) { return r.st === 'Pending'; }).length,
        amt: sum('amt'), paid: sum('paid'), out: outP, bal: totOut, other: Math.max(0, totOut - outP), adv: pool > 0 ? pool : 0,
        dFirst: dl.length ? dl[0].date : '', dLast: dl.length ? dl[dl.length - 1].date : '',
        label: a0 && b0 ? nzFd(a0) + ' to ' + nzFd(b0) : 'No meals yet'
      };
    }
    function nzDrawStmt(c, D) {
      var fam = (getComputedStyle(document.body).fontFamily || 'sans-serif');
      var W = 1240, H = 1754, M = 80, RH = 56, brand = (typeof bizN === 'function' ? bizN() : 'Nutryzo'), B = S.biz || {};
      var logo = null, brandImg = null;
      function ld(u) { return new Promise(function (res) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = function () { res(null); }; im.src = u; }); }
      var logoP = Promise.all([B.logo ? ld(B.logo) : null, ld(NZ_BRAND)]);
      var fl = document.fonts ? Promise.all([document.fonts.load('400 24px ' + fam), document.fonts.load('600 24px ' + fam), document.fonts.load('700 24px ' + fam)]).catch(function () {}) : Promise.resolve();
      return Promise.all([logoP, fl]).then(function (r) {
        brandImg = r[0][1]; logo = r[0][0] || brandImg;
        var rows = D.rows, cols = [['S.No', 70, 'l'], ['Name', 270, 'l'], ['Date', 170, 'l'], ['Meal', 130, 'l'], ['Delivered', 160, 'l'], ['Paid', 130, 'r'], ['Outstanding', 150, 'r']];
        var firstCap = Math.floor((1640 - 612) / RH), nextCap = Math.floor((1640 - 224) / RH);
        var pages = [rows.slice(0, firstCap)], i = firstCap;
        while (i < rows.length) { pages.push(rows.slice(i, i + nextCap)); i += nextCap; }
        var lp = pages[pages.length - 1], ls = pages.length === 1 ? 612 : 224;
        if (ls + lp.length * RH + 60 + 36 + 400 > 1640) pages.push([]);
        var when = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + ', ' + new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
        var addr = String(c.addr || '').trim(), pin = String(c.pin || '').trim() || ((addr.match(/\b\d{6}\b/) || [''])[0]);
        function F(w, px) { return w + ' ' + px + 'px ' + fam; }
        function rr(x, a, y, w, h, rad, fill, stroke, lw) { x.beginPath(); x.moveTo(a + rad, y); x.arcTo(a + w, y, a + w, y + h, rad); x.arcTo(a + w, y + h, a, y + h, rad); x.arcTo(a, y + h, a, y, rad); x.arcTo(a, y, a + w, y, rad); x.closePath(); if (fill) { x.fillStyle = fill; x.fill(); } if (stroke) { x.strokeStyle = stroke; x.lineWidth = lw || 2; x.stroke(); } }
        function fit(x, t, w) { t = String(t); if (x.measureText(t).width <= w) return t; while (t.length > 1 && x.measureText(t + '…').width > w) t = t.slice(0, -1); return t + '…'; }
        function wrap(x, t, w, maxL) {
          var words = String(t).split(/\s+/), lines = [], cur = '';
          words.forEach(function (wd) { var tt = cur ? cur + ' ' + wd : wd; if (x.measureText(tt).width > w && cur) { lines.push(cur); cur = wd; } else cur = tt; });
          if (cur) lines.push(cur);
          if (maxL && lines.length > maxL) { lines = lines.slice(0, maxL); lines[maxL - 1] = fit(x, lines[maxL - 1] + '…', w); }
          return lines;
        }
        function mark(x, cx, cy, sz) {
          if (logo) { x.save(); x.beginPath(); x.arc(cx, cy, sz / 2, 0, 6.2832); x.clip(); x.drawImage(logo, cx - sz / 2, cy - sz / 2, sz, sz); x.restore(); }
          else { rr(x, cx - sz / 2, cy - sz / 2, sz, sz, sz * .28, '#1F9D55'); x.fillStyle = '#fff'; x.font = F(700, Math.round(sz * .55)); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText((brand[0] || 'N').toUpperCase(), cx, cy + 2); x.textAlign = 'left'; x.textBaseline = 'alphabetic'; }
        }
        var first = String(c.name || '').trim().split(/\s+/)[0] || 'customer';
        var skp = D.nSkip + D.nPend, parts = [];
        if (D.nSkip) parts.push(D.nSkip + (D.nSkip === 1 ? ' skipped day' : ' skipped days'));
        if (D.nPend) parts.push(D.nPend + (D.nPend === 1 ? ' pending meal' : ' pending meals'));
        var para = 'Dear ' + first + ', thank you for being a valued part of ' + brand + '.' +
          (D.nDel ? ' You had ' + D.nDel + (D.nDel === 1 ? ' meal' : ' meals') + ' delivered between ' + nzFd(D.dFirst) + ' and ' + nzFd(D.dLast) + '.' : ' There are no delivered meals in this period.') +
          (skp ? ' The ' + parts.join(' and ') + (skp === 1 ? ' is' : ' are') + ' not charged.' : '') +
          (D.bal > 0 ? ' We would be grateful if you could settle the balance at your convenience.' : ' Your account is fully settled. Thank you!');
        return pages.map(function (items, pi) {
          var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
          var x = cv.getContext('2d'), isLast = pi === pages.length - 1;
          x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.textBaseline = 'alphabetic';
          x.save(); x.globalAlpha = .075; x.fillStyle = '#1F7A58'; x.font = F(700, 30); x.translate(W / 2, H / 2); x.rotate(-0.52);
          for (var gy = -1500, ri = 0; gy < 1500; gy += 118, ri++) for (var gx = -1500; gx < 1500; gx += 250) { x.fillText(brand, gx + (ri % 2 ? 125 : 0), gy); }
          x.restore();
          if (brandImg) { x.save(); x.globalCompositeOperation = 'multiply'; x.globalAlpha = .13; x.drawImage(brandImg, W / 2 - 340, H / 2 - 340, 680, 680); x.restore(); }
          var y;
          if (pi === 0) {
            var lx = M, lw = W / 2 - 30 - M, vx = lx + 130, ly = 96;
            x.fillStyle = '#1B6B45'; x.font = F(600, 21); x.fillText('Customer details', lx, ly);
            x.fillStyle = '#10231B'; x.font = F(700, 40); x.fillText(fit(x, c.name || '', lw), lx, ly + 52);
            var yy = 180;
            function line(x0, lab, val, vw, maxL) {
              x.font = F(400, 21); x.fillStyle = '#5B6B63'; x.fillText(lab, x0, yy);
              x.fillStyle = '#10231B'; var L = wrap(x, val || '—', vw, maxL || 1);
              L.forEach(function (t, k) { x.fillText(t, x0 + 130, yy + k * 28); });
              yy += 36 + (L.length - 1) * 28;
            }
            line(lx, 'Phone', c.phone || '—', lw - 130, 1); line(lx, 'Address', addr || '—', lw - 130, 2); line(lx, 'Pincode', pin || '—', lw - 130, 1);
            var rx = W / 2 + 40, rw = W - M - rx;
            x.fillStyle = '#D9E6DE'; x.fillRect(W / 2 + 10, 70, 2, 280);
            mark(x, rx + 32, 100, 64);
            x.fillStyle = '#10231B'; x.font = F(700, 40); x.fillText(fit(x, brand, rw - 84), rx + 84, 114);
            yy = 180;
            line(rx, 'Phone', B.phone || '—', rw - 130, 1);
            if (B.addr) line(rx, 'Address', B.addr, rw - 130, 2);
            if (B.email) line(rx, 'Email', B.email, rw - 130, 1);
            if (B.ig) line(rx, 'Instagram', B.ig, rw - 130, 1);
            x.fillStyle = '#D9E6DE'; x.fillRect(M, 372, W - 2 * M, 2);
            x.fillStyle = '#10231B'; x.font = F(600, 30); x.fillText('Meal statement', M, 418);
            x.textAlign = 'right'; x.fillStyle = '#5B6B63'; x.font = F(400, 21); x.fillText(D.label + '  ·  Generated ' + when, W - M, 416); x.textAlign = 'left';
            var bx = [['Delivered', String(D.nDel), '#E4F1E9', '#1B6B45'], ['Skipped days', String(D.nSkip), '#ECE5F5', '#5B3F86'], ['Paid', nzRs(D.paid), '#E1EDF9', '#25557F'], ['Outstanding', nzRs(D.out), '#FBE7E3', '#9A2A1E']], bw = (W - 2 * M - 60) / 4;
            bx.forEach(function (b, k) { var bxx = M + k * (bw + 20); rr(x, bxx, 440, bw, 96, 18, b[2]); x.fillStyle = b[3]; x.font = F(400, 21); x.fillText(b[0], bxx + 24, 474); x.font = F(700, 34); x.fillText(b[1], bxx + 24, 516); });
            y = 558;
          } else {
            mark(x, M + 22, 100, 44); x.fillStyle = '#10231B'; x.font = F(700, 28); x.fillText(brand, M + 60, 110);
            x.textAlign = 'right'; x.fillStyle = '#10231B'; x.font = F(600, 24); x.fillText(c.name || '', W - M, 98); x.fillStyle = '#5B6B63'; x.font = F(400, 20); x.fillText('Meal statement, continued', W - M, 126); x.textAlign = 'left';
            x.fillStyle = '#D9E6DE'; x.fillRect(M, 144, W - 2 * M, 2);
            y = 170;
          }
          var ry = y;
          if (items.length || pi === 0) {
            rr(x, M, y, W - 2 * M, 54, 12, '#E4F1E9');
            var cx = M + 16; x.fillStyle = '#1B4D38'; x.font = F(600, 20);
            cols.forEach(function (cc) { x.textAlign = cc[2] === 'r' ? 'right' : 'left'; x.fillText(cc[0], cc[2] === 'r' ? cx + cc[1] - 24 : cx, y + 35); cx += cc[1]; });
            x.textAlign = 'left'; ry = y + 54;
          }
          if (pi === 0 && !rows.length) { x.fillStyle = '#5B6B63'; x.font = F(400, 22); x.fillText('No meals in this period.', M + 16, ry + 40); ry += RH; }
          items.forEach(function (r) {
            var cy = ry + 36, c2 = M + 16;
            x.fillStyle = '#7A8A82'; x.font = F(400, 20); x.fillText(String(r.n), c2, cy); c2 += cols[0][1];
            x.fillStyle = r.skip ? '#7A8A82' : '#10231B'; x.font = F(400, 22); x.fillText(fit(x, r.name, cols[1][1] - 20), c2, cy); c2 += cols[1][1];
            x.fillStyle = '#10231B'; x.fillText(nzFd(r.date), c2, cy); c2 += cols[2][1];
            x.fillText('Breakfast', c2, cy); c2 += cols[3][1];
            var pc = r.skip ? ['#ECE5F5', '#5B3F86'] : r.del ? ['#E4F1E9', '#1B6B45'] : ['#FBEFCF', '#7A5000'];
            x.font = F(600, 19); var pw = x.measureText(r.st).width + 28; rr(x, c2, ry + 11, pw, 34, 17, pc[0]); x.fillStyle = pc[1]; x.fillText(r.st, c2 + 14, cy - 1); c2 += cols[4][1];
            x.textAlign = 'right'; x.font = F(600, 22);
            x.fillStyle = r.paid > 0 ? '#1B6B45' : '#7A8A82'; x.fillText(r.paid > 0 ? nzRs(r.paid) : '—', c2 + cols[5][1] - 24, cy); c2 += cols[5][1];
            x.fillStyle = r.out > 0 ? '#9A2A1E' : '#7A8A82'; x.fillText(r.out > 0 ? nzRs(r.out) : '—', c2 + cols[6][1] - 24, cy); x.textAlign = 'left';
            ry += RH; x.fillStyle = '#E6EDE8'; x.fillRect(M, ry - 1, W - 2 * M, 1.5);
          });
          if (isLast) {
            if (rows.length) {
              ry += 8; rr(x, M, ry, W - 2 * M, 60, 12, '#F1F6F3');
              var c3 = M + 16 + cols[0][1]; x.fillStyle = '#10231B'; x.font = F(700, 22); x.fillText('Total', c3, ry + 38);
              c3 += cols[1][1] + cols[2][1] + cols[3][1]; x.fillText(D.nDel + ' delivered', c3, ry + 38); c3 += cols[4][1];
              x.textAlign = 'right'; x.fillStyle = '#1B6B45'; x.fillText(nzRs(D.paid), c3 + cols[5][1] - 24, ry + 38); c3 += cols[5][1]; x.fillStyle = '#9A2A1E'; x.fillText(nzRs(D.out), c3 + cols[6][1] - 24, ry + 38); x.textAlign = 'left';
              ry += 60;
            }
            ry += 36;
            var rw2 = 360, lw2 = W - 2 * M - 40 - rw2 - 36;
            x.font = F(400, 22); var PL = wrap(x, para, lw2 - 8, 7);
            var lines = [['Meals delivered (' + D.nDel + ')', nzRs(D.amt), '#10231B'], ['Paid', nzRs(D.paid), '#1B6B45'], ['Outstanding', nzRs(D.out), '#9A2A1E']];
            if (D.other > 0) lines.push(['Unpaid on other dates', nzRs(D.other), '#9A2A1E']);
            if (D.adv > 0) lines.push(['Advance with us', nzRs(D.adv), '#1B6B45']);
            var hh = 28 + 36 + PL.length * 32 + 14 + lines.length * 34 + 24;
            if (hh < 270) hh = 270;
            rr(x, M, ry, W - 2 * M, hh, 22, 'rgba(255,255,255,.88)', '#1B6B45', 3);
            var ix = M + 28, iy = ry + 28 + 24;
            x.fillStyle = '#1B4D38'; x.font = F(700, 28); x.fillText('Conclusion', ix, iy);
            x.font = F(400, 22); x.fillStyle = '#10231B'; iy += 14;
            PL.forEach(function (t) { iy += 32; x.fillText(t, ix, iy); });
            iy += 14;
            lines.forEach(function (l) { iy += 34; x.font = F(400, 22); x.fillStyle = '#5B6B63'; x.fillText(l[0], ix, iy); x.textAlign = 'right'; x.font = F(600, 22); x.fillStyle = l[2]; x.fillText(l[1], ix + lw2 - 8, iy); x.textAlign = 'left'; });
            var bx2 = W - M - 20 - rw2; rr(x, bx2, ry + 20, rw2, hh - 40, 18, '#FBE7E3');
            x.fillStyle = '#9A2A1E'; x.font = F(400, 22); x.fillText('Balance due', bx2 + 28, ry + hh / 2 - 22);
            x.font = F(700, 56); x.fillText(nzRs(D.bal), bx2 + 28, ry + hh / 2 + 36);
            x.fillStyle = '#7A2A20'; x.font = F(400, 20); x.fillText('With thanks, Team ' + brand.replace(/^team\s+/i, ''), bx2 + 28, ry + hh / 2 + 76);
          }
          x.fillStyle = '#D9E6DE'; x.fillRect(M, H - 96, W - 2 * M, 2);
          x.fillStyle = '#5B6B63'; x.font = F(400, 19); x.fillText(brand + '  ·  Meal statement  ·  ' + (c.name || '') + '  ·  Generated ' + when, M, H - 58);
          x.textAlign = 'right'; x.fillText('Page ' + (pi + 1) + ' of ' + pages.length, W - M, H - 58); x.textAlign = 'left';
          return cv;
        });
      });
    }
    var NZS = null;
    function nzSafe(s) { return String(s || '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'customer'; }
    function nzStart(c) {
      NZS = { c: c, per: '3m', fr: '', to: '', pg: 0 };
      var m = $('#md');
      m.innerHTML = '<div class="mdc nzdq"><h2 id="mdt">Download statement</h2><div class="mu">Getting your statement ready…</div></div>';
      m.hidden = false; nzStBuild();
    }
    function nzStBuild() {
      var m = $('#md'), D = nzSD(NZS.c, NZS.per, NZS.fr, NZS.to);
      nzDrawStmt(NZS.c, D).then(function (cvs) {
        var urls = cvs.map(function (cv) { return cv.toDataURL('image/jpeg', .86); });
        NZP = { cvs: cvs, urls: urls, w: cvs[0].width, h: cvs[0].height, sel: true, base: 'Nutryzo-Statement-' + nzSafe(NZS.c.name) + '-' + new Date().toLocaleDateString('en-CA') };
        NZS.D = D; NZS.pg = 0; nzStRender();
      }).catch(function () { m.innerHTML = '<div class="mdc"><h2 id="mdt">Could not make the statement</h2><div class="mu">Please try again.</div><div class="row"><button class="s" onclick="closeMd()">Close</button></div></div>'; });
    }
    function nzStRender() {
      var m = $('#md'), D = NZS.D, u = NZP.urls, n = u.length, pg = NZS.pg;
      var chips = [['month', 'This month'], ['last', 'Last month'], ['3m', 'Last 3 months'], ['all', 'All time'], ['custom', 'Pick dates']].map(function (p) {
        return '<button class="nzchip' + (NZS.per === p[0] ? ' on' : '') + '" aria-pressed="' + (NZS.per === p[0]) + '" onclick="nzStPer(\'' + p[0] + '\')">' + p[1] + '</button>';
      }).join('');
      var dts = NZS.per === 'custom' ? '<div class="nzsdt"><div><label for="nzsf">From</label><input id="nzsf" type="date" value="' + esc(NZS.fr) + '" onchange="nzStDate()"></div><div><label for="nzst">To</label><input id="nzst" type="date" value="' + esc(NZS.to) + '" onchange="nzStDate()"></div></div>' : '';
      m.innerHTML = '<div class="mdc nzdq"><h2 id="mdt">Download statement</h2><div class="mu">' + esc(NZS.c.name || '') + ' · pick how far back to go</div>' +
        '<div class="nzsch" role="group" aria-label="Period">' + chips + '</div>' + dts +
        '<div class="nzdqi"><b>' + D.nDel + (D.nDel === 1 ? ' meal' : ' meals') + ' delivered</b><span>Outstanding ' + inr(D.out) + '</span><span>' + n + (n === 1 ? ' page' : ' pages') + '</span></div>' +
        '<div class="nzdqv"><img src="' + u[pg] + '" alt="Statement page ' + (pg + 1) + ' of ' + n + '"></div>' +
        '<div class="nzspn"><button class="s" aria-label="Previous page" onclick="nzStPg(-1)"' + (pg === 0 ? ' disabled' : '') + '>‹</button><span>Page ' + (pg + 1) + ' of ' + n + '</span><button class="s" aria-label="Next page" onclick="nzStPg(1)"' + (pg >= n - 1 ? ' disabled' : '') + '>›</button></div>' +
        '<div class="row"><button onclick="nzPdfSave()"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg> Download PDF</button>' +
        '<button class="s" onclick="nzImgSave()"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/></svg> Image</button>' +
        '<button class="s" onclick="closeMd()">Close</button></div></div>';
    }
    window.nzStPer = function (p) {
      if (!NZS) return;
      NZS.per = p;
      if (p === 'custom' && !NZS.fr) { var R = nzRange('3m'); NZS.fr = R.a; NZS.to = R.b; }
      nzStBuild();
    };
    window.nzStDate = function () {
      var a = $('#nzsf'), b = $('#nzst'); if (!NZS || !a || !b) return;
      if (!a.value || !b.value) return;
      if (a.value > b.value) { toast('The start date must come before the end date.'); return; }
      NZS.fr = a.value; NZS.to = b.value; nzStBuild();
    };
    window.nzStPg = function (d) { if (!NZS || !NZP) return; NZS.pg = Math.max(0, Math.min(NZP.urls.length - 1, NZS.pg + d)); nzStRender(); };
    function nzPdfBlob(urls, W, H) {
      var enc = new TextEncoder(), parts = [], off = 0, xr = [], n = urls.length;
      function add(v) { var b = typeof v === 'string' ? enc.encode(v) : v; parts.push(b); off += b.length; }
      function obj(i, body) { xr[i] = off; add(i + ' 0 obj\n' + body + '\nendobj\n'); }
      add('%PDF-1.4\n');
      var kids = []; for (var i = 0; i < n; i++) kids.push((3 + i * 3) + ' 0 R');
      obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
      obj(2, '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>');
      urls.forEach(function (u, k) {
        var bin = atob(u.split(',')[1]), by = new Uint8Array(bin.length);
        for (var j = 0; j < bin.length; j++) by[j] = bin.charCodeAt(j);
        var pg = 3 + k * 3, ct = pg + 1, im = pg + 2, cs = 'q 595.28 0 0 841.89 0 0 cm /Im0 Do Q';
        obj(pg, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ' + im + ' 0 R >> >> /Contents ' + ct + ' 0 R >>');
        obj(ct, '<< /Length ' + cs.length + ' >>\nstream\n' + cs + '\nendstream');
        xr[im] = off; add(im + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + W + ' /Height ' + H + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + by.length + ' >>\nstream\n'); add(by); add('\nendstream\nendobj\n');
      });
      var total = 3 + n * 3, xs = off;
      var x = 'xref\n0 ' + total + '\n0000000000 65535 f \n';
      for (var q = 1; q < total; q++) x += ('0000000000' + xr[q]).slice(-10) + ' 00000 n \n';
      add(x + 'trailer\n<< /Size ' + total + ' /Root 1 0 R >>\nstartxref\n' + xs + '\n%%EOF');
      return new Blob(parts, { type: 'application/pdf' });
    }
    var NZP = null;
    window.nzPdf = function () {
      var P = nzPick();
      if (!P.list.length) { toast('There are no customers to download.'); return; }
      if (P.sel && P.list.length === 1) { nzStart(P.list[0]); return; }
      var m = $('#md');
      m.innerHTML = '<div class="mdc nzdq"><h2 id="mdt">Download customers</h2><div class="mu">Getting your PDF ready…</div></div>';
      m.hidden = false;
      nzDraw(P.list, P.sel).then(function (cvs) {
        var urls = cvs.map(function (c) { return c.toDataURL('image/jpeg', .86); });
        var rows = nzRows(P.list), tot = rows.reduce(function (a, r) { return a + r.due; }, 0);
        NZP = { cvs: cvs, urls: urls, w: cvs[0].width, h: cvs[0].height, sel: P.sel };
        m.innerHTML = '<div class="mdc nzdq"><h2 id="mdt">Download customers</h2><div class="mu">Check the details below. The PDF and image will look exactly like this.</div>' +
          '<div class="nzdqi"><b>' + P.list.length + (P.sel ? ' selected ' : ' ') + (P.list.length === 1 ? 'customer' : 'customers') + '</b><span>Total due ' + inr(tot) + '</span><span>' + urls.length + (urls.length === 1 ? ' page' : ' pages') + '</span></div>' +
          '<div class="nzdqv">' + urls.map(function (u, i) { return '<img src="' + u + '" alt="PDF page ' + (i + 1) + ' of ' + urls.length + '">'; }).join('') + '</div>' +
          '<div class="row"><button onclick="nzPdfSave()">' + '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg> Download PDF</button>' +
          '<button class="s" onclick="nzImgSave()"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/></svg> Image</button>' +
          '<button class="s" onclick="nzCsv()">Excel file</button><button class="s" onclick="closeMd()">Close</button></div></div>';
      }).catch(function () { m.innerHTML = '<div class="mdc"><h2 id="mdt">Could not make the PDF</h2><div class="mu">Please try again.</div><div class="row"><button class="s" onclick="closeMd()">Close</button></div></div>'; });
    };
    function nzGet(blob, name) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    }
    // Image: one picture when it is up to 6 pages (easy to send on WhatsApp), otherwise one picture per page
    window.nzImgSave = function () {
      if (!NZP || !NZP.cvs) return;
      var cv = NZP.cvs, d = new Date().toLocaleDateString('en-CA'), base = NZP.base || ('Nutryzo-' + (NZP.sel ? 'Selected-Customers-' : 'Customers-') + d);
      if (cv.length <= 6) {
        var big = document.createElement('canvas'); big.width = cv[0].width; big.height = cv[0].height * cv.length;
        var g = big.getContext('2d'); cv.forEach(function (c, i) { g.drawImage(c, 0, i * c.height); });
        big.toBlob(function (b) { nzGet(b, base + '.png'); closeMd(); toast('Saved ' + base + '.png'); }, 'image/png');
      } else {
        cv.forEach(function (c, i) { setTimeout(function () { c.toBlob(function (b) { nzGet(b, base + '-page-' + (i + 1) + '.png'); }, 'image/png'); }, i * 500); });
        closeMd(); toast('Saved ' + cv.length + ' images, one for each page.');
      }
    };
    window.nzPdfSave = function () {
      if (!NZP) return;
      var blob = nzPdfBlob(NZP.urls, NZP.w, NZP.h), d = new Date().toLocaleDateString('en-CA');
      var name = (NZP.base || ('Nutryzo-' + (NZP.sel ? 'Selected-Customers-' : 'Customers-') + d)) + '.pdf';
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800);
      closeMd();
      toast('Saved ' + name);
    };
    (function () {
      var st = document.createElement('style');
      st.textContent = '.mdc.nzdq{max-width:min(760px,calc(100vw - 24px))!important;width:100%}' +
        '.nzdqi{display:flex;flex-wrap:wrap;gap:6px 16px;align-items:center;margin:12px 0 10px;font-size:14px;color:var(--mu)}.nzdqi b{color:var(--tx);font-size:15px}' +
        '.nzdqv{max-height:min(54vh,560px);overflow:auto;background:var(--bg);border:1px solid var(--bd);border-radius:14px;padding:12px;margin-bottom:14px}' +
        '.nzsch{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.nzchip{background:var(--cd);color:var(--tx);border:1.5px solid var(--bd);border-radius:999px;min-height:44px;padding:8px 14px;font-weight:500}.nzchip.on{background:var(--pr);color:var(--pt);border-color:var(--pr)}' +
        '.nzsdt{display:flex;gap:10px;margin:0 0 10px}.nzsdt>div{flex:1}.nzspn{display:flex;align-items:center;justify-content:center;gap:12px;margin:0 0 14px;font-size:14px;color:var(--mu)}.nzspn button{width:44px;min-height:44px;padding:0;border-radius:50%}.nzspn button:disabled{opacity:.4}' +
        '.nzdqv img{display:block;width:100%;height:auto;background:#fff;border-radius:6px;box-shadow:0 1px 6px rgba(0,0,0,.14)}.nzdqv img+img{margin-top:12px}';
      document.head.appendChild(st);
    })();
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
        var top = '';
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
        if (rtab === 'ord') {
          var OO = S.o.filter(function (o) { return inR('rep', o.date); });
          var nP = OO.filter(open).length, nD = OO.filter(function (o) { return o.status === 'Delivered'; }).length, nC = OO.filter(function (o) { return o.status === 'Rejected'; }).length, nT = OO.length;
          var pc = function (n) { return nT ? Math.round(n / nT * 100) + '%' : '0%'; };
          var tile = function (cls, lb, n) { return '<div class="nzot2 ' + cls + '"><span>' + lb + '</span><b>' + n + '</b><small>' + (n ? pc(n) + ' of orders' : 'None') + '</small></div>'; };
          var days = [];
          OO.forEach(function (o) { if (days.indexOf(o.date) < 0) days.push(o.date); });
          days.sort().reverse();
          var rows = days.slice(0, 31).map(function (d) { var o = OO.filter(function (x) { return x.date === d; }); return '<tr><td>' + fd(d) + '</td><td>' + o.length + '</td><td>' + o.filter(function (x) { return x.status === 'Delivered'; }).length + '</td><td>' + o.filter(open).length + '</td><td>' + o.filter(function (x) { return x.status === 'Rejected'; }).length + '</td></tr>'; }).join('');
          body = '<div class="nzosh"><h2>Order status</h2><span class="nzot3">' + nT + (nT === 1 ? ' order' : ' orders') + ' in this period</span></div>' +
            '<div class="nzo3">' + tile('p', 'Pending', nP) + tile('d', 'Delivered', nD) + tile('c', 'Cancelled', nC) + '</div>' +
            (nT ? '<div class="nzosw"><div class="nzosb" aria-hidden="true">' + [['p', nP], ['d', nD], ['c', nC]].filter(function (x) { return x[1] > 0; }).map(function (x) { return '<i class="' + x[0] + '" style="flex:' + x[1] + '"></i>'; }).join('') + '</div></div>' : '') +
            '<h2>Day by day</h2><div class="card" style="padding:0"><div class="tw"><table style="min-width:480px"><thead><tr><th>Date</th><th>Orders</th><th>Delivered</th><th>Pending</th><th>Cancelled</th></tr></thead><tbody>' + (rows || '<tr><td colspan="5" class="empty">No orders in this period.</td></tr>') + '</tbody></table></div></div>';
        }
        top = '<div class="ph nzrh">' + title + '<div class="nzrr">' + rg + filt + '</div></div>';
        var odc = S.c.filter(function (c) { return cst(c).due > 0; }), odt = odc.reduce(function (n, c) { return n + cst(c).due; }, 0);
        if (odc.length) body = body.replace('<h2>Outstanding payments</h2>', '<h2>Outstanding payments<span class="nzot">' + inr(odt) + ' from ' + odc.length + (odc.length === 1 ? ' customer' : ' customers') + '</span></h2>');
        return top + '<div class="nzrb nzrb-' + rtab + '">' + body + '</div>';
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
  // ---------- Delivery page: tidy header, "Needs a rider", rider cards and popups ----------
  (function () {
    var st = document.createElement('style');
    st.textContent =
      /* header: title, then the date picker, then two equal pills */
      '.dvw .dvh{display:block;margin:2px 0 14px}.dvw .dvh>div:first-child{margin-bottom:12px}' +
      '.dvw .dvhr{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.dvw .dvhr .rgb{flex:1 1 100%;margin:0}' +
      '.dvw .dvhr>.ib{display:inline-flex;flex-direction:row;align-items:center;justify-content:center;gap:8px;flex:1 1 0;height:auto;width:auto;min-height:48px;padding:0 16px;border:1.5px solid var(--bd);border-radius:999px;background:var(--cd);color:var(--tx);font-size:15px;font-weight:600;line-height:1}' +
      '.dvw .dvhr .ib[title="Message riders"]::after{content:"Message riders"}.dvw .dvhr .ib[title="Delivery team"]::after{content:"Riders"}' +
      '@media (min-width:640px){.dvw .dvhr .rgb{flex:0 0 400px}.dvw .dvhr .ib[title="Message riders"]{margin-left:auto;flex:0 0 170px}.dvw .dvhr .ib[title="Delivery team"]{flex:0 0 130px}}' +
      '.dvw .dvhr .rgb,.dvw .dvhr .rgb .pw,.dvw .dvhr .rgb .dn{display:flex;width:100%;align-items:center;gap:10px;margin:0}' +
      '.dvw .dvhr .rgb .dn{border:0;background:none;box-shadow:none;padding:0}' +
      '.dvw .dvhr .rgb .dnb{width:48px;height:48px;min-height:0;padding:0;border-radius:50%;border:1.5px solid var(--bd);background:var(--cd);display:inline-flex;align-items:center;justify-content:center;flex:none}' +
      '.dvw .dvhr .rgb .dpb{flex:1;min-height:48px;padding:0 16px;border-radius:999px;border:1.5px solid var(--bd);background:var(--cd);justify-content:flex-start;gap:10px;font-weight:700;font-size:15px;box-shadow:0 6px 18px rgba(29,42,34,.06)}' +
      '.dvw .dvhr .rgb .dpb span{flex:1;text-align:left}' +
      '.nzdu .dvs1 b{color:var(--tx);font-weight:700}.nzdu .dvs2{font-weight:400}.nzdu .nzdm{font-weight:400}.dvsl>.nzdu{align-self:stretch}.nzdu .nzdm{color:var(--tx);font-weight:400}.nzdu .dvs2{color:var(--mu)}' +
      /* earlier days warning */
      '.dvw .nzla{display:flex;flex-direction:column;align-items:stretch;gap:12px;padding:16px 18px;border-radius:22px;background:rgba(214,160,40,.14);border:1px solid rgba(214,160,40,.34);margin:0 0 14px}' +
      '.nzla .nzlt{display:flex;gap:12px;align-items:flex-start}.nzla b{font-size:16px}.nzla .mu{margin-top:2px;font-size:14px}' +
      '.nzla .nzli{width:38px;height:38px;border-radius:50%;background:var(--cd);display:flex;align-items:center;justify-content:center;color:var(--wn);flex:none}' +
      '.nzla>button{min-height:48px;width:100%;border-radius:999px}' +
      /* progress card */
      '.dvw .dvn b{font-size:34px}.dvw .dvbar{height:12px}' +
      /* section titles in plain words */
      '.dvw .dvt{text-transform:none;letter-spacing:0;font-size:17px;font-weight:800;color:var(--tx)}.dvw .dvcount{display:none}' +
      /* stops without a rider */
      '.dvw .dvun{margin-top:0}.dvw .dvun .dvuh{flex-direction:column;align-items:stretch;gap:12px}.dvw .dvun .dvuh>div:first-child b{font-size:17px}' +
      '.dvw .dvun .dvuh .pw button{width:100%;min-height:48px;border-radius:999px}' +
      '@media (min-width:640px){.dvw .dvun .dvuh .pw button{width:auto}}' +
      '.nzav{width:40px;height:40px;border-radius:50%;background:var(--ac);color:var(--gt,var(--pr));display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;flex:none}.nzav.s{width:30px;height:30px;font-size:13px;color:#fff}' +
      '.nzdu .dvs1{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.nzdu .dvs1 b{font-size:16px}.nzdu .dvs2{margin-top:2px}.nzdu .nzdm{font-size:14px;margin-top:2px}' +
      '.nzdt{font-size:12px;font-weight:700;padding:2px 10px;border-radius:999px;background:var(--ac);color:var(--mu);white-space:nowrap}' +
      '.nzdu .nzdr{display:flex;align-items:center;gap:2px;flex:none}' +
      '.nzdu .dvb.pri{background:var(--cd);color:var(--tx);border:1.5px solid var(--bd);border-radius:999px;min-height:40px;padding:0 12px 0 14px}' +
      '.dvw .pop button.pi,.dvw .pop a.pi{justify-content:flex-start;gap:10px;min-height:46px;font-weight:600}.dvw .pop .pi .nzfl{flex:1;text-align:left}.dvw .pop{min-width:270px}.dvw .pop .pd{text-transform:none;letter-spacing:0;font-size:12px;font-weight:700}' +
      /* empty state and rider list */
      '.nzde{display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;padding:26px 20px;background:var(--cd);border:1px solid var(--bd);border-radius:22px}' +
      '.nzde .nzdi{width:56px;height:56px;border-radius:50%;background:var(--ac);color:var(--gt,var(--pr));display:flex;align-items:center;justify-content:center}.nzde b{font-size:18px}.nzde .mu{max-width:280px;line-height:1.45}.nzde button{min-height:48px;border-radius:999px;padding:0 22px}' +
      '.nzdrl{padding:16px 18px 6px}.nzdrl .dvt{margin:0 0 6px}.nzdr1{display:flex;align-items:center;gap:12px;padding:12px 0;border-top:1px solid var(--bd)}.nzdr1>div:nth-child(2){flex:1;min-width:0}.nzdr1 b{font-size:16px}' +
      /* two columns on wide screens */
      '.nzdg{display:block}.nzdc{display:flex;flex-direction:column;gap:14px;min-width:0}.nzdg>.nzdc+.nzdc{margin-top:14px}' +
      '@media (min-width:640px){.nzdg{display:grid;grid-template-columns:300px minmax(0,1fr);gap:16px;align-items:start}.nzdg>.nzdc+.nzdc{margin-top:0}.nzdg.e{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}' +
      '@media (min-width:1100px){.nzdg{grid-template-columns:340px minmax(0,1fr)}.nzdg.e{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}' +
      '.nzdc .dvun,.nzdc .dva,.nzdc .dvrd{margin:0}.nzdc .dvrc{margin-bottom:12px}.nzdc .dvrd .dvt{margin:0 4px 10px}' +
      /* Delivery team popup */
      '.nzch{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:0 14px;border:1.5px solid var(--bd);border-radius:999px;background:var(--cd);color:var(--tx);font:inherit;font-size:14px;font-weight:600;text-decoration:none;cursor:pointer;white-space:nowrap}' +
      '.nzch[disabled]{opacity:.45;cursor:not-allowed}.nzch.dg{color:var(--wn)}.nzch.pr{background:var(--pr);color:var(--pt);border-color:transparent}' +
      '.nztr{padding:14px 0;border-top:1px solid var(--bd)}.nztr .nzth{display:flex;align-items:center;gap:12px}.nztr .nzth b{font-size:16px}.nztr .nzth .mu{font-size:14px}.nztr .nzch-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.nztr .nzno{font-size:12px;color:var(--mu);margin-top:8px}' +
      '.nztr .nzed{display:flex;flex-direction:column;gap:10px}.nztr .nzed input{margin:0}' +
      '#md .nzsv{width:100%;min-height:56px;font-size:16px;font-weight:800;border-radius:999px;justify-content:center}' +
      '#md .nzad{border-top:1px solid var(--bd);padding-top:14px;margin-top:4px;display:flex;flex-direction:column;gap:10px}#md .nzad .nzar{display:flex;gap:10px}#md .nzad .nzar input{flex:1;min-width:0;margin:0}';
    document.head.appendChild(st);
    var SENDI = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 3L3 11l7 3 3 7z"/><path d="M10 14l11-11"/></svg>';
    var ini = function (n) { return esc(String(n || 'R').trim().charAt(0).toUpperCase()); };
    var isTodayDv = function () { try { return inR('del', today()) && R('del').m === 'day'; } catch (e) { return false; } };

    // one stop that has no rider: avatar, name + day, area, meal, Assign menu
    var ods = dvStop;
    dvStop = function (o) {
      var h = ods.apply(this, arguments);
      try {
        if (o.sid || !open(o)) return h;
        var c = cust(o.cid), where = [c.area, c.addr].filter(Boolean)[0] || 'No address';
        var am = h.match(/<div class="pw"><button class="dvb pri"[\s\S]*?<\/div><\/div>/);
        var asg = am ? am[0] : '';
        asg = asg.replace('>Assign</button>', '>Assign' + ic('chd', 15) + '</button>')
          .replace(/(<div class="pop pr" id="ra-[^"]*" hidden>)/, '$1<div class="pd" style="border-top:0;margin-top:0">Give this stop to</div>')
          .replace(/(<button class="pi" onclick="assignTo\('[^']*','([^']*)'\)">)([^<]*)<\/button>/g, function (m0, a, id, nm) {
            var col = ''; try { col = rCol(id); } catch (e) {}
            return a + '<span class="nzav s" style="background:' + col + '">' + ini(nm) + '</span><span class="nzfl">' + nm + '</span></button>';
          });
        var day = '';
        try { if (R('del').m !== 'day') day = '<span class="nzdt">' + esc(new Date(o.date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })) + '</span>'; } catch (e) {}
        var notes = h.match(/<div class="dvsn[\s\S]*?<\/div>/g);
        return '<div class="dvs nzdu"><span class="nzav">' + ini(c.name) + '</span><div class="dvsb"><div class="dvs1"><b>' + esc(c.name) + '</b>' + day + '</div><div class="mu dvs2">' + esc(where) + '</div><div class="nzdm">' + esc(o.items) + '</div>' + (notes ? notes.join('') : '') + '</div><div class="nzdr">' + asg + dvMenu(o) + '</div></div>';
      } catch (e) { return h; }
    };

    // stop menu: icons and short WhatsApp names
    var odm = dvMenu;
    dvMenu = function (o) {
      var h = odm.apply(this, arguments);
      try {
        h = h.replace('>Mark out for delivery</button>', '>' + ic('truck', 16) + 'Mark out for delivery</button>')
          .replace('>Mark delivered</button>', '>' + ic('check', 16) + 'Mark delivered</button>')
          .replace('>Mark as delayed…</button>', '>' + ic('clock', 16) + 'Mark as delayed…</button>')
          .replace('>WhatsApp: getting ready</a>', '>' + ic('chat', 16) + 'Getting ready</a>')
          .replace('>WhatsApp: out for delivery</a>', '>' + ic('chat', 16) + 'Out for delivery</a>')
          .replace(/(<button class="pi[^"]*" onclick="assignTo\([^)]*\)">)([^<]*)(<svg[\s\S]*?<\/svg>)?<\/button>/g, function (m0, a, nm, chk) { return a + ic('users', 16) + '<span class="nzfl">' + nm + '</span>' + (chk || '') + '</button>'; });
      } catch (e) {}
      return h;
    };

    // rider card: shorter WhatsApp item
    var odr = dvRider;
    dvRider = function () {
      var h = odr.apply(this, arguments);
      try { h = h.replace(/(<button class="pi ii"[^>]*>)<svg[\s\S]*?<\/svg>Send rider link on WhatsApp/, '$1' + SENDI + 'Send on WhatsApp'); } catch (e) {}
      return h;
    };

    // the page
    var odv = delivery;
    delivery = function () {
      var h = odv.apply(this, arguments);
      try {
        var t = document.createElement('template'); t.innerHTML = h;
        var w = t.content.querySelector('.dvw'); if (!w) return h;
        var kids = function () { return Array.prototype.slice.call(w.children); };
        var find = function (sel) { return kids().filter(function (k) { return k.matches(sel); })[0] || null; };
        var today1 = isTodayDv();
        var sub = w.querySelector('.dvh .mu');
        if (sub && /^No stops/.test(sub.textContent) && today1) sub.textContent = sub.textContent.replace('No stops', 'No stops today');
        // earlier-days warning
        var bn = find('.bnr');
        if (bn) {
          var nb = bn.querySelector('b'), n = nb ? Number(nb.textContent) || 0 : 0;
          var nw = document.createElement('div'); nw.className = 'bnr nzla';
          nw.innerHTML = '<div class="nzlt"><span class="nzli">' + ic('alert', 19) + '</span><div><b>' + n + (n === 1 ? ' order' : ' orders') + ' not delivered earlier</b><div class="mu">' + (n === 1 ? 'It is' : 'They are') + ' still open from earlier days.</div></div></div><button onclick="showLate()">Review orders</button>';
          bn.replaceWith(nw); bn = nw;
        }
        // "Needs a rider"
        var uh = w.querySelector('.dvun .dvuh > div');
        if (uh) { var cnt = (w.querySelectorAll('.dvun .nzdu').length) || 0; uh.innerHTML = '<b>Needs a rider</b><div class="mu">' + (cnt === 1 ? '1 stop is' : cnt + ' stops are') + ' not given to anyone yet.</div>'; }
        // the plain "Needs your attention" title only when there are alerts
        var dvaS = find('section.dva');
        if (dvaS && !dvaS.querySelector('.lbas')) { var ht = dvaS.querySelector('.dvt'); if (ht) ht.remove(); }
        else if (dvaS) { var ht2 = dvaS.querySelector('.dvt'); if (ht2) ht2.firstChild.textContent = 'Needs your attention'; }
        // empty state
        var emp = find('.empty'), tot = w.querySelector('.dvp') ? 1 : 0;
        if (emp) {
          var e2 = document.createElement('div'); e2.className = 'nzde';
          e2.innerHTML = '<span class="nzdi">' + ic('truck', 26) + '</span><b>' + (today1 ? 'No deliveries today' : 'No deliveries in this period') + '</b><div class="mu">' + (!S.d.length ? 'Add a rider first, then plan today’s meal.' : today1 ? 'Plan today’s meal to create stops for your riders.' : 'Nothing is planned in these days.') + '</div>' + (!S.d.length ? '<button onclick="openTeam()">Add a rider</button>' : '') + '<button' + (!S.d.length ? ' class="s"' : '') + ' onclick="openPlan(today())">Plan today’s meal</button>';
          emp.replaceWith(e2); emp = e2;
          [].slice.call(w.querySelectorAll('.empty')).forEach(function (x) { if (x !== e2) x.remove(); });
        }
        var rd = find('section.dvrd');
        if (!rd && !tot && S.d.length) {
          rd = document.createElement('section'); rd.className = 'dvrd'; rd.setAttribute('aria-label', 'Riders');
          rd.innerHTML = '<div class="card nzdrl"><h2 class="dvt">Riders</h2>' + S.d.map(function (d) {
            var col = ''; try { col = rCol(d.id); } catch (e) {}
            return '<div class="nzdr1"><span class="nzav" style="background:' + col + ';color:#fff">' + ini(d.name) + '</span><div><b>' + esc(d.name) + '</b><div class="mu">No stops today</div></div><div class="pw"><button class="ib" aria-label="More for ' + esc(d.name) + '" onclick="tgp(\'rm-' + d.id + '\')">' + ic('more', 18) + '</button><div class="pop pr" id="rm-' + d.id + '" hidden>' +
              (d.phone ? '<button class="pi ii" onclick="sendRoute(\'' + d.id + '\')">' + SENDI + 'Send on WhatsApp</button>' : '') +
              '<button class="pi ii" onclick="openTeam(\'' + d.id + '\')">' + ic('edit', 16) + 'Edit rider</button><button class="pi ii" onclick="openMsg(\'' + d.id + '\')">' + ic('chat', 16) + 'Send a message</button></div></div></div>';
          }).join('') + '</div>';
          if (emp) emp.before(rd); else w.appendChild(rd);
        }
        // two columns (not on the live-map layout)
        if (!w.classList.contains('has-map')) {
          var hd = find('.dvh'), pg = find('.dvp'), at = find('section.dva'), bn2 = find('.bnr'), rd2 = find('section.dvrd'), em2 = find('.nzde');
          var used = [hd, pg, at, bn2, rd2, em2], rest = kids().filter(function (k) { return used.indexOf(k) < 0; });
          var g = document.createElement('div'), c1 = document.createElement('div'), c2 = document.createElement('div');
          c1.className = 'nzdc'; c2.className = 'nzdc';
          if (pg) { g.className = 'nzdg'; c1.appendChild(pg); [at, rd2].forEach(function (x) { if (x) c2.appendChild(x); }); }
          else { g.className = 'nzdg e'; [bn2, rd2].forEach(function (x) { if (x) c1.appendChild(x); }); if (em2) c2.appendChild(em2); }
          rest.forEach(function (x) { c2.appendChild(x); });
          if (pg && bn2) w.insertBefore(bn2, hd.nextSibling);
          g.appendChild(c1); if (c2.children.length) g.appendChild(c2);
          w.appendChild(g);
        }
        return t.innerHTML;
      } catch (e) { return h; }
    };

    // breadcrumb says "Delivery" like the page title
    var orr = render;
    render = function () {
      var r = orr.apply(this, arguments);
      try { if (tab === 'delivery') { var cb = document.querySelector('.crumbs b[aria-current]'); if (cb && cb.textContent === 'Delivery Management') cb.textContent = 'Delivery'; } } catch (e) {}
      try {
        var dv = document.querySelector('.dvw'); if (dv) dv.classList.toggle('nznor', !S.d.length);
        var ox = document.querySelector('.ordx'); if (ox) ox.classList.toggle('nzoe', !S.o.length);
        if (!S.d.length) [].slice.call(document.querySelectorAll('.nzd-qa')).forEach(function (q) { if (/Message riders/.test(q.textContent)) { q.setAttribute('onclick', 'openTeam()'); var tn = q.lastChild; if (tn && tn.nodeType === 3) tn.textContent = 'Add a rider'; } });
      } catch (e) {}
      return r;
    };

    // Delivery team popup
    openTeam = function (eid) {
      tEi = eid || '';
      var m = $('#md'), used = function (id) { return S.o.some(function (o) { return o.sid === id; }); };
      var row = function (d) {
        var col = ''; try { col = rCol(d.id); } catch (e) {}
        var av = '<span class="nzav" style="background:' + col + ';color:#fff;width:44px;height:44px;font-size:17px">' + ini(d.name) + '</span>';
        if (d.id === tEi) {
          return '<div class="nztr"><div class="nzth">' + av + '<b>Edit ' + esc(d.name) + '</b></div><div class="nzed" style="margin-top:10px"><input class="mn" id="tnn" value="' + esc(d.name) + '" aria-label="Name"><input class="mn" id="tpp" type="tel" value="' + esc(d.phone || '') + '" placeholder="Phone" aria-label="Phone">' +
            '<div style="display:flex;gap:8px"><button class="nzch pr" onclick="tSave(\'' + d.id + '\')">Save</button><button class="nzch" onclick="openTeam()">Cancel</button></div>' + rstL(d) + '</div></div>';
        }
        var op = S.o.filter(function (o) { return o.sid === d.id && open(o); }).length, dt = '';
        try { dt = dutyTxt(d).replace(/^ · /, ''); } catch (e) {}
        var u = used(d.id), tel = String(d.phone || '').replace(/[^\d+]/g, '');
        return '<div class="nztr"><div class="nzth">' + av + '<div style="flex:1;min-width:0"><b>' + esc(d.name) + '</b><div class="mu">' + esc(d.phone || 'No phone') + ' · ' + op + ' open ' + (op === 1 ? 'stop' : 'stops') + '</div>' + (dt ? '<div class="mu" style="font-size:13px">' + dt + '</div>' : '') + '</div></div>' +
          '<div class="nzch-row">' + (d.phone ? '<a class="nzch" href="tel:' + tel + '">' + ic('phone', 16) + 'Call</a>' : '') +
          '<button class="nzch" onclick="sendRoute(\'' + d.id + '\')">' + SENDI + 'Send link</button>' +
          '<button class="nzch" onclick="openTeam(\'' + d.id + '\')">' + ic('edit', 16) + 'Edit</button>' +
          '<button class="nzch dg" ' + (u ? 'disabled' : '') + ' onclick="tDel(\'' + d.id + '\')">' + ic('trash', 16) + 'Remove</button></div>' +
          (u ? '<div class="nzno">Has orders, so it cannot be removed.</div>' : '') + '</div>';
      };
      m.innerHTML = '<div class="mdc" style="max-width:540px"><h2 id="mdt">Delivery team</h2><div class="mu">The people you can assign orders to.</div><div style="margin-top:10px">' + (S.d.map(row).join('') || '<div class="mu" style="padding:10px 0">No delivery people yet.</div>') + '</div>' +
        '<div class="nzad"><b style="font-size:15px">Add a rider</b><div class="nzar"><input class="mn" id="tan" placeholder="Name" aria-label="New name"><input class="mn" id="tap" type="tel" placeholder="Phone" aria-label="New phone"></div><div><button class="nzch pr" onclick="tAdd()">' + ic('plus', 16) + 'Add rider</button></div></div>' +
        '<p class="err" id="merr"></p><div class="row" style="justify-content:stretch"><button class="nzsv" onclick="closeMd()">Save</button></div></div>';
      m.hidden = false; if (tEi) { var f = $('#tnn'); if (f) { f.focus(); f.select(); } }
    };

    // Message riders popup
    var oms = openMsg;
    openMsg = function (id) {
      oms.apply(this, arguments);
      try {
        var m = $('#md'), h = m.innerHTML;
        h = h.replace('Goes to every rider who is on duty or has stops today.', 'Goes to every rider who is on duty or has stops today. They get it as a phone alert.')
          .replace('<div class="chs"', '<div class="mu" style="margin-top:10px">Quick messages</div><div class="chs"')
          .replace(/(<button id="nzmg" onclick="sendMsg\('([^']*)'\)">)[\s\S]*?Send<\/button>/, function (a, b, i) { return b + SENDI + (i ? 'Send' : 'Send to riders') + '</button>'; });
        m.innerHTML = h;
      } catch (e) {}
    };

    // Mark as delayed popup: shows where the stop is
    var odl = openDelay;
    openDelay = function (id) {
      odl.apply(this, arguments);
      try {
        var o = S.o.find(function (x) { return x.id === id; }), c = o && cust(o.cid), m = $('#md');
        var where = c && ([c.area, c.addr].filter(Boolean)[0]);
        if (where) m.innerHTML = m.innerHTML.replace('<div class="mu">' + esc(c.name) + '</div>', '<div class="mu">' + esc(c.name) + ' · ' + esc(where) + '</div>');
      } catch (e) {}
    };
  })();
  // ---------- Orders page: tidy controls, order cards, Show list on wide screens ----------
  (function () {
    if (typeof orders !== 'function' || typeof ordBody !== 'function' || typeof drawO !== 'function') return;
    var st = document.createElement('style');
    st.textContent =
      '.ordx .ordxh{margin:0 0 14px}.ordx .ordxh h1{margin:0 0 4px}' +
      '.ordxc{display:flex;flex-direction:column;gap:10px;margin:0 0 14px}' +
      '.ordxc .rgb,.ordxc .rgb .pw,.ordxc .rgb .dn{display:flex;width:100%;align-items:center;gap:10px;margin:0}' +
      '.ordxc .rgb .dn{border:0;background:none;box-shadow:none;padding:0}' +
      '.ordxc .rgb .dnb{width:48px;height:48px;min-height:0;padding:0;border-radius:50%;border:1.5px solid var(--bd);background:var(--cd);display:inline-flex;align-items:center;justify-content:center;flex:none}' +
      '.ordxc .rgb .dpb{flex:1;min-height:48px;padding:0 16px;border-radius:999px;border:1.5px solid var(--bd);background:var(--cd);justify-content:flex-start;gap:10px;font-weight:700;font-size:15px;box-shadow:0 6px 18px rgba(29,42,34,.06)}' +
      '.ordxc .rgb .dpb span{flex:1;text-align:left}' +
      '.ordxc .sw{width:100%;min-width:0;margin:0;flex:none;height:48px;min-height:48px;border-radius:999px;box-sizing:border-box}' +
      '.ordxr{display:flex;gap:10px;position:relative}.ordxr>.pw{flex:1.35;min-width:0}' +
      '.ordxr>.pw>.pt{width:100%;min-height:48px;box-sizing:border-box;padding:0 16px;border-radius:999px;border:1.5px solid var(--bd);background:var(--cd);box-shadow:none;font-weight:700;justify-content:flex-start;gap:8px;color:var(--tx);white-space:nowrap;text-align:left;font-size:14px}.ordxr>.pw>.pt svg:last-child{margin-left:auto}' +
      '.ordxr>button{flex:0 0 auto;min-height:48px;border-radius:999px;white-space:nowrap;padding:0 16px}#pp-of .pi{justify-content:space-between!important}' +
      '#pp-of{left:0;right:auto}' +
      '.ordx .pop{min-width:270px}.ordx .pop button.pi,.ordx .pop a.pi{justify-content:flex-start;gap:10px;min-height:46px;font-weight:600}.ordx .pop .pi .nzfl{flex:1;text-align:left}.ordx .pop .pd{text-transform:none;letter-spacing:0;font-size:12px;font-weight:700}' +
      '.ordxs{display:none}' +
      '.ordxb{display:flex;flex-direction:column;gap:12px;padding:16px 18px;border-radius:22px;background:rgba(214,160,40,.14);border:1px solid rgba(214,160,40,.34);margin:0 0 12px}' +
      '.ordxb .ordxt{display:flex;gap:12px;align-items:center}.ordxb b{font-size:16px}.ordxb .mu{font-size:14px;margin-top:2px}' +
      '.ordxb .ordxi{width:38px;height:38px;border-radius:50%;background:var(--cd);display:flex;align-items:center;justify-content:center;color:var(--wn);flex:none}' +
      '.ordxb .pw,.ordxb .pw>button{width:100%}.ordxb .pw>button{min-height:48px;border-radius:999px}' +
      '.ordxrows{display:flex;flex-direction:column;gap:12px}' +
      '.ordxrows .orow{display:grid;grid-template-columns:44px minmax(0,1fr) auto;gap:10px 12px;align-items:start;padding:16px 16px 12px;margin:0;border-radius:22px}' +
      '.ordxrows .orow .av{width:44px;height:44px;grid-row:1;grid-column:1}.ordxrows .orow .ob{grid-column:2;min-width:0}.ordxrows .orow .ob b{font-size:16px}.ordxrows .orow .op{grid-column:3;font-size:16px;font-weight:800}' +
      '.ordxm{grid-column:1/4;display:flex;align-items:center;gap:8px;flex-wrap:wrap}.ordxm .od{display:inline!important;font-size:13px}.ordxm .od.warn{font-weight:700;color:var(--wn)}' +
      '.ordxa{grid-column:1/3;display:flex;align-items:center;gap:8px;flex-wrap:wrap}.ordxe{grid-column:3;justify-self:end;align-self:center}' +
      '.ordx .orow .b2{min-height:40px;border-radius:999px;padding:0 14px;font-weight:600;border:1.5px solid var(--bd);background:var(--cd);color:var(--tx);display:inline-flex;align-items:center;gap:6px}' +
      '.ordx .orow .b2.ok{background:var(--pr);color:var(--pt);border-color:transparent;font-weight:800}' +
      '@media (min-width:640px){' +
      '.ordxc{flex-direction:row;flex-wrap:wrap;align-items:center}.ordxc .rgb{flex:0 0 380px;width:380px}.ordxc .sw{flex:1 1 240px;width:auto}' +
      '.ordxr{flex:1 1 100%;justify-content:space-between}.ordxr>.pw{flex:0 0 280px}.ordxr>button{flex:0 0 auto;padding:0 22px}' +
      '.ordxb{flex-direction:row;align-items:center;justify-content:space-between;padding:14px 18px}.ordxb .pw,.ordxb .pw>button{width:auto}.ordxb .pw>button{padding:0 20px}' +
      '.ordxrows{gap:0;background:var(--cd);border:1px solid var(--bd);border-radius:22px;padding:4px 20px;box-shadow:var(--shc,0 6px 18px rgba(29,42,34,.05))}' +
      'html.crm .ordxrows .orow{border:0;border-top:1px solid var(--bd);border-radius:0;box-shadow:none;background:none;padding:16px 0 12px}html.crm .ordxrows .orow:first-child{border-top:0}}' +
      '@media (min-width:1100px){' +
      'html.crm .ordxrows .orow{display:flex;align-items:center;gap:14px;padding:14px 0}' +
      '.ordxrows .orow .ob{flex:1}.ordxrows .orow .op{width:64px;text-align:right}.ordxm{width:122px;flex:none;flex-direction:column;align-items:flex-start;gap:4px}.ordxa{width:auto;min-width:168px;flex:none;flex-wrap:nowrap;justify-content:flex-end}.ordxe{flex:none}' +
      '.ordxc{flex-wrap:nowrap}.ordxr{display:contents}.ordxr>.pw{display:none}.ordxr>button{order:3;flex:0 0 auto}' +
      '.ordxg{display:grid;grid-template-columns:260px minmax(0,1fr);gap:16px;align-items:start}.ordxs{display:block}}' +
      '.ordxs .ordxsc{padding:12px;display:flex;flex-direction:column;gap:2px}.ordxs .ordxsh{font-size:13px;font-weight:700;color:var(--mu);padding:6px 14px}' +
      '.ordxs button{display:flex;align-items:center;gap:10px;min-height:46px;padding:0 14px;border-radius:14px;border:0;background:none;color:var(--tx);font:inherit;font-size:15px;font-weight:600;width:100%;text-align:left;cursor:pointer}' +
      '.ordxs button span{flex:1}.ordxs button b{color:var(--mu)}.ordxs button.on{background:var(--ac);color:var(--pr);font-weight:800}.ordxs button.on b{color:var(--pr)}' +
      '.ordx .empty{background:var(--cd);border:1px solid var(--bd);border-radius:22px;padding:26px 20px;text-align:center}';
    document.head.appendChild(st);
    var isT = function () { try { return R('ord').m === 'day' && inR('ord', today()); } catch (e) { return false; } };
    var ini = function (n) { return esc(String(n || 'R').trim().charAt(0).toUpperCase()); };
    var col = function (id) { try { return rCol(id); } catch (e) { return ''; } };
    function side() {
      var sc = ovScope();
      return '<div class="card ordxsc"><div class="ordxsh">Show</div>' + OV.map(function (v) {
        return '<button class="' + (ov === v[0] ? 'on' : '') + '" onclick="ov=\'' + v[0] + '\';drawO()"><span>' + v[1] + '</span><b>' + sc.filter(ovF[v[0]]).length + '</b></button>';
      }).join('') + '</div>';
    }
    var ob0 = ordBody;
    ordBody = function () {
      var h = ob0.apply(this, arguments);
      try {
        var t = document.createElement('template'); t.innerHTML = h;
        var f = t.content;
        // banner: orders without a rider
        var bn = f.querySelector('.bnr');
        if (bn) {
          var nb = bn.querySelector('b'), n = nb ? Number(nb.textContent) || 0 : 0, pw = bn.querySelector('.pw');
          var nw = document.createElement('div'); nw.className = 'ordxb';
          nw.innerHTML = '<div class="ordxt"><span class="ordxi">' + ic('truck', 19) + '</span><div><b>' + n + (n === 1 ? ' order needs' : ' orders need') + ' a rider</b><div class="mu">Give ' + (n === 1 ? 'it to someone so it can' : 'them to someone so they can') + ' go out.</div></div></div>' + (pw ? pw.outerHTML : '');
          bn.replaceWith(nw);
        }
        // order cards
        var rows = [].slice.call(f.querySelectorAll('.orow'));
        if (rows.length) {
          var box = document.createElement('div'); box.className = 'ordxrows';
          rows[0].before(box);
          rows.forEach(function (r) {
            var kids = [].slice.call(r.children), by = function (c) { return kids.filter(function (k) { return k.classList.contains(c); })[0]; };
            var av = by('av'), ob = by('ob'), op = by('op'), sp = by('sp'), od = by('od');
            var rest = kids.filter(function (k) { return [av, ob, op, sp, od].indexOf(k) < 0; });
            var mv = rest.length ? rest[rest.length - 1] : null, acts = rest.slice(0, -1);
            var m = document.createElement('div'); m.className = 'ordxm';
            if (sp) m.appendChild(sp); if (od) m.appendChild(od);
            var a = document.createElement('div'); a.className = 'ordxa'; acts.forEach(function (x) { a.appendChild(x); });
            var e = document.createElement('div'); e.className = 'ordxe'; if (mv) e.appendChild(mv);
            r.textContent = '';
            [av, ob, op, m, a, e].forEach(function (x) { if (x) r.appendChild(x); });
            box.appendChild(r);
          });
          // assign menu: avatars
          [].slice.call(box.querySelectorAll('.pop[id^="ra-"]')).forEach(function (p) {
            [].slice.call(p.querySelectorAll('button.pi')).forEach(function (b) {
              var mm = /assignTo\('[^']*','([^']*)'\)/.exec(b.getAttribute('onclick') || ''), nm = b.textContent;
              if (mm) b.innerHTML = '<span class="nzav s" style="background:' + col(mm[1]) + '">' + ini(nm) + '</span><span class="nzfl">' + esc(nm) + '</span>';
            });
            p.insertAdjacentHTML('afterbegin', '<div class="pd" style="border-top:0;margin-top:0">Give this order to</div>');
          });
          // row menu: icons and short names
          [].slice.call(box.querySelectorAll('.pop[id^="rm-"]')).forEach(function (p) {
            var x = p.innerHTML;
            x = x.replace('>WhatsApp: getting ready</a>', '>' + ic('chat', 16) + 'Getting ready</a>')
              .replace('>WhatsApp: out for delivery</a>', '>' + ic('chat', 16) + 'Out for delivery</a>')
              .replace('>Mark as delayed</button>', '>' + ic('clock', 16) + 'Mark as delayed…</button>')
              .replace('>Cancel order</button>', '>' + ic('x', 16) + 'Cancel order</button>')
              .replace('>Delete order</button>', '>' + ic('trash', 16) + 'Delete order</button>')
              .replace(/(<button class="pi (?:on)?" onclick="assignTo\([^)]*\)">)([^<]*)(<svg[\s\S]*?<\/svg>)?<\/button>/g, function (m0, a0, nm, chk) { return a0 + ic('users', 16) + '<span class="nzfl">' + nm + '</span>' + (chk || '') + '</button>'; });
            p.innerHTML = x;
          });
        }
        // nothing today
        var em = f.querySelector('.empty');
        if (em && em.querySelector('button[onclick^="openPlan"]')) {
          var today1 = isT();
          em.className = 'nzde'; em.removeAttribute('style');
          em.innerHTML = '<span class="nzdi">' + ic('receipt', 26) + '</span><b>' + (today1 ? 'No orders today' : 'No orders in this period') + '</b><div class="mu">' + (!S.c.length ? 'Add a customer first, then plan today’s meal.' : 'Orders appear here when you apply a daily meal plan.') + '</div>' + (!S.c.length ? '<button onclick="nzd.add()">Add a customer</button><button class="s" onclick="openPlan(today())">Plan today’s meal</button>' : '<button onclick="openPlan(today())">Plan today’s meal</button>');
        }
        return t.innerHTML;
      } catch (e) { return h; }
    };
    var oo = orders;
    orders = function () {
      var h = oo.apply(this, arguments);
      try {
        var t = document.createElement('template'); t.innerHTML = h;
        var f = t.content, top = f.querySelector('.top'), otb = f.querySelector('.otb'), ol = f.querySelector('#ol');
        if (!top || !otb || !ol) return h;
        var plan = top.querySelector('button'), sw = otb.querySelector('.sw'), fl = otb.querySelector('#nzof'), rg = otb.querySelector('.rgb');
        if (!plan || !sw || !rg) return h;
        var n = ovScope().length, sub = (n ? n + (n === 1 ? ' order' : ' orders') : 'No orders') + (isT() ? ' today' : '');
        var w = document.createElement('div'); w.className = 'ordx';
        w.innerHTML = '<div class="ordxh"><h1>Orders</h1><div class="mu">' + sub + '</div></div><div class="ordxc"><div class="ordxr"></div></div><div class="ordxg"><div class="ordxs" id="ordxs">' + side() + '</div></div>';
        var c = w.querySelector('.ordxc'), r = w.querySelector('.ordxr');
        c.insertBefore(rg, r); c.insertBefore(sw, r);
        if (fl) r.appendChild(fl); r.appendChild(plan);
        w.querySelector('.ordxg').appendChild(ol);
        var out = document.createElement('div'); out.appendChild(w);
        top.remove(); otb.remove();
        f.appendChild(w);
        return t.innerHTML;
      } catch (e) { return h; }
    };
    var od0 = drawO;
    drawO = function () {
      od0.apply(this, arguments);
      try { var s = document.getElementById('ordxs'); if (s) s.innerHTML = side(); } catch (e) {}
    };
    // the "receipt" and "x" icons, if the app does not have them yet
    try { if (typeof P === 'object') { if (!P.receipt) P.receipt = '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'; if (!P.x) P.x = '<path d="M6 6l12 12M18 6L6 18"/>'; } } catch (e) {}
  })();
  // ---------- Settings: Import from Excel (old orders of one customer) ----------
  (function () {
    if (typeof settingsV !== 'function') return;
    var st = document.createElement('style');
    st.textContent =
      '.nzim{max-width:720px;margin:0 auto}.nzim .nzimb{display:inline-flex;align-items:center;gap:6px;background:none;border:0;color:var(--pr);font:inherit;font-weight:700;min-height:40px;padding:0;cursor:pointer}' +
      '.nzim h1{margin:4px 0 4px}.nzim .card{margin:0 0 14px;padding:16px 18px}' +
      '.nzim .nzimh{display:flex;align-items:center;gap:12px;margin-bottom:10px}.nzim .nzimh b{font-size:17px}' +
      '.nzim .nzimi{width:40px;height:40px;border-radius:50%;background:var(--ac);color:var(--pr);display:flex;align-items:center;justify-content:center;flex:none}' +
      '.nzim .nzimc{margin-left:auto;font-size:13px;font-weight:700;padding:4px 12px;border-radius:999px;background:var(--ac);color:var(--pr);white-space:nowrap}.nzim .nzimc.w{background:rgba(214,160,40,.18);color:var(--wn)}' +
      '.nzim .nzimr{display:flex;gap:10px;margin-top:12px}.nzim .nzimr button{flex:1;min-height:48px;border-radius:999px;font-weight:700}' +
      '.nzim .nzimr button.off{background:var(--cd);color:var(--tx);border:1.5px solid var(--bd)}' +
      '.nzim .nzimw{margin-top:12px;padding:14px;border-radius:16px;background:rgba(214,160,40,.14);border:1px solid rgba(214,160,40,.34)}.nzim .nzimw .nzimr{margin-top:10px}' +
      '.nzim select,.nzim input[type=date]{width:100%;min-height:48px;border-radius:999px;margin-top:10px;padding:0 16px}' +
      'html.crm .nzim table{width:100%;min-width:0;border-collapse:collapse;font-size:14px;margin-top:6px}html.crm .nzim th{background:none;text-align:left;font-size:12px;text-transform:none;letter-spacing:0;color:var(--mu);font-weight:700;padding:6px 0;border-top:0;border-bottom:1px solid var(--bd)}' +
      'html.crm .nzim tbody tr:hover{background:none}html.crm .nzim td{padding:12px 0;border-bottom:1px solid var(--bd);vertical-align:top;white-space:normal}.nzim th:nth-child(n+2),.nzim td:nth-child(n+2){text-align:right}.nzim td:last-child{font-weight:800}' +
      '.nzim .nzimt{display:inline-block;margin-top:4px;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;background:rgba(214,160,40,.18);color:var(--wn)}.nzim .nzimt.s{background:var(--ac);color:var(--mu)}' +
      '.nzim .nzimtot{display:flex;justify-content:space-between;margin-top:12px;font-weight:800;font-size:16px}' +
      '.nzim .nzimgo{width:100%;min-height:56px;border-radius:999px;font-size:16px;font-weight:800;justify-content:center}' +
      '.nzim .nzimn{text-align:center;color:var(--mu);font-size:14px;margin:10px 0 24px}' +
      '.nzim .nzime{color:var(--wn);font-weight:600;margin:8px 0 0}';
    document.head.appendChild(st);
    var MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    function pDate(v) {
      v = String(v == null ? '' : v).trim(); if (!v) return '';
      var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v); if (m) return m[1] + '-' + m[2] + '-' + m[3];
      m = /^(\d{1,2})[-\/. ]([A-Za-z]{3})[A-Za-z]*[-\/. ,]*(\d{2,4})$/.exec(v);
      if (m && MON[m[2].toLowerCase()]) { var y = +m[3]; if (y < 100) y += 2000; return y + '-' + p2(MON[m[2].toLowerCase()]) + '-' + p2(+m[1]); }
      m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})$/.exec(v);
      if (m) { var y2 = +m[3]; if (y2 < 100) y2 += 2000; return y2 + '-' + p2(+m[2]) + '-' + p2(+m[1]); }
      return '';
    }
    var num = function (v) { var n = Number(String(v == null ? '' : v).replace(/[₹,\s]/g, '')); return isFinite(n) ? n : 0; };
    var fdt = function (d) { try { return new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); } catch (e) { return d; } };
    var fsh = function (d) { try { return new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); } catch (e) { return d; } };
    var norm = function (n) { return String(n || '').toLowerCase().replace(/\s+(sir|madam|mam|anna|akka)$/i, '').replace(/[^a-z0-9]/g, ''); };
    var XL = null;
    function loadX() {
      if (window.XLSX) return Promise.resolve(window.XLSX);
      if (XL) return XL;
      XL = new Promise(function (res, rej) {
        var s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
        s.onload = function () { window.XLSX ? res(window.XLSX) : rej(new Error('x')); };
        s.onerror = function () { XL = null; rej(new Error('net')); };
        document.head.appendChild(s);
      });
      return XL;
    }
    function parse(rows) {
      var hi = -1, i, j;
      for (i = 0; i < Math.min(rows.length, 15); i++) {
        var cells = (rows[i] || []).map(function (c) { return String(c == null ? '' : c).trim().toLowerCase(); });
        if (cells.some(function (c) { return /^date/.test(c); }) && cells.some(function (c) { return /meal/.test(c); })) { hi = i; break; }
      }
      if (hi < 0) return { err: 'I could not find the "Date" and "Meal Price" columns in this file.' };
      var H = rows[hi].map(function (c) { return String(c == null ? '' : c).trim().toLowerCase(); });
      var col = function (re) { for (var k = 0; k < H.length; k++) if (re.test(H[k])) return k; return -1; };
      var cD = col(/^date/), cN = col(/customer|^name/), cM = col(/meal/), cK = col(/drink/), cT = col(/total/);
      var out = [], fileTotal = null;
      for (i = hi + 1; i < rows.length; i++) {
        var r = rows[i] || [], d = pDate(r[cD]);
        if (!d) {
          var txt = r.map(function (c) { return String(c == null ? '' : c); }).join(' ');
          if (/total/i.test(txt)) { for (j = r.length - 1; j >= 0; j--) { var t = num(r[j]); if (t) { fileTotal = t; break; } } }
          continue;
        }
        var meal = cM >= 0 ? num(r[cM]) : 0, drink = cK >= 0 ? num(r[cK]) : 0, tot = cT >= 0 && String(r[cT] || '').trim() !== '' ? num(r[cT]) : meal + drink;
        if (!meal && !drink && !tot) continue;
        out.push({ date: d, meal: meal, drink: drink, tot: tot, name: cN >= 0 ? String(r[cN] || '').trim() : '' });
      }
      if (!out.length) return { err: 'I found the columns but no orders with a date.' };
      var title = ''; for (i = 0; i < hi; i++) { var tt = (rows[i] || []).filter(function (c) { return String(c || '').trim(); })[0]; if (tt) { title = String(tt).trim(); break; } }
      return { rows: out, fileTotal: fileTotal, title: title };
    }
    function mainName(rows, title) {
      var cnt = {}, best = '', bn = 0;
      rows.forEach(function (r) { if (r.name) { cnt[r.name] = (cnt[r.name] || 0) + 1; if (cnt[r.name] > bn) { bn = cnt[r.name]; best = r.name; } } });
      return best || String(title || '').replace(/\s+(sir|madam)$/i, '').replace(/\w\S*/g, function (w) { return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(); });
    }
    function findMatch(name) {
      var k = norm(name); if (!k) return '';
      var c = S.c.filter(function (x) { return norm(x.name) === k; })[0] || S.c.filter(function (x) { var y = norm(x.name); return y && (y.indexOf(k) === 0 || k.indexOf(y) === 0); })[0];
      return c ? c.id : '';
    }
    window.nzImp = null;
    function usable() {
      var I = window.nzImp, cid = I.cmode === 'match' ? I.cmatch : '';
      var own = {}; if (cid) S.o.forEach(function (o) { if (o.cid === cid) own[o.date] = 1; });
      return I.rows.map(function (r) {
        var diff = !!r.name && norm(r.name) !== norm(I.main), st = 'ok';
        if (diff && !I.same) st = 'skip'; else if (own[r.date]) st = 'dup';
        return { r: r, diff: diff, st: st };
      });
    }
    window.nzImpPick = function (inp, from) {
      var f = inp.files && inp.files[0], e = document.getElementById('nzime'); if (!f) return;
      if (e) e.textContent = 'Reading the file…';
      loadX().then(function (X) {
        return new Promise(function (res, rej) {
          var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.onerror = function () { rej(new Error('read')); }; fr.readAsArrayBuffer(f);
        }).then(function (buf) {
          var wb = X.read(buf, { type: 'array', cellDates: true, dateNF: 'yyyy-mm-dd' });
          var ws = wb.Sheets[wb.SheetNames[0]];
          var rows = X.utils.sheet_to_json(ws, { header: 1, raw: false, dateNF: 'yyyy-mm-dd', defval: '' });
          var P = parse(rows);
          if (P.err) { if (e) e.textContent = P.err; inp.value = ''; return; }
          var main = mainName(P.rows, P.title), mid = findMatch(main);
          window.nzImp = { from: from || '', file: f.name, rows: P.rows, fileTotal: P.fileTotal, main: main, cmode: mid ? 'match' : 'new', cmatch: mid, same: true, paid: true, pdate: P.rows.map(function (r) { return r.date; }).sort().pop() };
          tab = 'settings'; render(); window.scrollTo(0, 0);
        });
      }).catch(function (er) {
        if (e) e.textContent = er && er.message === 'net' ? 'Could not load the Excel reader. Check your internet and try again.' : 'I could not read this file. Please save it as .xlsx and try again.';
        inp.value = '';
      });
    };
    window.nzImpSet = function (k, v) { var I = window.nzImp; if (!I) return; I[k] = v; if (k === 'cmode' && v === 'match' && !I.cmatch && S.c.length) I.cmatch = (S.c[0] || {}).id || ''; render(); };
    window.nzImpBack = function () { var fr = window.nzImp && window.nzImp.from; window.nzImp = null; if (fr === 'add') { tab = 'customers'; cv.v = 'add'; } render(); window.scrollTo(0, 0); };
    window.nzImpGo = function () {
      var I = window.nzImp; if (!I) return;
      var U = usable().filter(function (u) { return u.st === 'ok'; });
      if (!U.length) return;
      var cid = I.cmode === 'match' ? I.cmatch : '';
      if (I.cmode === 'match' && !cid) return;
      var total = U.reduce(function (a, u) { return a + u.r.tot; }, 0), pd = I.paid ? (document.getElementById('nzimd') ? document.getElementById('nzimd').value : '') || I.pdate : '';
      var name = I.main, lastId = '';
      window.nzImp = null;
      act(U.length + (U.length === 1 ? ' order' : ' orders') + ' imported', function () {
        var c = cid ? cby(cid) : null;
        if (!c) {
          c = { id: uid(), num: 'C' + String(++S.seq).padStart(3, '0'), name: name, phone: '', email: '', addr: '', addrs: [], kind: 'Customer', pay: 'Postpaid', note: 'Added from an Excel import', st: 'Active', log: [], hol: [], hist: [] };
          lg(c, 'Customer added from Excel'); S.c.unshift(c);
        }
        lastId = c.id;
        U.slice().sort(function (a, b) { return String(b.r.date).localeCompare(String(a.r.date)); }).forEach(function (u) {
          var items = [u.r.meal ? 'Salad: Meal' : '', u.r.drink ? 'Drink: Drink' : ''].filter(Boolean).join(' + ') || 'Order';
          var o = { id: uid(), cid: c.id, items: items, date: u.r.date, amt: u.r.tot, status: 'Delivered', sid: '', pl: '' };
          if (u.r.meal) o.mpr = u.r.meal; if (u.r.drink) o.dpr = u.r.drink;
          S.o.unshift(o);
        });
        lg(c, U.length + (U.length === 1 ? ' old order' : ' old orders') + ' imported from Excel (' + inr(total) + ')');
        if (pd) S.t.unshift({ id: uid(), type: 'Income', k: 'Customer payment', meth: 'Cash', n: 'Imported from Excel', amt: total, date: pd, cid: c.id, cat: 'Payment from ' + c.name + ' (Cash, imported from Excel)' });
      });
      try { if (lastId) { tab = 'customers'; openP(lastId); } } catch (e) {}
    };
    function page() {
      var I = window.nzImp, U = usable(), ok = U.filter(function (u) { return u.st === 'ok'; });
      var dts = I.rows.map(function (r) { return r.date; }).sort(), tot = ok.reduce(function (a, u) { return a + u.r.tot; }, 0);
      var sum = I.rows.reduce(function (a, r) { return a + r.tot; }, 0), match = I.fileTotal == null ? null : Math.abs(I.fileTotal - sum) < 0.5;
      var rng = dts.length ? (dts[0] === dts[dts.length - 1] ? fsh(dts[0]) : fsh(dts[0]) + ' – ' + fsh(dts[dts.length - 1]) + ' ' + dts[dts.length - 1].slice(0, 4)) : '';
      var chip = '<span class="nzimc' + (match === false ? ' w' : '') + '">' + (match === false ? 'File total ' + inr(I.fileTotal) + ' · rows ' + inr(sum) : '✓ ' + inr(sum)) + '</span>';
      var found = I.cmode === 'match' && I.cmatch ? cby(I.cmatch) : null, ex = findMatch(I.main), exc = ex ? cby(ex) : null;
      var cust = '<div class="card"><div class="nzimh"><span class="nzimi">' + ic('users', 20) + '</span><b>Customer</b></div>' +
        '<div>' + (exc ? 'We found <b>' + esc(exc.name) + '</b> in your customers.' : '“' + esc(I.main) + '” isn’t in your customers yet.') + '</div>' +
        '<div class="nzimr"><button class="' + (I.cmode === 'new' ? '' : 'off') + '" onclick="nzImpSet(\'cmode\',\'new\')">' + (I.cmode === 'new' ? ic('check', 16) + ' ' : '') + 'Add as new</button><button class="' + (I.cmode === 'match' ? '' : 'off') + '" onclick="nzImpSet(\'cmode\',\'match\')">' + (I.cmode === 'match' ? ic('check', 16) + ' ' : '') + (exc ? 'Use existing' : 'Match to existing') + '</button></div>' +
        (I.cmode === 'match' ? '<select aria-label="Choose customer" onchange="nzImpSet(\'cmatch\',this.value)"><option value="">Choose a customer…</option>' + S.c.slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); }).map(function (c) { return '<option value="' + c.id + '"' + (c.id === I.cmatch ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select>' : '');
      var diffs = U.filter(function (u) { return u.diff; });
      if (diffs.length) {
        var names = {}; diffs.forEach(function (u) { names[u.r.name] = 1; });
        cust += '<div class="nzimw">' + (diffs.length === 1 ? 'The row on ' + fdt(diffs[0].r.date) : diffs.length + ' rows') + ' says <b>“' + Object.keys(names).map(esc).join('”, “') + '”</b>. Is that the same person?' +
          '<div class="nzimr"><button class="' + (I.same ? '' : 'off') + '" onclick="nzImpSet(\'same\',true)">' + (I.same ? ic('check', 16) + ' ' : '') + 'Yes, same</button><button class="' + (I.same ? 'off' : '') + '" onclick="nzImpSet(\'same\',false)">' + (I.same ? '' : ic('check', 16) + ' ') + 'No</button></div></div>';
      }
      cust += '</div>';
      var anyDrink = I.rows.some(function (r) { return r.drink; });
      var mm = I.rows.filter(function (r) { return r.meal; })[0], dd = I.rows.filter(function (r) { return r.drink; })[0];
      var table = '<div class="card"><div class="nzimh"><span class="nzimi">' + ic('check', 20) + '</span><div><b>Orders found</b><div class="mu" style="font-size:13px">The “Day” column isn’t needed, so it’s skipped.</div></div></div><table><thead><tr><th>Date</th><th>Meal</th>' + (anyDrink ? '<th>Drink</th>' : '') + '<th>Total</th></tr></thead><tbody>' +
        U.map(function (u) {
          var tag = u.st === 'dup' ? '<span class="nzimt s">Already in your CRM</span>' : u.st === 'skip' ? '<span class="nzimt s">Skipped</span>' : (u.diff ? '<span class="nzimt">' + esc(u.r.name) + '</span>' : '');
          return '<tr style="' + (u.st !== 'ok' ? 'opacity:.5' : '') + '"><td>' + fdt(u.r.date) + (tag ? '<br>' + tag : '') + '</td><td>' + (u.r.meal ? inr(u.r.meal) : '—') + '</td>' + (anyDrink ? '<td>' + (u.r.drink ? inr(u.r.drink) : '—') + '</td>' : '') + '<td>' + inr(u.r.tot) + '</td></tr>';
        }).join('') + '</tbody></table><div class="nzimtot"><span>Total</span><span>' + inr(tot) + '</span></div><div class="mu" style="font-size:13px;margin-top:6px">Old prices are kept' + (mm ? ' (' + inr(mm.meal) + ' meal' + (dd ? ', ' + inr(dd.drink) + ' drink' : '') + ')' : '') + '. Today’s price is not used for these.</div></div>';
      var pay = ok.length ? '<div class="card"><div class="nzimh"><span class="nzimi">' + ic('wallet', 20) + '</span><b>Has ' + esc(I.main) + ' paid this ' + inr(tot) + '?</b></div>' +
        '<div class="nzimr" style="margin-top:0"><button class="' + (I.paid ? '' : 'off') + '" onclick="nzImpSet(\'paid\',true)">' + (I.paid ? ic('check', 16) + ' ' : '') + 'Already paid</button><button class="' + (I.paid ? 'off' : '') + '" onclick="nzImpSet(\'paid\',false)">' + (I.paid ? '' : ic('check', 16) + ' ') + 'Still owes</button></div>' +
        (I.paid ? '<label for="nzimd" style="margin-top:12px;display:block">Payment date</label><input id="nzimd" type="date" value="' + I.pdate + '" onchange="nzImp.pdate=this.value"><div class="mu" style="font-size:13px;margin-top:6px">It is saved as a Cash payment.</div>' : '') + '</div>' : '';
      var blocked = !ok.length || (I.cmode === 'match' && !I.cmatch);
      var btn = '<button class="nzimgo" ' + (blocked ? 'disabled' : '') + ' onclick="nzImpGo()">' + ic('check', 18) + ' ' + (ok.length ? 'Add ' + ok.length + (ok.length === 1 ? ' order' : ' orders') : 'Nothing new to add') + '</button><div class="nzimn">Nothing you already have is changed.</div>';
      return '<div class="nzim"><button class="nzimb" onclick="nzImpBack()">' + ic('chev', 16).replace('<svg', '<svg style="transform:rotate(180deg)"') + (I.from === 'add' ? 'Add customer' : 'Settings') + '</button><h1>Import from Excel</h1><div class="mu" style="margin-bottom:14px">Check everything before it’s added.</div>' +
        '<div class="card"><div class="nzimh" style="margin:0"><span class="nzimi">' + ic('copy', 20) + '</span><div style="min-width:0"><b style="word-break:break-all">' + esc(I.file) + '</b><div class="mu" style="font-size:13px">' + I.rows.length + (I.rows.length === 1 ? ' order' : ' orders') + ' · ' + rng + '</div></div>' + chip + '</div></div>' + cust + table + pay + btn + '</div>';
    }
    function card(from) {
      var add = from === 'add';
      return '<div class="card" id="nzimcard"><div class="fsh">' + ic('plus', 18) + '<b>' + (add ? 'Have an old Excel sheet?' : 'Import from Excel') + '</b></div><div class="mu" style="margin:0 0 10px">' + (add ? 'Skip typing. Import a customer and their old orders from Excel. You check everything first.' : 'Add old orders from an Excel sheet. You check everything first, and nothing you already have is changed.') + '</div>' +
        '<div class="row"><button' + (add ? ' class="s"' : '') + ' onclick="document.getElementById(\'nzimf\').click()">Import from Excel</button></div><input id="nzimf" type="file" accept=".xlsx,.xls,.csv" hidden onchange="nzImpPick(this' + (add ? ",'add'" : '') + ')"><p class="mu" id="nzime" style="margin:8px 0 0"></p></div>';
    }
    if (typeof addV === 'function') {
      var a0 = addV;
      addV = function () {
        var h = a0.apply(this, arguments);
        try { return h.replace('<div class="card fcard">', card('add') + '<div class="card fcard">'); } catch (e) { return h; }
      };
    }
    var o0 = settingsV;
    settingsV = function () {
      if (window.nzImp) { try { return page(); } catch (e) { window.nzImp = null; } }
      var h = o0.apply(this, arguments);
      try { return h.replace('<div class="setg"><div class="stack">', '<div class="setg"><div class="stack">' + card()); } catch (e) { return h; }
    };
  })();
  /* ===== Customer calendar: edit any day (meal, delivery, payments) ===== */
  (function () {
    if (typeof mcInfo !== 'function' || typeof openPay !== 'function' || typeof mcCard !== 'function') return;
    var st = document.createElement('style');
    st.textContent = '#md .nzcd{max-width:520px;max-height:92vh;overflow:auto}#md .nzcd h2{margin:0}' +
      '.nzcd .nzcdh{display:flex;align-items:center;gap:8px;margin:6px 0 0;flex-wrap:wrap}.nzcd .nzcdc{font-size:12px;font-weight:700;padding:3px 10px;border-radius:999px;background:var(--ac);color:var(--pr)}' +
      '.nzcd .nzcds{border-top:1px solid var(--bd);padding-top:14px;margin-top:14px}.nzcd .nzcds>b{display:block;font-size:15px;margin-bottom:6px}' +
      '.nzcd .nzcdg{display:grid;grid-template-columns:1fr 1fr;gap:10px}.nzcd label{display:block;font-size:13px;font-weight:600;margin:10px 0 4px}' +
      '.nzcd input,.nzcd select{width:100%;min-height:46px;border-radius:14px;box-sizing:border-box}' +
      '.nzcd .nzcdt{display:flex;justify-content:space-between;font-weight:800;margin-top:10px}' +
      '.nzcd .nzcdp{display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--bd)}.nzcd .nzcdp>div{flex:1;min-width:0}' +
      '.nzcd .nzcdw{width:100%;min-height:46px;margin-top:10px;border-radius:999px}' +
      '.nzcd .nzcdx{color:var(--wn);font-weight:700;background:none;border:0;min-height:44px;padding:0;cursor:pointer;margin-top:6px}' +
      '.nzcd .nzcdf{display:flex;gap:10px;margin-top:18px}.nzcd .nzcdf button{flex:1;min-height:52px;border-radius:999px;font-weight:800}' +
      '.nzcd .nzcdb{margin-top:8px}.nzcd .nzcdb+.nzcdb{border-top:1px dashed var(--bd);padding-top:8px;margin-top:14px}' +
      '.nzcd .nzcdk{display:flex;align-items:center;gap:10px;margin-top:12px;font-weight:600}.nzcd .nzcdk input{width:22px;min-height:22px;height:22px;flex:none}.nzcd .nzcdn{margin-top:8px;font-size:13px;color:var(--mu)}' +
      '.nzcd .nzdw{display:flex;gap:5px;margin-top:10px}.nzcd .nzdw button{flex:1;min-width:0;min-height:44px;padding:0;border-radius:999px;font-size:13px;font-weight:700;background:var(--cd);color:var(--tx);border:1.5px solid var(--bd)}.nzcd .nzdw button.on{background:var(--ac);border-color:var(--pr);color:var(--pr);font-weight:800}' +
      '.mci .cpa button:not(.s){margin-right:8px}';
    document.head.appendChild(st);

    var LB = { 'New': 'Planned', 'Preparing': 'Preparing', 'Out for delivery': 'Out for delivery', 'Delivered': 'Delivered', 'Delayed': 'Delayed', 'Rejected': 'Cancelled' };
    var D = null, delArm = '';
    function split(it) {
      var s = String(it || ''), free = s.indexOf(FREE_TAG) >= 0; s = s.replace(FREE_TAG, '');
      var dm = /(?:^|\+\s*)Drink:\s*(.*)$/.exec(s), mm = /^Salad:\s*(.*?)\s*(?:\+\s*Drink:.*)?$/.exec(s);
      if (!dm && !mm) return { raw: true, m: s, d: '', free: free };
      return { raw: false, m: mm ? mm[1] : '', d: dm ? dm[1] : '', free: free };
    }
    function nm(x) { return Number(x) > 0 ? Number(x) : 0; }
    function block(o, c, k) {
      var id = o ? o.id : 'new', p = o ? split(o.items) : { raw: false, m: '', d: '', free: false };
      var mp = o ? (o.mpr != null ? o.mpr : (o.dpr != null ? Math.max(0, (o.amt || 0) - o.dpr) : (o.amt || 0))) : (c.pm || ''), dp = o ? (o.dpr != null ? o.dpr : 0) : (c.pd || '');
      var stt = o ? o.status : (k < today() ? 'Delivered' : 'New');
      var items = p.raw ? '<label>Meal</label><input class="nzcd-m" value="' + esc(p.m) + '">' : '<label>Meal name</label><input class="nzcd-m" value="' + esc(p.m) + '" placeholder="e.g. Veg bowl"><label>Drink name (optional)</label><input class="nzcd-d" value="' + esc(p.d) + '" placeholder="e.g. Lemon juice">';
      var rid = o ? o.sid : '';
      return '<div class="nzcdb" data-o="' + esc(id) + '">' + items +
        '<div class="nzcdg"><div><label>Meal price (₹)</label><input class="nzcd-mp" type="number" inputmode="decimal" min="0" value="' + esc(mp) + '" oninput="nzCdT(this)"></div><div><label>Drink price (₹)</label><input class="nzcd-dp" type="number" inputmode="decimal" min="0" value="' + (dp === 0 ? '' : esc(dp)) + '" oninput="nzCdT(this)"></div></div>' +
        '<div class="nzcdt"><span>Total for this day</span><span class="nzcd-tt">' + inr(nm(mp) + nm(dp)) + '</span></div>' +
        '<div class="nzcdg"><div><label>Status</label><select class="nzcd-s">' + ST.map(function (x) { return '<option value="' + x + '"' + (x === stt ? ' selected' : '') + '>' + LB[x] + '</option>'; }).join('') + '</select></div>' +
        '<div><label>Delivery person</label><select class="nzcd-r"><option value="">Not assigned</option>' + S.d.map(function (d) { return '<option value="' + d.id + '"' + (d.id === rid ? ' selected' : '') + '>' + esc(d.name) + '</option>'; }).join('') + '</select></div></div>' +
        (o ? '<label>Day of this meal</label><input class="nzcd-dt" type="date" value="' + esc(o.date) + '"><div class="mu" style="font-size:12px;margin-top:4px">Change the day to move this meal.</div>' +
          '<button class="nzcdx" onclick="nzDayDel(\'' + o.id + '\')">' + (delArm === o.id ? 'Tap again to delete this meal' : 'Delete this meal') + '</button>' : '') + '</div>';
    }
    function draw() {
      var c = cby(D.cid); if (!c) return closeMd();
      var k = D.k, os = S.o.filter(function (o) { return o.cid === c.id && o.date === k; }), hol = (c.hol || []).indexOf(k) >= 0;
      var cov = (window.nzPayCover ? window.nzPayCover(c, k) : []);
      var ps = S.t.filter(function (t) { return t.cid === c.id && (cov.indexOf(t.id) >= 0 || (t.type === 'Income' && (t.date === k || (window.nzPayDay && window.nzPayDay(t) === k)))); });
      var body = os.length ? os.map(function (o) { return block(o, c, k); }).join('') : (D.add ? block(null, c, k) : '<div class="mu" style="margin:2px 0 8px">No meal on this day.</div><button class="s nzcdw" onclick="nzDayAdd()">' + ic('plus', 16) + ' Add a meal on this day</button>');
      var pay = ps.map(function (x) {
        var sh = window.nzPayShare ? window.nzPayShare(c, k, x.id) : 0, part = sh > 0 && sh < (Number(x.amt) || 0) - 0.01;
        var lab = part ? '<b>' + inr(sh) + '</b> <span class="mu">of ' + inr(x.amt) + '</span>' : '<b>' + inr(x.amt) + '</b>';
        var sub = esc(x.meth || 'Payment') + (x.n ? ' · ' + esc(x.n) : '') + (x.date !== k ? ' · paid on ' + esc(fd(x.date)) : '');
        var ed = part ? 's' : 'e', dl = part ? 'x' : 'd', arm = part && payArm === x.id;
        return '<div class="nzcdp"><div>' + lab + '<div class="mu" style="font-size:13px">' + sub + (part ? ' · only this day' : '') + '</div></div><button class="ib" aria-label="Edit payment" onclick="nzDayPay(\'' + ed + '\',\'' + x.id + '\')">' + ic('edit', 18) + '</button><button class="ib nzdel" aria-label="' + (part ? 'Remove this day\'s payment' : 'Delete payment') + '" style="' + (arm ? 'width:auto;padding:0 12px;font-weight:700' : '') + '" onclick="nzDayPay(\'' + dl + '\',\'' + x.id + '\')">' + (arm ? 'Tap again' : ic('trash', 18)) + '</button></div>';
      }).join('');
      var chip = os.length ? '<span class="nzcdc">' + LB[os[0].status] + '</span>' : hol ? '<span class="nzcdc">Skip day</span>' : '';
      $('#md').innerHTML = '<div class="mdc nzcd" role="dialog" aria-labelledby="mdt"><h2 id="mdt">' + esc(cpD(k)) + '</h2><div class="nzcdh"><span class="mu">' + esc(c.name) + '</span>' + chip + '</div>' +
        '<div class="nzcds" style="border:0;padding:0;margin-top:8px"><b>Meal and delivery</b>' + body + '</div>' +
        ((os.length || D.add) ? '<div class="nzcds"><b>Apply to more days</b><div class="mu" style="font-size:13px">Pick a start and an end date, then the days of the week. The meal above is added to the ticked days in between.</div><div class="nzcdg"><div><label for="nzcdf">From</label><input id="nzcdf" type="date" value="' + k + '" oninput="nzCdN()"></div><div><label for="nzcdt">To</label><input id="nzcdt" type="date" value="' + k + '" oninput="nzCdN()"></div></div>' + dwHtml('a') + '<label class="nzcdk"><input id="nzcdr" type="checkbox"> Also replace meals that already exist</label><div class="nzcdn" id="nzcdn">Only this day.</div></div>' : '') +
        '<div class="nzcds"><b>Payments on this day</b>' + (pay || '<div class="mu">No payment on this day.</div>') + '<button class="s nzcdw" onclick="nzDayPay(\'n\')">' + ic('plus', 16) + ' Record a payment for this day</button></div>' +
        '<div class="nzcds"><b>Skip day</b><div class="mu" style="font-size:13px">A skip day means no delivery and no charge.</div><div class="nzcdg" style="margin-top:6px"><div><label for="nzcdf2">From</label><input id="nzcdf2" type="date" value="' + k + '"></div><div><label for="nzcdt2">To</label><input id="nzcdt2" type="date" value="' + k + '"></div></div>' + dwHtml('h') + '<button class="s nzcdw" onclick="nzDayHol()">' + (hol ? 'Remove skip day' : 'Mark as skip day') + '</button></div>' +
        '<div class="nzcdf"><button class="s" onclick="closeMd()">Cancel</button><button onclick="nzDaySave()">Save changes</button></div></div>';
      $('#md').hidden = false;
    }
    window.nzDayEdit = function (cid, k) { D = { cid: cid, k: k, add: false }; delArm = ''; payArm = ''; DW.a = [1, 1, 1, 1, 1, 1, 0]; DW.h = [1, 1, 1, 1, 1, 1, 0]; draw(); };
    window.nzDayAdd = function () { D.add = true; draw(); };
    window.nzCdT = function (el) {
      var b = el.closest('.nzcdb'); if (!b) return;
      var t = b.querySelector('.nzcd-tt'); if (t) t.textContent = inr(nm(b.querySelector('.nzcd-mp').value) + nm(b.querySelector('.nzcd-dp').value));
    };
    /* read every meal block on the sheet; returns {err} or {list} */
    function read() {
      var list = [], bad = '';
      document.querySelectorAll('#md .nzcdb').forEach(function (b) {
        var q = function (s) { var e = b.querySelector(s); return e ? e.value : ''; };
        var mp = q('.nzcd-mp'), dp = q('.nzcd-dp');
        if ((mp !== '' && !(Number(mp) >= 0)) || (dp !== '' && !(Number(dp) >= 0))) bad = 'Prices must be 0 or more.';
        list.push({ id: b.getAttribute('data-o'), m: q('.nzcd-m').trim(), d: q('.nzcd-d').trim(), hasD: !!b.querySelector('.nzcd-d'), mp: nm(mp), dp: nm(dp), s: q('.nzcd-s'), r: q('.nzcd-r'), dt: q('.nzcd-dt') });
      });
      return bad ? { err: bad } : { list: list };
    }
    /* apply the sheet to the data; no render. returns a short text of what changed, or '' */
    function apply(R, c, k) {
      var did = [], moved = '';
      R.list.forEach(function (v) {
        if (v.id === 'new') {
          if (!v.m && !v.d && !v.mp && !v.dp) return;
          var it = v.hasD ? [v.m ? 'Salad: ' + v.m : '', v.d ? 'Drink: ' + v.d : ''].filter(Boolean).join(' + ') : v.m;
          var o = { id: uid(), cid: c.id, items: it || 'Meal', date: k, amt: v.mp + v.dp, mpr: v.mp, dpr: v.dp, status: v.s, sid: v.r, pl: '' };
          o.sat = timeNow(); o.satAt = new Date().toISOString();
          S.o.unshift(o); did.push('meal added'); return;
        }
        var o2 = S.o.find(function (x) { return x.id === v.id; }); if (!o2) return;
        var p = split(o2.items), it2 = v.hasD ? [v.m ? 'Salad: ' + v.m : '', v.d ? 'Drink: ' + v.d : ''].filter(Boolean).join(' + ') : v.m;
        if (p.free) it2 += FREE_TAG;
        if (it2 && it2 !== o2.items) { o2.items = it2; did.push('meal'); }
        if (v.mp !== nm(o2.mpr != null ? o2.mpr : o2.amt) || v.dp !== nm(o2.dpr) || v.mp + v.dp !== nm(o2.amt)) { o2.mpr = v.mp; o2.dpr = v.dp; o2.amt = v.mp + v.dp; did.push('price'); }
        if ((v.r || '') !== (o2.sid || '')) { o2.sid = v.r; did.push('delivery person'); }
        if (v.s && v.s !== o2.status) {
          o2.status = v.s; o2.sat = timeNow(); o2.satAt = new Date().toISOString();
          if (v.s !== 'Delivered') { delete o2.dat; delete o2.ddist; } else { delete o2.ret; }
          did.push('status');
        }
        if (v.dt && v.dt !== o2.date) { o2.date = v.dt; moved = v.dt; did.push('day'); }
      });
      if (did.length) lg(c, 'Day ' + k + ' edited: ' + did.join(', '));
      return { did: did, moved: moved };
    }
    var payArm = '';
    var DWN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], DW = { a: [1, 1, 1, 1, 1, 1, 0], h: [1, 1, 1, 1, 1, 1, 0] };
    function dwi(d) { return (new Date(d + 'T00:00:00').getDay() + 6) % 7; }
    function dwHtml(g) { return '<div class="nzdw" role="group" aria-label="Days of the week">' + DWN.map(function (n, i) { return '<button type="button" class="' + (DW[g][i] ? 'on' : '') + '" aria-pressed="' + (DW[g][i] ? 'true' : 'false') + '" onclick="nzDw(\'' + g + '\',' + i + ',this)">' + n + '</button>'; }).join('') + '</div>'; }
    window.nzDw = function (g, i, b) { DW[g][i] = DW[g][i] ? 0 : 1; b.classList.toggle('on', !!DW[g][i]); b.setAttribute('aria-pressed', DW[g][i] ? 'true' : 'false'); if (g === 'a') window.nzCdN(); };
    function pick(L, g, k) { return L.filter(function (d) { return DW[g][dwi(d)] || d === k; }); }
    function rng(a, b) {
      var L = []; if (!a || !b || a > b) return L;
      for (var d = a, n = 0; d <= b && n < 120; d = addDay(d, 1), n++) L.push(d);
      return L;
    }
    function rv() { var f = document.getElementById('nzcdf'), t = document.getElementById('nzcdt'); return f && t ? [f.value, t.value] : null; }
    window.nzCdN = function () {
      var r = rv(), e = document.getElementById('nzcdn'); if (!r || !e) return;
      if (r[0] && r[1] && r[0] > r[1]) { e.textContent = 'The end date must be after the start date.'; return; }
      var n = pick(rng(r[0], r[1]), 'a', D.k).length;
      e.textContent = n > 1 ? n + ' days (' + cpD(r[0]) + ' to ' + cpD(r[1]) + ')' : 'Only this day.';
    };
    /* put the first meal on the sheet onto another day */
    function fillDay(c, d, v, rep) {
      var os = S.o.filter(function (o) { return o.cid === c.id && o.date === d; });
      if (!os.length) {
        if (!v.m && !v.d && !v.mp && !v.dp) return 0;
        var it = v.hasD ? [v.m ? 'Salad: ' + v.m : '', v.d ? 'Drink: ' + v.d : ''].filter(Boolean).join(' + ') : v.m;
        var o = { id: uid(), cid: c.id, items: it || 'Meal', date: d, amt: v.mp + v.dp, mpr: v.mp, dpr: v.dp, status: v.s, sid: v.r, pl: '' };
        o.sat = timeNow(); o.satAt = new Date().toISOString(); S.o.unshift(o); return 1;
      }
      if (!rep) return 0;
      os.forEach(function (o2) {
        var p = split(o2.items), it2 = v.hasD ? [v.m ? 'Salad: ' + v.m : '', v.d ? 'Drink: ' + v.d : ''].filter(Boolean).join(' + ') : v.m;
        if (it2) { if (p.free) it2 += FREE_TAG; o2.items = it2; }
        o2.mpr = v.mp; o2.dpr = v.dp; o2.amt = v.mp + v.dp; o2.sid = v.r;
        if (v.s && v.s !== o2.status) { o2.status = v.s; o2.sat = timeNow(); o2.satAt = new Date().toISOString(); if (v.s !== 'Delivered') { delete o2.dat; delete o2.ddist; } else { delete o2.ret; } }
      });
      return 2;
    }
    window.nzDaySave = function () {
      var c = cby(D.cid), k = D.k, R = read(); if (!c) return;
      if (R.err) { toast(R.err); return; }
      var r = rv(), days = [], rep = !!(document.getElementById('nzcdr') || {}).checked;
      if (r) {
        if (r[0] && r[1] && r[0] > r[1]) { toast('The end date must be after the start date.'); return; }
        days = pick(rng(r[0], r[1]), 'a', k).filter(function (d) { return d !== k; });
        if (days.length > 90) { toast('Please pick 90 days or fewer at a time.'); return; }
      }
      var mv = '', tpl = R.list[0];
      closeMd();
      act(days.length ? 'Day and ' + days.length + ' more days updated' : 'Day updated', function () {
        var x = apply(R, c, k); mv = x.moved;
        if (days.length && tpl) {
          var add = 0, upd = 0;
          days.forEach(function (d) { var z = fillDay(c, d, tpl, rep); if (z === 1) add++; else if (z === 2) upd++; });
          if (add || upd) lg(c, 'Days ' + days[0] + ' to ' + days[days.length - 1] + ': ' + (add ? add + ' meals added' : '') + (add && upd ? ', ' : '') + (upd ? upd + ' meals replaced' : ''));
        }
      });
      if (mv) { mcSl[c.id] = mv; mcMo[c.id] = mv.slice(0, 7); render(); }
    };
    window.nzDayDel = function (id) {
      if (delArm !== id) { delArm = id; draw(); return; }
      var c = cby(D.cid); delArm = '';
      closeMd();
      act('Meal deleted', function () { S.o = S.o.filter(function (o) { return o.id !== id; }); if (c) lg(c, 'Meal deleted on ' + D.k); });
    };
    window.nzDayPay = function (w, id) {
      var c = cby(D.cid), k = D.k, R = read(); if (!c) return;
      if (R.err) { toast(R.err); return; }
      var r = apply(R, c, k); if (r.did.length) { save(); render(); }
      if (w === 'x') {
        if (payArm !== id) { payArm = id; draw(); return; }
        payArm = ''; var sh = window.nzPayShare(c, k, id), x = S.t.find(function (t) { return t.id === id; }); if (!x || !(sh > 0)) { draw(); return; }
        closeMd();
        act('Payment for this day removed', function () { window.nzPayTick = (window.nzPayTick || 0) + 1; x.amt = Math.round(((Number(x.amt) || 0) - sh) * 100) / 100; if (x.amt <= 0.01) S.t = S.t.filter(function (t) { return t.id !== id; }); S.t.forEach(function (t) { if (t.cid !== c.id) return; if (t.id === id && window.nzPayDay(t) === k) t.cat = String(t.cat || '').replace(/\s*\[for:\d{4}-\d\d-\d\d\]/, ''); if (String(t.cat || '').indexOf('[skip:' + k + ']') < 0) t.cat = String(t.cat || '') + ' [skip:' + k + ']'; }); lg(c, 'Removed ' + inr(sh) + ' of a payment for ' + k); });
        return;
      }
      if (w === 's') {
        var sh2 = window.nzPayShare(c, k, id), y = S.t.find(function (t) { return t.id === id; }); if (!y || !(sh2 > 0)) { openPay(id); return; }
        var nt = Object.assign({}, y, { id: uid(), amt: sh2, cat: String(y.cat || '').replace(/\s*\[for:[^\]]*\]/, '') + ' [for:' + k + ']' });
        y.amt = Math.round(((Number(y.amt) || 0) - sh2) * 100) / 100; S.t.unshift(nt); window.nzPayTick = (window.nzPayTick || 0) + 1; save(); render();
        openPay(nt.id); window.nzPF = k; nzPfNote(k); return;
      }
      if (w === 'd') { closeMd(); delM(id); return; }
      if (w === 'e') { openPay(id); window.nzPF = k; nzPfNote(k); return; }
      openPay(''); var d = document.getElementById('pdt'); if (d) d.value = k;
      window.nzPF = k; nzPfNote(k);
    };
    window.nzPayDayOpen = function (k, amt) {
      openPay(''); var a = document.getElementById('pa'); if (a && amt > 0) a.value = amt;
      window.nzPF = k; nzPfNote(k);
    };
    window.nzPayDay = function (t) { var m = String(t.cat || '').match(/\[for:(\d{4}-\d\d-\d\d)\]/); return m ? m[1] : ''; };
    window.nzPF = '';
    function nzPfNote(k) {
      var e = document.getElementById('err'); if (!e || document.getElementById('nzpfn')) return;
      var n = document.createElement('div'); n.id = 'nzpfn'; n.className = 'mu'; n.style.cssText = 'margin:10px 0 0;padding:10px 12px;border-radius:12px;background:rgba(6,95,70,.1);font-size:13px';
      n.innerHTML = 'This payment is for <b>' + esc(fd(k)) + '</b>. That day is marked paid first.'; e.parentNode.insertBefore(n, e);
      var g = document.createElement('div'); g.id = 'nzprg'; g.style.cssText = 'margin:10px 0 0';
      g.innerHTML = '<label style="display:block;margin-top:0">Pay for these days</label><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><div><label for="nzprf">From</label><input id="nzprf" type="date" value="' + k + '" oninput="nzPrN()"></div><div><label for="nzprt">To</label><input id="nzprt" type="date" value="' + k + '" oninput="nzPrN()"></div></div><div id="nzprs" class="mu" style="margin-top:8px;font-size:13px">Only this day.</div><div id="nzprb"></div>';
      n.parentNode.insertBefore(g, e);
      var a = document.getElementById('pa'); if (a) a.addEventListener('input', nzPrN);
    }
    /* the days a payment is shared over: Sundays and skip days are off, the From day is always in */
    function prDays(c, f, t) {
      var H = c.hol || [], r = [], k = f;
      for (var i = 0; i < 400 && k <= t; i++, k = addDay(k, 1)) { if (k === f || (new Date(k + 'T00:00:00').getDay() !== 0 && H.indexOf(k) < 0)) r.push(k); }
      return r;
    }
    function prCost(c, d) {
      var os = S.o.filter(function (o) { return o.cid === c.id && o.date === d && o.status !== 'Rejected'; });
      return os.length ? os.reduce(function (a, o) { return a + (Number(o.amt) || 0); }, 0) : c2Price(c);
    }
    window.nzPrN = function () {
      var c = cby(cv.id), fe = document.getElementById('nzprf'), te = document.getElementById('nzprt'), s = document.getElementById('nzprs'), b = document.getElementById('nzprb'), nt = document.getElementById('nzpfn');
      if (!c || !fe || !te || !s) return;
      var f = fe.value, t = te.value, a = Number((document.getElementById('pa') || {}).value) || 0; b.innerHTML = '';
      if (!f || !t) { s.textContent = 'Pick both dates.'; return; }
      if (t < f) { s.innerHTML = '<span style="color:var(--dg,#B3261E)">The To date must be on or after the From date.</span>'; return; }
      if (f === t) { s.textContent = 'Only this day.'; if (nt) nt.innerHTML = 'This payment is for <b>' + esc(fd(f)) + '</b>. That day is marked paid first.'; return; }
      var L = prDays(c, f, t), tot = L.reduce(function (x, d) { return x + prCost(c, d); }, 0);
      var off = Math.round((new Date(t + 'T00:00:00') - new Date(f + 'T00:00:00')) / 864e5) + 1 - L.length;
      var m = '<b>' + L.length + ' days</b> · ' + inr(tot) + ' needed' + (off > 0 ? ' · ' + off + ' day' + (off > 1 ? 's' : '') + ' off (Sunday or skip)' : '');
      if (a > 0) { m += a >= tot - 0.01 ? (a > tot + 0.01 ? '<br>' + inr(a - tot) + ' extra goes to the next unpaid days.' : '<br>All these days will be paid.') : '<br>' + inr(tot - a) + ' short. The last days stay unpaid or part paid.'; }
      s.innerHTML = m; if (nt) nt.innerHTML = 'This payment is shared over the days below, oldest day first.';
      b.innerHTML = '<button type="button" class="s" style="margin-top:8px" onclick="document.getElementById(\'pa\').value=' + tot + ';nzPrN()">Use ' + inr(tot) + '</button>';
    };
    var _op2 = openPay;
    openPay = function () { window.nzPF = ''; return _op2.apply(this, arguments); };
    var _sp2 = savePay;
    savePay = function () {
      var f = window.nzPF || '', id = (typeof pe !== 'undefined' && pe) || '', n0 = S.t.length;
      var oldT = id ? S.t.find(function (t) { return t.id === id; }) : null, oldSk = oldT ? (String(oldT.cat || '').match(/\[skip:\d{4}-\d\d-\d\d\]/g) || []) : [];
      var r = _sp2.apply(this, arguments);
      if (oldT && oldSk.length) { try { var nx = S.t.find(function (t) { return t.id === id; }); if (nx) oldSk.forEach(function (m) { if (String(nx.cat || '').indexOf(m) < 0) nx.cat = String(nx.cat || '') + ' ' + m; }); } catch (e0) { } }
      try {
        var md = document.getElementById('md');
        if (f && (!md || md.hidden)) {
          var x = id ? S.t.find(function (t) { return t.id === id; }) : (S.t.length > n0 ? S.t[0] : null);
          if (x) { x.cat = String(x.cat || '').replace(/\s*\[for:[^\]]*\]/, '') + ' [for:' + f + ']'; window.nzPF = ''; window.nzPayTick = (window.nzPayTick || 0) + 1; save(); render(); }
        }
      } catch (e) { }
      return r;
    };
    var _sp3 = savePay;
    savePay = function () {
      var fe = document.getElementById('nzprf'), te = document.getElementById('nzprt');
      if (!fe || !te || !window.nzPF) return _sp3.apply(this, arguments);
      var f = fe.value, t = te.value;
      if (!f || !t) return err('Pick both dates.');
      if (t < f) return err('The To date must be on or after the From date.');
      if (f === t) { window.nzPF = f; return _sp3.apply(this, arguments); }
      var c = cby(cv.id), a = Number(val('pa')), m = val('pm') || 'Cash', d = val('pdt') || today(), n = val('pn');
      if (!c) return;
      if (!(a > 0)) return err('Enter an amount above 0.');
      var L = prDays(c, f, t), left = a, made = [], oid = (typeof pe !== 'undefined' && pe) || '';
      function mk(amt, day) { return { id: uid(), type: 'Income', k: 'Customer payment', meth: m, n: n, amt: Math.round(amt * 100) / 100, date: d, cid: c.id, cat: 'Payment from ' + c.name + ' (' + m + (n ? ', ' + n : '') + ')' + (day ? ' [for:' + day + ']' : '') }; }
      L.forEach(function (day) { var tk = Math.min(left, prCost(c, day)); if (tk > 0.001) { made.push(mk(tk, day)); left -= tk; } });
      if (left > 0.01) made.push(mk(left, ''));
      closeMd(); window.nzPF = '';
      var go = function () { if (oid) S.t = S.t.filter(function (x) { return x.id !== oid; }); made.slice().reverse().forEach(function (x) { S.t.unshift(x); }); window.nzPayTick = (window.nzPayTick || 0) + 1; };
      if (oid) { pe = ''; act('Payment updated', go); }
      else { go(); lg(c, 'Payment recorded ' + inr(a) + ' (' + m + ')'); save(); render(); }
    };
    window.nzDayHol = function () {
      var c = cby(D.cid), k = D.k, R = read(); if (!c) return;
      if (R.err) { toast(R.err); return; }
      var f = (document.getElementById('nzcdf2') || {}).value || k, t = (document.getElementById('nzcdt2') || {}).value || k;
      if (f > t) { toast('The end date must be after the start date.'); return; }
      var days = pick(rng(f, t), 'h', k); if (days.length > 90) { toast('Please pick 90 days or fewer at a time.'); return; }
      if (days.length < 2 && f === k) { apply(R, c, k); closeMd(); toggH(k); return; }
      var on = (c.hol || []).indexOf(k) < 0; apply(R, c, k); closeMd();
      act(on ? days.length + ' skip days marked' : 'Skip days removed', function () {
        c.hol = c.hol || []; c.hist = c.hist || [];
        days.forEach(function (d) { var i = c.hol.indexOf(d); if (on && i < 0) c.hol.push(d); else if (!on && i >= 0) c.hol.splice(i, 1); });
        c.hist.unshift({ d: today(), t: (on ? 'Skip days marked: ' : 'Skip days removed: ') + f + ' to ' + t });
      });
    };
    var i0 = mcInfo;
    mcInfo = function (c, k) {
      var h = i0.apply(this, arguments);
      try { return h.replace('<div class="cpa">', '<div class="cpa"><button onclick="nzDayEdit(\'' + c.id + '\',\'' + k + '\')">' + ic('edit', 16) + 'Edit this day</button>'); } catch (e) { return h; }
    };
    var m0 = mcCard;
    mcCard = function (c) {
      var h = m0.apply(this, arguments);
      try { return h.replace('Tap a day to see what happened.', 'Tap any day to see it or change it.'); } catch (e) { return h; }
    };
  })();
  /* ===== Meal calendar: paid and not paid days ===== */
  (function () {
    if (typeof mcDay !== 'function' || typeof mcCard !== 'function' || typeof mcInfo !== 'function') return;
    var st = document.createElement('style');
    st.textContent = '.crm .mcd.dl.pd{background:#065F46;color:#fff}' +
      '.crm .mcd.dl.up{background:#F6EBCC;color:#8A6100;border-color:#E7C97A}' +
      '.crm .mcd.pp{background:#D6EDE3;color:#065F46}.crm .mcd.pa{background:#FBF3DC;color:#8A6100;border:1.5px dashed #D9B45A}' +
      '.crm .mcd.pt{background-image:radial-gradient(circle at calc(100% - 8px) 8px,#C77DB5 4px,#fff 4.4px,#fff 5.8px,transparent 6.2px)}' +
      '.mcs.pd{background:#065F46;border-color:#065F46}.mcs.up{background:#F6EBCC;border-color:#E7C97A}.mcs.pp{background:#D6EDE3;border-color:#9FD3B0}.mcs.pt{background:#6B2E5F;border-color:#6B2E5F;border-radius:50%}' +
      '.mcsum2{font-size:13px;margin-top:4px;color:var(--mu)}.mcsum2 b{color:var(--tx)}.mcsum2 .w{color:#A86A00;font-weight:700}' +
      ':root.crm[data-theme="dark"] .mcd.dl.pd{background:#1F7A58;color:#fff}:root.crm[data-theme="dark"] .mcd.dl.up{background:#3A2A12;color:#F4C27A;border-color:#6b5224}:root.crm[data-theme="dark"] .mcd.pp{background:#173323;color:#86D7A5}' +
      '@media (prefers-color-scheme:dark){html.crm:not([data-theme="light"]) .mcd.dl.pd{background:#1F7A58;color:#fff}html.crm:not([data-theme="light"]) .mcd.dl.up{background:#3A2A12;color:#F4C27A;border-color:#6b5224}html.crm:not([data-theme="light"]) .mcd.pp{background:#173323;color:#86D7A5}}';
    document.head.appendChild(st);

    var cache = null;
    /* Payments are used for the oldest meals first. Anything left over covers the coming plan days. */
    function skipOf(t) { var r = [], re = /\[skip:(\d{4}-\d\d-\d\d)\]/g, m; while ((m = re.exec(String(t.cat || '')))) r.push(m[1]); return r; }
    function pmap(c) {
      if (cache && cache.id === c.id && cache.k === window.nzPayTick) return cache.m;
      var T = today(), mine = S.t.filter(function (t) { return t.cid === c.id; });
      var paid = mine.reduce(function (a, t) { return a + (Number(t.amt) || 0); }, 0);
      var os = S.o.filter(function (o) { return o.cid === c.id && o.status !== 'Rejected'; }).sort(function (a, b) { return String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)); });
      var end = c.kind === 'Trial' ? '' : planEnd(c), H = new Set(c.hol || []), pr = c2Price(c);
      var d = {}, last = '', cred = {}, pcred = {}, cb = {}, cba = {}, pre = {}, tg = {}, tgi = {}, chunks = [], shares = {};
      /* money chosen for one day goes to that day first (only that day's cost, the rest is used as usual) */
      mine.forEach(function (t) { var f = window.nzPayDay && window.nzPayDay(t); if (f) { (tgi[f] = tgi[f] || []).push(t); } });
      Object.keys(tgi).forEach(function (day) {
        var dos = os.filter(function (o) { return o.date === day; });
        var need = dos.reduce(function (a, o) { return a + (Number(o.amt) || 0); }, 0), fut = false;
        if (!dos.length && end && c.sdate && day >= T && day >= c.sdate && day <= end && !H.has(day)) { need = pr; fut = true; }
        var tot = need, got = 0;
        tgi[day].forEach(function (t) {
          var a = Number(t.amt) || 0, tk = Math.min(a, need); need -= tk; got += tk;
          (shares[day] = shares[day] || {})[t.id] = tk;
          if (a - tk > 0.001) chunks.push({ id: t.id, left: a - tk, no: skipOf(t) });
        });
        var left = got;
        dos.forEach(function (o) { var tk = Math.min(left, Number(o.amt) || 0); pre[o.id] = tk; left -= tk; });
        if (fut && got > 0.001) { if (got >= tot - 0.01) { cred[day] = 1; if (day > last) last = day; } else pcred[day] = { part: got, need: tot }; cb[day] = Object.keys(shares[day]); cba[day] = shares[day]; }
      });
      /* everything else is used for the oldest meals first */
      mine.slice().sort(function (a, b) { return String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)); }).forEach(function (t) {
        if (window.nzPayDay && window.nzPayDay(t)) return;
        var a = Number(t.amt) || 0; if (a > 0) chunks.push({ id: t.id, left: a, no: skipOf(t) });
      });
      function rem(day) { return chunks.reduce(function (a, x) { return a + ((day && x.no.indexOf(day) >= 0) ? 0 : x.left); }, 0); }
      function draw(n, ids, amts, day) {
        var got = 0;
        for (var i = 0; i < chunks.length && got < n - 0.001; i++) {
          var x = chunks[i]; if (x.left <= 0 || (day && x.no.indexOf(day) >= 0)) continue;
          var t = Math.min(x.left, n - got); x.left -= t; got += t; if (ids.indexOf(x.id) < 0) ids.push(x.id); amts[x.id] = (amts[x.id] || 0) + t;
        }
        return got;
      }
      os.forEach(function (o) {
        var need = Number(o.amt) || 0, have = pre[o.id] || 0, e = d[o.date];
        if (!e) e = d[o.date] = { paid: true, part: 0, need: 0, by: [], amts: {} };
        var take = (tgi[o.date] ? 0 : draw(Math.max(0, need - have), e.by, e.amts, o.date)) + have;
        var sh = shares[o.date] || {}; Object.keys(sh).forEach(function (id) { if (e.by.indexOf(id) < 0) e.by.push(id); e.amts[id] = sh[id]; });
        e.paid = e.paid && take >= need - 0.01; e.part += take; e.need += need;
      });
      Object.keys(d).forEach(function (k) { if (d[k].paid && k > last) last = k; });
      if (end && rem() > 0.01 && c.sdate) {
        var k = T > c.sdate ? T : c.sdate;
        for (var i = 0; i < 400 && k <= end && rem() > 0.01; i++, k = addDay(k, 1)) {
          if (H.has(k) || d[k] || cred[k] || pcred[k]) continue;
          var ids = [], am = {}, r0 = rem(k);
          if (r0 <= 0.01) continue;
          if (r0 >= pr - 0.01) { draw(pr, ids, am, k); cred[k] = 1; cb[k] = ids; cba[k] = am; if (k > last) last = k; }
          else { var g = draw(r0, ids, am, k); pcred[k] = { part: g, need: pr }; cb[k] = ids; cba[k] = am; break; }
        }
      }
      var unpaid = Object.keys(d).filter(function (k) { return !d[k].paid; }).length;
      var m = { d: d, cred: cred, pcred: pcred, cb: cb, cba: cba, last: last, paid: paid, unpaid: unpaid };
      cache = { id: c.id, m: m, k: window.nzPayTick }; setTimeout(function () { cache = null; }, 0);
      return m;
    }
    /* which payments pay for this day, and how much of each (used by the day sheet) */
    window.nzPayCover = function (c, k) { var P = pmap(c), q = P.d[k]; return (q && q.by) || P.cb[k] || []; };
    window.nzPayShare = function (c, k, id) { var P = pmap(c), q = P.d[k], a = (q && q.amts) || P.cba[k] || {}; return Math.round((a[id] || 0) * 100) / 100; };
    var d0 = mcDay;
    mcDay = function (c, k) {
      var r = d0.apply(this, arguments);
      try {
        var P = pmap(c), q = P.d[k], cl = r[0], lb = r[1], pt = k === P.last && P.last ? ' pt' : '';
        if (cl === 'dl' && q) return q.paid ? ['dl pd' + pt, 'Delivered, paid' + (pt ? ', paid till this day' : '')] : ['dl up' + pt, q.part > 0 ? 'Delivered, part paid' : 'Delivered, not paid'];
        if (cl === 'pl' && q && q.paid) return ['pl pp' + pt, lb + ', paid' + (pt ? ', paid till this day' : '')];
        if (cl === 'fu' && P.pcred[k]) return ['fu pa', 'Plan day, part paid'];
        if (cl === 'fu' && P.cred[k]) return ['fu pp' + pt, 'Plan day, paid' + (pt ? ', paid till this day' : '')];
        if (pt) return [cl + pt, lb + (lb ? ', ' : '') + 'paid till this day'];
      } catch (e) {}
      return r;
    };
    var m0 = mcCard;
    mcCard = function (c) {
      var h = m0.apply(this, arguments);
      try {
        var P = pmap(c), T = today(), ym = (typeof mcMo !== 'undefined' && mcMo[c.id]) || T.slice(0, 7), due = cst(c).due;
        var ks = Object.keys(P.d).filter(function (k) { return k.slice(0, 7) === ym; });
        var dl = S.o.filter(function (o) { return o.cid === c.id && o.date.slice(0, 7) === ym && o.status === 'Delivered'; }).length;
        var up = ks.filter(function (k) { return !P.d[k].paid && S.o.some(function (o) { return o.cid === c.id && o.date === k && o.status === 'Delivered'; }); }).length;
        var sk = (c.hol || []).filter(function (x) { return x.slice(0, 7) === ym && !S.o.some(function (o) { return o.cid === c.id && o.date === x; }); }).length;
        var line1 = [dl ? dl + ' delivered' : '', up ? '<span style="color:#A86A00">' + up + ' not paid</span>' : '', sk ? sk + ' skipped' : ''].filter(Boolean).join(' · ') || 'No meals this month yet';
        var line2 = (P.last ? 'Paid till <b>' + esc(cpD(P.last)) + '</b>' : 'Nothing paid ahead') + (due > 0 ? ' · <span class="w">' + inr(due) + ' to collect</span>' : ' · <b>All paid up</b>');
        h = h.replace(/<div class="mcsum">[\s\S]*?<\/div>/, '<div class="mcsum">' + line1 + '</div><div class="mcsum2">' + line2 + '</div>');
        var lg = [['dl pd', 'Delivered · paid'], ['dl up', 'Delivered · not paid'], ['pp', 'Paid · still to come'], ['pa', 'Part paid'], ['pl', 'Planned'], ['fu', 'Plan day'], ['sk', 'Skip day'], ['rt', 'Returned'], ['pt', 'Paid till'], ['en', 'Last day']];
        h = h.replace(/<div class="mcl">[\s\S]*?<\/div>/, '<div class="mcl">' + lg.map(function (x) { return '<span><i class="mcs ' + x[0] + '"></i>' + x[1] + '</span>'; }).join('') + '</div>');
      } catch (e) {}
      return h;
    };
    var i1 = mcInfo;
    mcInfo = function (c, k) {
      var h = i1.apply(this, arguments);
      try {
        var P = pmap(c), q = P.d[k], pc = P.pcred[k], line = '', btn = '', w = 'color:#A86A00;font-weight:700';
        var pb = function (amt) { return '<button class="s" onclick="nzPayDayOpen(\'' + k + '\',' + Math.round(amt * 100) / 100 + ')">' + ic('plus', 16) + 'Record payment</button>'; };
        if (q && q.need > 0) {
          if (q.paid) line = '<div class="mu" style="color:var(--gt,var(--pr));font-weight:700">Paid ' + inr(q.need) + '</div>';
          else { line = '<div class="mu" style="' + w + '">' + (q.part > 0 ? 'Part paid · ' + inr(q.part) + ' of ' + inr(q.need) + ' · ' + inr(q.need - q.part) + ' to pay' : 'Not paid · ' + inr(q.need)) + '</div>'; btn = pb(q.need - q.part); }
        } else if (pc) { line = '<div class="mu" style="' + w + '">Part paid in advance · ' + inr(pc.part) + ' of ' + inr(pc.need) + ' · ' + inr(pc.need - pc.part) + ' to pay</div>'; btn = pb(pc.need - pc.part); }
        else if (P.cred[k]) line = '<div class="mu" style="color:var(--gt,var(--pr));font-weight:700">Paid in advance</div>';
        if (k === P.last && P.last) line += '<div class="mu">Last day covered by what was paid.</div>';
        h = h.replace('<div class="cpa">', line + '<div class="cpa">');
        if (btn) h = h.replace(/(<div class="cpa">)/, '$1' + btn);
      } catch (e) {}
      return h;
    };
  })();
  /* ===== Customer profile: layout from the canvas design ===== */
  (function () {
    if (typeof profV !== 'function' || typeof ovV !== 'function' || typeof mcCard !== 'function') return;
    var st = document.createElement('style');
    st.textContent = 'html.crm .cpg{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;align-items:stretch}' +
      '@media (min-width:760px){html.crm .cpg{grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}html.crm .cpg>.mcc,html.crm .cpg>.rfc{grid-column:1/-1}html.crm .cpg>.nzo1{order:1}html.crm .cpg>.nzo2{order:2}html.crm .cpg>.nzo3{order:3}html.crm .cpg>.nzo4{order:4}html.crm .cpg>.nzo5{order:5}html.crm .cpg>.nzo6{order:6}html.crm .cpg>.nzo7{order:7}html.crm .cpg>.nzo8{order:8}}' +
      '@media (min-width:1000px){html.crm .cpg{grid-template-columns:repeat(3,minmax(0,1fr))}html.crm .cpg>.nzw1{order:1}html.crm .cpg>.nzw2{order:2}html.crm .cpg>.nzw3{order:3}html.crm .cpg>.nzw4{order:4}html.crm .cpg>.nzw5{order:5}html.crm .cpg>.nzw6{order:6}html.crm .cpg>.nzw7{order:7}html.crm .cpg>.nzw8{order:8}html.crm .cpg>.nzw4{grid-column:1/-1}}' +
      'html.crm .cpg>.cpc{margin:0;min-width:0;height:auto;box-sizing:border-box}' +
      'html.crm .nzph{padding:18px;margin-bottom:14px}.nzph .nzph-t{display:flex;gap:16px;align-items:center;min-width:0}' +
      '.nzph .av.big{width:72px;height:72px;font-size:28px;flex:none}.nzph .nzph-i{min-width:0;flex:1}' +
      '.nzph .nzph-n{font-size:22px;font-weight:800;line-height:1.15;word-break:break-word}.nzph .nzph-m{color:var(--mu);font-size:14px;margin-top:4px}' +
      '.nzph .nzph-c{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}' +
      '.nzpc{font-size:12px;font-weight:700;padding:4px 12px;border-radius:999px;background:var(--ac);color:var(--mu);white-space:nowrap}.nzpc.g{background:#D6EDE3;color:#065F46}.nzpc.w{background:#F6EBCC;color:#8A6100}' +
      ':root.crm[data-theme="dark"] .nzpc.g{background:#173323;color:#86D7A5}:root.crm[data-theme="dark"] .nzpc.w{background:#3A2A12;color:#F4C27A}' +
      '@media (prefers-color-scheme:dark){html.crm:not([data-theme="light"]) .nzpc.g{background:#173323;color:#86D7A5}html.crm:not([data-theme="light"]) .nzpc.w{background:#3A2A12;color:#F4C27A}}' +
      '.nzph .ca{display:flex;flex-wrap:nowrap;gap:8px;align-items:center;margin-top:16px}' +
      '.nzph .ca>button:first-child{flex:1 1 0;min-width:0;padding:0 8px;white-space:nowrap;min-height:52px;border-radius:999px;font-weight:800;justify-content:center}.nzph .ca .ib,.nzph .ca .pw>.ib{width:44px!important;min-width:44px!important;height:44px;min-height:44px;padding:0!important;margin:0!important;flex:none;border-radius:50%!important;background:var(--cd)!important;border:1.5px solid var(--bd)!important;display:inline-flex;align-items:center;justify-content:center}.nzph .ca .ib:hover{background:var(--ac)!important}@media (max-width:480px){.nzph .ca{gap:6px}.nzph .ca .ib,.nzph .ca .pw>.ib{width:40px!important;min-width:40px!important;height:40px;min-height:40px}.nzph .ca>button:first-child{font-size:14px;gap:4px;padding:0 6px}}.nzph .ca .pw{flex:none}' +
      '.nzph .ca.nzdue>button:first-child{background:#7A5600;border-color:#7A5600;color:#fff}' +
      '.nzph .ca:not(.nzdue)>button:first-child{background:#065F46;border-color:#065F46;color:#fff}' +
      '.nzph .nzph-s{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:14px;padding-top:14px;border-top:1px solid var(--bd)}.nzph .nzph-s>div{min-width:0}.nzph .nzph-s b{display:block;font-size:18px;font-weight:800;line-height:1.2}.nzph .nzph-s span{display:block;font-size:12px;color:var(--mu);margin-top:2px}' +
      'html.crm .tabs.nzpt{display:flex;flex-wrap:nowrap;gap:2px;overflow:visible;border:0;padding:6px;margin:0 0 14px;border-radius:999px;background:var(--cd);box-shadow:0 6px 18px rgba(29,42,34,.07)}' +
      'html.crm .nzpt .tab,html.crm .nzpt .pw>.tab{min-width:0;margin:0;flex:none;min-height:44px;padding:0 12px;font-size:14px;border-radius:999px;border:0;background:transparent;color:var(--mu);font-weight:700;display:inline-flex;align-items:center;gap:6px;box-shadow:none}' +
      'html.crm .nzpt .tab.on{background:linear-gradient(150deg,#022c22,#065f46);color:#fff}html.crm .nzpt .tab.on .cn{background:rgba(255,255,255,.2);color:#fff}' +
      '.nzpt .pw{position:relative;display:inline-block}.nzpt .pop{min-width:200px}' +
      '.nzmch{display:flex;flex-wrap:wrap;gap:6px;margin:2px 0 8px}';
    document.head.appendChild(st);

    var p0 = profV;
    profV = function (c) {
      var h = p0.apply(this, arguments);
      try {
        var t = document.createElement('template'); t.innerHTML = h.trim();
        var root = t.content, hd = root.firstElementChild, tabs = root.querySelector('.tabs');
        if (!hd || !tabs || !hd.querySelector('.ca')) return h;
        var s = cst(c), av = hd.querySelector('.av'), ca = hd.querySelector('.ca');
        var tg = document.createElement('div'); tg.innerHTML = (typeof cTagH === 'function' ? cTagH(c) : '');
        tg.querySelectorAll('.tag.x').forEach(function (e) { e.remove(); });
        var chips = (c.pay ? '<span class="nzpc g">' + esc(c.pay) + '</span>' : '') + (s.due > 0 ? '<span class="nzpc w">Owes ' + inr(s.due) + '</span>' : '') +
          [].map.call(tg.children, function (e) { return '<span class="nzpc ' + (/w/.test(e.className) ? 'w' : '') + '">' + e.innerHTML + '</span>'; }).join('') +
          (c.sdate ? '<span class="nzpc">Since ' + esc(new Date(c.sdate + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })) + '</span>' : '');
        var nh = document.createElement('div'); nh.className = 'card nzph';
        nh.innerHTML = '<div class="nzph-t">' + av.outerHTML + '<div class="nzph-i"><div class="nzph-n">' + esc(c.name) + '</div><div class="nzph-m">' + esc([c.num || '', c.phone || 'No phone', c.area || ''].filter(Boolean).join(' · ')) + '</div><div class="nzph-c">' + chips + '</div></div></div>';
        var mo = S.o.filter(function (o) { return o.cid === c.id; }), bl = mo.filter(function (o) { return o.status !== 'Rejected'; }).reduce(function (x, o) { return x + (Number(o.amt) || 0); }, 0);
        nh.insertAdjacentHTML('beforeend', '<div class="nzph-s"><div><b>' + mo.length + '</b><span>Total orders</span></div><div><b>' + inr(bl) + '</b><span>Total billed</span></div><div><b>' + inr(s.paid) + '</b><span>Total paid</span></div></div>');
        if (s.due > 0) ca.classList.add('nzdue');
        nh.appendChild(ca);
        hd.replaceWith(nh);
        var os = S.o.filter(function (o) { return o.cid === c.id; }).length, on = cv.tab;
        var more = [['pricing', 'Pricing'], ['addresses', 'Addresses'], ['activity', 'Timeline'], ['issues', 'Issues']];
        var go = function (k) { return "cv.tab='" + k + "';cv.ea=-1;render()"; };
        var iss = (typeof isOpenC === 'function' && isOpenC(c)) ? '<span class="cn isocn">' + isOpenC(c) + '</span>' : '';
        var inMore = more.some(function (m) { return m[0] === on; });
        var nt = document.createElement('div'); nt.className = 'tabs nzpt'; nt.setAttribute('role', 'tablist');
        nt.innerHTML = [['overview', 'Overview'], ['orders', 'Orders'], ['payments', 'Money']].map(function (m) { return '<button class="tab ' + (on === m[0] ? 'on' : '') + '" onclick="' + go(m[0]) + '">' + m[1] + (m[0] === 'orders' ? '<span class="cn">' + os + '</span>' : '') + '</button>'; }).join('') +
          '<div class="pw"><button class="tab ' + (inMore ? 'on' : '') + '" onclick="tgp(\'tm-more\')">' + (inMore ? esc((more.filter(function (m) { return m[0] === on; })[0] || ['', 'More'])[1]) : 'More') + iss + ic('chd', 16) + '</button><div class="pop pr" id="tm-more" hidden>' + more.map(function (m) { return '<button class="pi" onclick="' + go(m[0]) + '">' + m[1] + (m[0] === 'issues' ? iss : '') + '</button>'; }).join('') + '</div></div>';
        tabs.replaceWith(nt);
        return t.innerHTML;
      } catch (e) { return h; }
    };
    var o0 = ovV;
    ovV = function (c, os) {
      var h = o0.apply(this, arguments);
      try {
        var t = document.createElement('template'); t.innerHTML = h; var g = t.content.querySelector('.cpg'); if (!g) return h;
        var order = ['Plan', 'Money', 'Location', 'Meal calendar', 'Skip days', 'Food', 'Feedback', 'Referrals'];
        var rk = function (e) { var b = e.querySelector('.cph b,b,h2'), x = b ? b.textContent.trim() : ''; var i = order.findIndex(function (o) { return x.indexOf(o) === 0; }); return i < 0 ? 99 : i; };
        var wide = [0, 1, 3, 2, 4, 5, 6, 7], lap = [2, 0, 4, 3, 1, 5, 6, 7];
        [].slice.call(g.children).sort(function (a, b) { return rk(a) - rk(b); }).forEach(function (e) { e.classList.add('nzo' + (wide[rk(e)] + 1), 'nzw' + (lap[rk(e)] + 1)); g.appendChild(e); });
        return t.innerHTML;
      } catch (e) { return h; }
    };
    var m1 = mcCard;
    mcCard = function (c) {
      var h = m1.apply(this, arguments);
      try {
        return h.replace(/<div class="mcsum">([\s\S]*?)<\/div>\s*<div class="mcsum2">([\s\S]*?)<\/div>/, function (all, a, b) {
          var tx = document.createElement('div'); tx.innerHTML = a + ' · ' + b;
          var parts = tx.textContent.split(' · ').map(function (x) { return x.trim(); }).filter(Boolean);
          return '<div class="nzmch">' + parts.map(function (x) { var k = /not paid|to collect|owed/i.test(x) ? 'w' : /paid till|paid up|all paid/i.test(x) ? 'g' : ''; return '<span class="nzpc ' + k + '">' + esc(x) + '</span>'; }).join('') + '</div>';
        });
      } catch (e) { return h; }
    };
  })();

  /* ---- expense split: pick several categories, give each its own amount, save as one card ---- */
  (function () {
    if (typeof MC === 'undefined' || typeof entryUI !== 'function' || typeof openEntry !== 'function') return;
    var oi = MC.Expense.indexOf('Other expense'); if (MC.Expense.indexOf('Miscellaneous') < 0) MC.Expense.splice(oi < 0 ? MC.Expense.length : oi, 0, 'Miscellaneous');
    try { CI.Miscellaneous = 'more'; } catch (e) { }
    var fresh = true;
    function gid(x) { var m = String((x && x.cat) || '').match(/\[grp:([a-z0-9]+)\]/); return m ? m[1] : ''; }
    function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    var st = document.createElement('style');
    st.textContent = '#esb{margin:12px 0 0;padding:12px;border:1px solid var(--bd);border-radius:14px;background:var(--ac)}#esb .esr{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px}#esb .esr input{width:110px;text-align:right}#esb b{font-weight:700}#espn{margin-top:10px;font-size:13px;font-weight:600}#espn.ok{color:#065F46}#espn.no{color:#8A6100}';
    document.head.appendChild(st);
    var _er = eRead;
    eRead = function () { _er.apply(this, arguments); if (ef && ef.ks) { ef.sp = ef.sp || {}; ef.ks.forEach(function (c, i) { var e = document.getElementById('esp' + i); if (e) ef.sp[c] = e.value; }); } };
    window.nzSpN = function () {
      var t = num((document.getElementById('ea') || {}).value), el = document.getElementById('espn'); if (!el || !ef || !ef.ks) return;
      var sum = 0; ef.ks.forEach(function (c, i) { var e = document.getElementById('esp' + i); sum += e ? num(e.value) : 0; });
      var d = Math.round((t - sum) * 100) / 100;
      if (!(t > 0)) { el.className = 'no'; el.textContent = 'Enter the total amount above first.'; }
      else if (Math.abs(d) < 0.01) { el.className = 'ok'; el.textContent = inr(sum) + ' of ' + inr(t) + ' split. Nothing left.'; }
      else if (d > 0) { el.className = 'no'; el.textContent = inr(sum) + ' of ' + inr(t) + ' split. ' + inr(d) + ' left.'; }
      else { el.className = 'no'; el.textContent = inr(sum) + ' of ' + inr(t) + ' split. ' + inr(-d) + ' too much.'; }
    };
    function decorate() {
      var m = document.getElementById('md'); if (!m) return;
      var btns = [].slice.call(m.querySelectorAll('button.ch2')).filter(function (b) { return /^eCat\(/.test(b.getAttribute('onclick') || ''); });
      if (!btns.length) return;
      btns.forEach(function (b) { var c = ((b.getAttribute('onclick') || '').match(/eCat\('([^']+)'\)/) || [])[1]; var on = ef.ks.indexOf(c) >= 0; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
      var lab = m.querySelector('label:not([for])'); if (lab && /^Category/.test(lab.textContent)) lab.textContent = 'Category (pick one or more)';
      var ea = document.getElementById('ea'); if (ea) ea.addEventListener('input', window.nzSpN);
      if (ef.ks.length < 2) return;
      var blk = document.createElement('div'); blk.id = 'esb';
      blk.innerHTML = '<b>Split the amount</b><div class="mu" style="font-size:12px;margin-top:2px">Enter how much went to each one.</div>' +
        ef.ks.map(function (c, i) { return '<div class="esr"><label for="esp' + i + '" style="margin:0">' + esc(c) + '</label><input id="esp' + i + '" type="number" inputmode="decimal" min="0" placeholder="0" value="' + esc(String((ef.sp && ef.sp[c]) || '')) + '" oninput="nzSpN()"></div>'; }).join('') + '<div id="espn"></div>';
      btns[0].parentElement.insertAdjacentElement('afterend', blk); window.nzSpN();
    }
    var _eu = entryUI;
    entryUI = function () {
      _eu.apply(this, arguments);
      try {
        if (!ef || ef.t !== 'Expense' || (me && !ef.grp)) return;
        if (fresh || !ef.ks) { ef.ks = [ef.k]; ef.sp = {}; }
        fresh = false; decorate();
      } catch (e) { }
    };
    var _ec = eCat;
    eCat = function (c) {
      if (!ef || ef.t !== 'Expense' || (me && !ef.grp)) return _ec.apply(this, arguments);
      eRead(); var ks = ef.ks || [ef.k], i = ks.indexOf(c);
      if (!ef.tch) { /* first tap replaces the starting category */ } else if (i >= 0) { if (ks.length > 1) ks.splice(i, 1); } else ks.push(c);
      if (!ef.tch) { ks = [c]; ef.tch = true; } 
      ef.ks = ks; ef.k = ks[0]; entryUI();
    };
    var _sw = eSw;
    eSw = function () { if (ef && ef.grp) return; fresh = true; return _sw.apply(this, arguments); };
    var _oe = openEntry;
    openEntry = function (type, eid, dup) {
      var e = eid && S.t.find(function (x) { return x.id === eid; }), g = e ? gid(e) : '';
      fresh = true;
      if (!g) return _oe.apply(this, arguments);
      var mem = S.t.filter(function (x) { return gid(x) === g; });
      _oe.apply(this, arguments);
      ef.a = Math.round(mem.reduce(function (a, x) { return a + num(x.amt); }, 0) * 100) / 100; ef.ks = mem.map(function (x) { return x.k; }); ef.sp = {};
      mem.forEach(function (x) { ef.sp[x.k] = x.amt; }); ef.grp = dup ? '' : g; ef.tch = true; ef.gm = mem.map(function (x) { return x.id; }); fresh = false; entryUI();
    };
    var _es = eSave;
    eSave = function () {
      if (!ef || ef.t !== 'Expense' || !ef.ks || ef.ks.length < 2 || (me && !ef.grp)) return _es.apply(this, arguments);
      eRead();
      var a = num(ef.a); if (!(a > 0)) return err('Enter an amount above 0.');
      var parts = [], sum = 0, i;
      for (i = 0; i < ef.ks.length; i++) { var v = num(ef.sp && ef.sp[ef.ks[i]]); if (!(v > 0)) return err('Enter an amount for ' + ef.ks[i] + '.'); parts.push([ef.ks[i], Math.round(v * 100) / 100]); sum += v; }
      if (Math.abs(sum - a) > 0.01) return err('The split adds up to ' + inr(sum) + ', not ' + inr(a) + '.');
      if (ef.ks.indexOf('Other expense') >= 0 && !ef.n) return err('Enter a description.');
      var g = ef.grp || uid().replace(/[^a-z0-9]/gi, '').slice(0, 10).toLowerCase(), d = ef.d || today(), gm = ef.gm || [];
      var recs = parts.map(function (x) { var k = x[0]; return { id: uid(), type: 'Expense', cat: (k.indexOf('Other') === 0 ? ef.n : k + (ef.n ? ' · ' + ef.n : '')) + ' [grp:' + g + ']', k: k, n: ef.n, meth: ef.m, amt: x[1], date: d }; });
      closeMd();
      var go = function () { if (gm.length) S.t = S.t.filter(function (x) { return gm.indexOf(x.id) < 0; }); recs.slice().reverse().forEach(function (r) { S.t.unshift(r); }); };
      if (me) { me = ''; act('Entry updated', go); } else { go(); save(); render(); }
    };
    var _dm = delM;
    delM = function (id) {
      var x = S.t.find(function (t) { return t.id === id; }), g = gid(x);
      if (!g) return _dm.apply(this, arguments);
      act('Entry deleted', function () { S.t = S.t.filter(function (t) { return gid(t) !== g; }); });
    };
    if (typeof finBody === 'function') {
      var _fb = finBody;
      finBody = function () {
        var real = S.t, seen = {}, out = [];
        real.forEach(function (x) {
          var g = gid(x); if (!g) { out.push(x); return; }
          if (seen[g]) return; seen[g] = 1;
          var mem = real.filter(function (y) { return gid(y) === g; });
          if (mem.length < 2) { out.push(x); return; }
          var tot = Math.round(mem.reduce(function (a, y) { return a + num(y.amt); }, 0) * 100) / 100, note = (mem[0].n || '');
          out.push(Object.assign({}, x, { k: mem.map(function (y) { return y.k; }).join(', '), n: mem.map(function (y) { return y.k + ' ' + inr(y.amt); }).join(' · ') + (note ? ' · ' + note : ''), amt: tot }));
        });
        S.t = out;
        try { return _fb.apply(this, arguments); } finally { S.t = real; }
      };
    }
  })();

  /* ---- empty CRM: layouts that suit a page with no data yet ---- */
  (function () {
    var st = document.createElement('style');
    st.textContent = '@media (min-width:560px){.nzd:not(.nzd-full){max-width:none}}' +
      '.dvw.nznor .dvhr .ib[title="Message riders"]{display:none}.dvw.nznor .dvhr .ib[title="Delivery team"]{display:none}' +
      '@media (min-width:640px){.nzdg.e{grid-template-columns:minmax(0,1fr)}.nzdg.e>.nzdc:empty{display:none}.nzdg.e>.nzdc{max-width:none;margin:0;width:100%}}' +
      '.nzde .s{background:var(--cd);color:var(--tx);border:1.5px solid var(--bd)}' +
      '.ordx.nzoe .ordxr>.pw{display:none}@media (max-width:1099px){.ordx.nzoe .ordxr{width:100%}.ordx.nzoe .ordxr>button{width:100%;justify-content:center}}.nzde .mu{max-width:none}.ordx.nzoe .ordxs{display:none}.ordx.nzoe .ordxg{grid-template-columns:minmax(0,1fr)}.ordx.nzoe .ordxg>div{width:100%}' +
      '.ordxc .sw input{height:48px;min-height:48px;box-sizing:border-box}';
    document.head.appendChild(st);
  })();
  /* ===== Settings: sections (list on the left on tablet and laptop, full pages on phone) ===== */
  (function () {
    if (typeof settingsV !== 'function' || typeof go !== 'function' || typeof render !== 'function') return;
    var SECS = [
      ['biz', 'Business', 'Name, phone, UPI ID, goal and address', ['Business details']],
      ['menu', 'Menu and team', 'Meals, drinks, riders and weekly menu', ['Menu and delivery team']],
      ['msg', 'Messages', 'WhatsApp messages sent to customers', ['WhatsApp messages']],
      ['bell', 'Notifications', 'Alerts and reminder times', ['Phone notifications']],
      ['data', 'Data and backup', 'Excel import, backup and restore', ['Import from Excel', 'Backup as text']],
      ['acct', 'Account', 'Password, log out, day and night mode', ['Admin account', 'Day and night mode']]
    ];
    var IC = {
      biz: '<path d="M4 9l1-4h14l1 4"/><path d="M5 9v10h14V9"/><path d="M10 19v-5h4v5"/>',
      menu: '<path d="M5 19c0-8 5-14 14-14 0 9-6 14-14 14z"/><path d="M5 19l8-8"/>',
      msg: '<path d="M4 5h16v11H9l-5 4z"/>',
      bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15z"/><path d="M10 21h4"/>',
      data: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3 3 7 3s7-1.3 7-3V6"/><path d="M5 12c0 1.7 3 3 7 3s7-1.3 7-3"/>',
      acct: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.6 3-6 7-6s7 2.4 7 6"/>'
    };
    function sv(k, n) { return '<svg width="' + n + '" height="' + n + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IC[k] + '</svg>'; }
    var CH = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
    var BK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>';
    var st = document.createElement('style');
    st.textContent =
      '.nzq{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;align-items:start}' +
      '.nzq .nzql{background:var(--cd,#fff);border:1px solid var(--bd);border-radius:20px;padding:6px 14px}' +
      '.nzq .nzqi{display:flex;align-items:center;gap:12px;width:100%;min-height:64px;padding:8px 0;border:0;border-bottom:1px solid var(--bd);background:none;color:var(--tx);font:inherit;text-align:left;cursor:pointer;border-radius:0}' +
      '.nzq .nzqi:last-child{border-bottom:0}' +
      '.nzq .nzqi .nzqc{width:40px;height:40px;border-radius:50%;background:var(--ac);color:var(--pr);display:flex;align-items:center;justify-content:center;flex:none}' +
      '.nzq .nzqi .nzqt{flex:1;min-width:0}.nzq .nzqi .nzqt b{display:block;font-size:16px}.nzq .nzqi .nzqt span{display:block;font-size:13px;color:var(--mu,#56645b);overflow-wrap:anywhere}' +
      '.nzq .nzqi>svg{color:var(--mu,#56645b);flex:none}' +
      '.nzq .nzqp{min-width:0}.nzq .nzqp .nzqh{display:flex;align-items:center;gap:8px;margin:0 0 12px}.nzq .nzqp .nzqh h2{margin:0;font-size:20px;text-transform:none;letter-spacing:0;color:var(--tx)}' +
      '.nzq .nzqb{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:50%;border:1px solid var(--bd);background:var(--cd,#fff);color:var(--tx);cursor:pointer;padding:0;flex:none}' +
      '.nzq .nzqp .card{margin:0 0 14px}' +
      '@media (max-width:699px){.nzq:not(.open) .nzqp{display:none}.nzq.open .nzql{display:none}}' +
      '@media (min-width:700px){.nzq{grid-template-columns:minmax(240px,300px) minmax(0,1fr);gap:20px}.nzq .nzqb{display:none}.nzq .nzqp .nzqh{display:none}.nzq .nzqi .nzqc{width:24px;height:24px;background:none;border-radius:0;color:var(--tx)}.nzq .nzqi.on .nzqc{color:var(--pr)}.nzq .nzql{position:sticky;top:16px}' +
      '.nzq .nzqi{padding:8px 10px;border:0;border-radius:14px;min-height:56px}.nzq .nzqi>svg{display:none}.nzq .nzqi.on{background:var(--ac)}.nzq .nzqi.on .nzqt b{color:var(--pr)}.nzq .nzqi .nzqt span{display:none}.nzq .nzql{padding:8px}}';
    document.head.appendChild(st);
    window.nzSetGo = function (k) { window.nzSet = k; render(); window.scrollTo(0, 0); };
    var og = go;
    go = function (t) { if (t === 'settings') window.nzSet = null; return og.apply(this, arguments); };
    var o0 = settingsV;
    settingsV = function () {
      var h = o0.apply(this, arguments);
      try {
        if (h.indexOf('class="setg"') < 0) return h;
        var d = document.createElement('div'); d.innerHTML = h;
        var cards = [].slice.call(d.querySelectorAll('.setg .card'));
        var used = {}, cur = window.nzSet || 'biz', list = '', body = '', sec;
        function head(c) { var b = c.querySelector('b'); return b ? b.textContent.trim() : ''; }
        SECS.forEach(function (s) {
          list += '<button class="nzqi' + (s[0] === cur ? ' on' : '') + '" onclick="nzSetGo(\'' + s[0] + '\')"><span class="nzqc">' + sv(s[0], 20) + '</span><span class="nzqt"><b>' + s[1] + '</b><span>' + s[2] + '</span></span>' + CH + '</button>';
          if (s[0] === cur) sec = s;
        });
        var inner = '';
        cards.forEach(function (c, i) { if (sec[3].indexOf(head(c)) >= 0) { inner += c.outerHTML; used[i] = 1; } });
        if (cur === 'data') cards.forEach(function (c, i) { var t = head(c); if (!used[i] && SECS.every(function (s) { return s[3].indexOf(t) < 0; })) { inner += c.outerHTML; used[i] = 1; } });
        var ph = d.querySelector('.ph');
        return (ph ? ph.outerHTML : '<h1>Settings</h1>') +
          '<div class="nzq' + (window.nzSet ? ' open' : '') + '"><div class="nzql">' + list + '</div><div class="nzqp"><div class="nzqh"><button class="nzqb" aria-label="Back to Settings" onclick="nzSetGo(null)">' + BK + '</button><h2>' + sec[1] + '</h2></div>' + inner + '</div></div>';
      } catch (e) { return h; }
    };
  })();
  /* ===== Issues page: summary tiles, Open / Solved / All tabs, tagged cards, complimentary gift wording ===== */
  (function () {
    if (typeof issuesV !== 'function' || typeof IS === 'undefined') return;
    var st = document.createElement('style');
    st.textContent =
      '.nzis-t{display:flex;gap:10px;margin:0 0 14px}' +
      '.nzis-t>div{flex:1;min-width:0;border-radius:18px;padding:14px 16px}' +
      '.nzis-t b{display:block;font-size:28px;line-height:1;font-weight:800}' +
      '.nzis-t span{display:block;font-size:13px;margin-top:6px;color:var(--tx)}' +
      '.nzis-t .o{background:#FBF1D2}.nzis-t .o b{color:#7a5600}.nzis-t .s{background:#DDF3E6}.nzis-t .s b{color:#03382b}' +
      '.nzis-b{display:flex;gap:6px;padding:4px;background:var(--ac);border-radius:999px;align-self:flex-start;max-width:100%;width:max-content;margin:0 0 14px}' +
      '.nzis-b button{min-height:40px;padding:0 14px;border-radius:999px;border:0;background:none;color:var(--mu);font:inherit;font-weight:700;display:inline-flex;align-items:center;gap:8px;cursor:pointer;box-shadow:none}' +
      '.nzis-b button.on{background:var(--cd,#fff);color:var(--tx);box-shadow:0 2px 8px rgba(29,42,34,.1)}' +
      '.nzis-b button i{font-style:normal;font-size:12px;border-radius:999px;padding:1px 8px;background:var(--bd);color:var(--tx)}' +
      '.nzis-b button.on i{background:var(--ac);color:var(--pr)}' +
      '.isw .isc .isi{width:40px;height:40px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;flex:none}' +
      '.isw .isc.k-pb .isi{background:#FBF1D2;color:#7a5600}.isw .isc.k-ok .isi{background:#DDF3E6;color:var(--pr)}' +
      '.isw .isc .nzis-g{font-size:12px;font-weight:700;padding:3px 10px;border-radius:999px;background:var(--ac);color:var(--tx);white-space:nowrap}' +
      '.isw .isc .nzis-g.r{background:#E3EFFB;color:#1a4a7a}' +
      '.isw .isc .isp{display:none}' +
      'html.crm[data-theme="dark"] .nzis-t .o{background:#3a2f12}html.crm[data-theme="dark"] .nzis-t .o b{color:#f0c96a}html.crm[data-theme="dark"] .nzis-t .s{background:#12352a}html.crm[data-theme="dark"] .nzis-t .s b{color:#8be0b5}html.crm[data-theme="dark"] .isw .isc.k-pb .isi{background:#3a2f12;color:#f0c96a}html.crm[data-theme="dark"] .isw .isc.k-ok .isi{background:#12352a;color:#8be0b5}html.crm[data-theme="dark"] .isw .isc .nzis-g.r{background:#1b3550;color:#a9d0f5}' +
      '@media (prefers-color-scheme:dark){html.crm:not([data-theme="light"]) .nzis-t .o{background:#3a2f12}html.crm:not([data-theme="light"]) .nzis-t .o b{color:#f0c96a}html.crm:not([data-theme="light"]) .nzis-t .s{background:#12352a}html.crm:not([data-theme="light"]) .nzis-t .s b{color:#8be0b5}html.crm:not([data-theme="light"]) .isw .isc.k-pb .isi{background:#3a2f12;color:#f0c96a}html.crm:not([data-theme="light"]) .isw .isc.k-ok .isi{background:#12352a;color:#8be0b5}html.crm:not([data-theme="light"]) .isw .isc .nzis-g.r{background:#1b3550;color:#a9d0f5}}';
    document.head.appendChild(st);
    var oi = issuesV;
    issuesV = function () {
      var h = oi.apply(this, arguments);
      try {
        var d = document.createElement('div'); d.innerHTML = h;
        var hd = d.querySelector('.dvh'); if (!hd) return h;
        var week = Date.now() - 7 * 864e5, open = 0, sol = 0;
        IS.forEach(function (i) { if (i.st === 'Open') open++; else if (i.sat && new Date(i.sat).getTime() >= week) sol++; });
        var f = (window.ISV && ISV.f) || 'open', n = { open: 0, solved: 0, all: IS.length };
        IS.forEach(function (i) { if (i.st === 'Open') n.open++; else n.solved++; });
        var tabs = '<div class="nzis-b" role="tablist">' + [['open', 'Open'], ['solved', 'Solved'], ['all', 'All']].map(function (t) {
          return '<button role="tab" aria-selected="' + (f === t[0]) + '" class="' + (f === t[0] ? 'on' : '') + '" onclick="ISV.f=\'' + t[0] + '\';render()">' + t[1] + '<i>' + n[t[0]] + '</i></button>';
        }).join('') + '</div>';
        var tiles = '<div class="nzis-t"><div class="o"><b>' + open + '</b><span>Open now</span></div><div class="s"><b>' + sol + '</b><span>Solved this week</span></div></div>';
        var pw = d.querySelector('.nzrf'); if (pw) pw.parentNode.removeChild(pw);
        var oldChs = d.querySelector('.chs'); if (oldChs) oldChs.parentNode.removeChild(oldChs);
        hd.insertAdjacentHTML('afterend', tiles + tabs);
        [].forEach.call(d.querySelectorAll('.isc'), function (c) {
          var m = c.querySelector('.ism'), hh = c.querySelector('.ish');
          if (m && hh) { var r = /^Reported by/.test(m.textContent.trim()); hh.insertAdjacentHTML('beforeend', '<span class="nzis-g' + (r ? ' r' : '') + '">' + (r ? 'Rider report' : 'Office') + '</span>'); }
        });
        [].forEach.call(d.querySelectorAll('.isr b'), function (b) { b.textContent = b.textContent.replace(/free (days?)\b/, 'complimentary $1'); });
        return d.innerHTML;
      } catch (e) { return h; }
    };
    if (typeof solveIssue === 'function') {
      var os = solveIssue;
      solveIssue = function () {
        var r = os.apply(this, arguments);
        try {
          var m = document.getElementById('md');
          if (m) m.innerHTML = m.innerHTML
            .replace('Give free extra days on the plan?', 'Add a complimentary gift?')
            .replace(/>No<\/button>/, '>Nothing</button>')
            .replace('Free days are only for prepaid plans.', 'Complimentary gifts are only for prepaid plans.')
            .replace('so free days can’t be added here.', 'so complimentary days can’t be added here.');
        } catch (e) {}
        return r;
      };
    }
  })();
  /* ===== Toast and Undo: dark pill, green-tinted Undo button, thin timer bar ===== */
  (function () {
    var st = document.createElement('style');
    st.textContent =
      '.crm .toast{background:#14231c;color:#fff;border:1px solid rgba(255,255,255,.08);padding:8px 8px 8px 20px;gap:14px;box-shadow:0 14px 36px rgba(20,35,28,.32);font-weight:600}' +
      'html.crm[data-theme="dark"] .toast{background:#1d3128;border-color:#2d4a3b}' +
      '@media (prefers-color-scheme:dark){html.crm:not([data-theme="light"]) .toast{background:#1d3128;border-color:#2d4a3b}}' +
      '.crm .toast button{display:inline-flex;align-items:center;gap:0!important;column-gap:0!important;min-height:40px;padding:0 16px;border-radius:999px;background:#d6ede3;color:#03382b;text-decoration:none;font-weight:800;border:0;white-space:nowrap}' +
      '.crm .toast button span{display:inline;margin:0;padding:0;font-variant-numeric:tabular-nums}' +
            '.crm .toast .tbar{height:3px;background:#8be0b5;opacity:.9}.crm .toast{z-index:60}@media (max-width:559px){.crm .toast{bottom:calc(168px + env(safe-area-inset-bottom,0px));max-width:calc(100vw - 28px);width:max-content;white-space:normal;overflow-wrap:anywhere;border-radius:20px;font-size:14px;line-height:1.35}}';
    document.head.appendChild(st);
  })();
  /* ===== Stat cards: no coloured top stroke on any page, only a featured card keeps its colour ===== */
  (function () {
    var st = document.createElement('style');
    st.textContent = 'html.crm .stat.t1,html.crm .stat.t2,html.crm .stat.t3,html.crm .stat.t4{box-shadow:var(--shc)}' +
      'html.crm .nzrp .stat{border-color:transparent;box-shadow:none}html.crm .nzrp .stat.t3{background:#D6EDE3}html.crm .nzrp .stat.t4{background:#E3EFFB}html.crm .nzrp .stat.t2{background:#FBF1D2}html.crm .nzrp .stat.t1{background:#EEE6F5}' +
      'html.crm[data-theme="dark"] .nzrp .stat.t3{background:#12352a}html.crm[data-theme="dark"] .nzrp .stat.t4{background:#1b3550}html.crm[data-theme="dark"] .nzrp .stat.t2{background:#3a2f12}html.crm[data-theme="dark"] .nzrp .stat.t1{background:#2f2545}' +
      '@media (prefers-color-scheme:dark){html.crm:not([data-theme="light"]) .nzrp .stat.t3{background:#12352a}html.crm:not([data-theme="light"]) .nzrp .stat.t4{background:#1b3550}html.crm:not([data-theme="light"]) .nzrp .stat.t2{background:#3a2f12}html.crm:not([data-theme="light"]) .nzrp .stat.t1{background:#2f2545}}';
    document.head.appendChild(st);
  })();
  /* ===== Reports chart: rounded gradient bars, light grid lines, dashed striped bar for the period still in progress ===== */
  (function () {
    if (typeof trend !== 'function') return;
    trend = function (k, L) {
      var b = rgB(k), ds = S.t.map(function (x) { return x.date; }).concat(S.o.map(function (o) { return o.date; })).sort(), T = today();
      var s = b && b[0] !== '0000-01-01' ? b[0] : (ds[0] || T), e = b && b[1] !== '9999-12-31' ? b[1] : T;
      if (e < s) e = s;
      var n = Math.round((new Date(e + 'T00:00:00') - new Date(s + 'T00:00:00')) / 864e5) + 1, u = n <= 31 ? 'd' : n <= 180 ? 'w' : 'm';
      var mon = function (d) { return addDay(d, -((new Date(d + 'T00:00:00').getDay() + 6) % 7)); };
      var key = function (d) { return u === 'd' ? d : u === 'w' ? mon(d) : d.slice(0, 7); };
      var keys = [], seen = {}, cur = s;
      while (cur <= e) { var kk = key(cur); if (!seen[kk]) { seen[kk] = 1; keys.push(kk); } cur = addDay(cur, 1); }
      var m = {};
      keys.forEach(function (kk) { m[kk] = { i: 0, e: 0 }; });
      L.forEach(function (x) { var kk = key(x.date); if (m[kk]) { if (x.type === 'Income') m[kk].i += x.amt; else m[kk].e += x.amt; } });
      var lab = function (kk) { return u === 'd' ? (n <= 7 ? new Date(kk + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short' }) : kk.slice(8)) : u === 'w' ? fs(kk) : new Date(kk + '-01T00:00:00').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }); };
      var mx = Math.max.apply(null, [1].concat(keys.map(function (kk) { return Math.max(m[kk].i, m[kk].e); })));
      if (!L.length) return '<div class="mu" style="padding:20px 0">No income or expenses in this period.</div>';
      var nowK = key(T), hasNow = keys.length > 1 && keys.indexOf(nowK) > -1;
      var size = keys.length <= 7 ? 'nzc-l' : keys.length <= 16 ? 'nzc-m' : 'nzc-s';
      var H = 132;
      return '<div class="rch nzcb ' + size + '">' + keys.map(function (kk) {
        var v = m[kk], now = hasNow && kk === nowK;
        return '<div class="rb' + (now ? ' nzc-now' : '') + '" title="' + lab(kk) + ': income ' + inr(v.i) + ', expenses ' + inr(v.e) + (now ? ' (still in progress)' : '') + '">' +
          '<div class="rbs"><i class="ri" style="height:' + (v.i ? Math.max(14, v.i / mx * H) : 0) + 'px"></i><i class="re" style="height:' + (v.e ? Math.max(14, v.e / mx * H) : 0) + 'px"></i></div><span>' + lab(kk) + '</span></div>';
      }).join('') + '</div>' + (hasNow ? '<div class="nzc-note"><i></i>Dashed bar: this ' + (u === 'd' ? 'day' : u === 'w' ? 'week' : 'month') + ' is still in progress</div>' : '');
    };
    var st = document.createElement('style');
    st.textContent =
      'html.crm .rch.nzcb{gap:0;padding:0 0 2px;min-height:0;align-items:flex-start}' +
      'html.crm .nzcb .rb{flex:1 0 auto;min-width:0;gap:8px;align-items:stretch}' +
      'html.crm .nzcb .rbs{height:132px;justify-content:center;gap:4px;padding:0 6px;box-sizing:content-box;border-bottom:1px solid var(--bd);background:linear-gradient(var(--bd) 1px,transparent 1px) 0 0/100% 33px repeat-y;opacity:1}' +
      'html.crm .nzcb .rb span{text-align:center}' +
      'html.crm .nzcb .ri,html.crm .nzcb .re{border-radius:999px;box-sizing:border-box;opacity:1;width:var(--nzw,10px)}' +
      'html.crm .nzcb.nzc-l{--nzw:22px}html.crm .nzcb.nzc-m{--nzw:13px}html.crm .nzcb.nzc-s{--nzw:8px}html.crm .nzcb.nzc-s .rbs{gap:2px;padding:0 3px}html.crm .nzcb.nzc-s .rb{min-width:22px}' +
      '@media (max-width:520px){html.crm .nzcb.nzc-l{--nzw:15px}html.crm .nzcb.nzc-l .rbs{gap:3px;padding:0 3px}html.crm .nzcb.nzc-l .rb{min-width:0}html.crm .nzcb.nzc-m{--nzw:9px}html.crm .nzcb.nzc-m .rbs{gap:2px;padding:0 2px}html.crm .nzcb.nzc-m .rb{min-width:0}}' +
      'html.crm .nzcb.nzc-m .rb{min-width:34px}html.crm .nzcb.nzc-l .rb{min-width:44px}' +
      'html.crm .nzcb .ri{background:linear-gradient(180deg,#03382B 0%,#05523B 55%,#A5D2BC 100%)}' +
      'html.crm .nzcb .re{background:linear-gradient(180deg,#7A4B08 0%,#C88A1C 55%,#F2DCA5 100%)}' +
      'html.crm .nzcb .nzc-now .ri{background:repeating-linear-gradient(135deg,rgba(5,82,59,.22) 0 5px,rgba(5,82,59,.07) 5px 10px);border:1.5px dashed #05523B}' +
      'html.crm .nzcb .nzc-now .re{background:repeating-linear-gradient(135deg,rgba(200,138,28,.28) 0 5px,rgba(200,138,28,.08) 5px 10px);border:1.5px dashed #B07A18}' +
      '.nzc-note{display:flex;align-items:center;gap:8px;margin-top:10px;font-size:12px;color:var(--mu)}.nzc-note i{width:18px;height:12px;border-radius:999px;border:1.5px dashed #05523B;background:repeating-linear-gradient(135deg,rgba(5,82,59,.22) 0 4px,rgba(5,82,59,.07) 4px 8px)}' +
      'html.crm .nzrb .card>.mu:first-child .sw2:nth-of-type(1){background:linear-gradient(180deg,#03382B,#A5D2BC)!important}' +
      'html.crm .nzrb .card>.mu:first-child .sw2:nth-of-type(2){background:linear-gradient(180deg,#7A4B08,#F2DCA5)!important;opacity:1!important}' +
      'html.crm[data-theme="dark"] .nzcb .ri{background:linear-gradient(180deg,#3BB284 0%,#2A8A66 50%,#1A4A39 100%)}' +
      'html.crm[data-theme="dark"] .nzcb .re{background:linear-gradient(180deg,#E8AE48 0%,#B98228 50%,#4A3714 100%)}' +
      'html.crm[data-theme="dark"] .nzcb .nzc-now .ri{background:repeating-linear-gradient(135deg,rgba(59,178,132,.3) 0 5px,rgba(59,178,132,.1) 5px 10px);border-color:#3BB284}' +
      'html.crm[data-theme="dark"] .nzcb .nzc-now .re{background:repeating-linear-gradient(135deg,rgba(232,174,72,.3) 0 5px,rgba(232,174,72,.1) 5px 10px);border-color:#E8AE48}' +
      'html.crm[data-theme="dark"] .nzc-note i{border-color:#3BB284}' +
      'html.crm[data-theme="dark"] .nzrb .card>.mu:first-child .sw2:nth-of-type(1){background:linear-gradient(180deg,#3BB284,#1A4A39)!important}html.crm[data-theme="dark"] .nzrb .card>.mu:first-child .sw2:nth-of-type(2){background:linear-gradient(180deg,#E8AE48,#4A3714)!important}' +
      '@media (prefers-color-scheme:dark){html.crm:not([data-theme="light"]) .nzcb .ri{background:linear-gradient(180deg,#3BB284 0%,#2A8A66 50%,#1A4A39 100%)}html.crm:not([data-theme="light"]) .nzcb .re{background:linear-gradient(180deg,#E8AE48 0%,#B98228 50%,#4A3714 100%)}' +
      'html.crm:not([data-theme="light"]) .nzcb .nzc-now .ri{background:repeating-linear-gradient(135deg,rgba(59,178,132,.3) 0 5px,rgba(59,178,132,.1) 5px 10px);border-color:#3BB284}html.crm:not([data-theme="light"]) .nzcb .nzc-now .re{background:repeating-linear-gradient(135deg,rgba(232,174,72,.3) 0 5px,rgba(232,174,72,.1) 5px 10px);border-color:#E8AE48}' +
      'html.crm:not([data-theme="light"]) .nzrb .card>.mu:first-child .sw2:nth-of-type(1){background:linear-gradient(180deg,#3BB284,#1A4A39)!important}html.crm:not([data-theme="light"]) .nzrb .card>.mu:first-child .sw2:nth-of-type(2){background:linear-gradient(180deg,#E8AE48,#4A3714)!important}}';
    document.head.appendChild(st);
  })();
  /* ===== Minimal motion: page change, chart bars, dialogs, menus, press feedback, sync bar. All off when the device asks for reduced motion ===== */
  (function () {
    var css = '@media (prefers-reduced-motion:no-preference){' +
      '@keyframes nzin{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}' +
      '@keyframes nzfade{from{opacity:0}to{opacity:1}}' +
      '@keyframes nzpop{from{opacity:0;transform:translateY(14px) scale(.985)}to{opacity:1;transform:none}}' +
      '@keyframes nzmenu{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}' +
      '@keyframes nzgrow{from{transform:scaleY(.04);opacity:.4}to{transform:none;opacity:1}}' +
      '@keyframes nzslide{0%{left:-35%}100%{left:100%}}' +
      '#app.nzmv>*{animation:nzin .26s cubic-bezier(.2,.7,.2,1) backwards}' +
      '#app.nzmv>*:nth-child(2){animation-delay:.04s}#app.nzmv>*:nth-child(3){animation-delay:.08s}#app.nzmv>*:nth-child(4){animation-delay:.12s}#app.nzmv>*:nth-child(5){animation-delay:.16s}#app.nzmv>*:nth-child(n+6){animation-delay:.2s}' +
      '#app.nzmv .nzcb .ri,#app.nzmv .nzcb .re{transform-origin:50% 100%;animation:nzgrow .55s cubic-bezier(.2,.7,.2,1) backwards}' +
      '#app.nzmv .nzcb .rb:nth-child(1) i{animation-delay:0.13s}#app.nzmv .nzcb .rb:nth-child(2) i{animation-delay:0.18s}#app.nzmv .nzcb .rb:nth-child(3) i{animation-delay:0.23s}#app.nzmv .nzcb .rb:nth-child(4) i{animation-delay:0.28s}#app.nzmv .nzcb .rb:nth-child(5) i{animation-delay:0.33s}#app.nzmv .nzcb .rb:nth-child(6) i{animation-delay:0.38s}#app.nzmv .nzcb .rb:nth-child(7) i{animation-delay:0.43s}#app.nzmv .nzcb .rb:nth-child(8) i{animation-delay:0.48s}#app.nzmv .nzcb .rb:nth-child(9) i{animation-delay:0.53s}#app.nzmv .nzcb .rb:nth-child(10) i{animation-delay:0.58s}#app.nzmv .nzcb .rb:nth-child(11) i{animation-delay:0.63s}#app.nzmv .nzcb .rb:nth-child(12) i{animation-delay:0.68s}' +
      '.mdb:not([hidden]){animation:nzfade .18s ease}.mdb:not([hidden])>*{animation:nzpop .24s cubic-bezier(.2,.8,.2,1)}' +
      '.pop:not([hidden]){animation:nzmenu .15s ease-out}' +
      'html.crm button:not(:disabled):active,html.crm .btn:active{transform:scale(.97)}' +
      '#nzsyb i{animation:nzslide 1s ease-in-out infinite}' +
      '}' +
      '#nzsyb{position:fixed;left:0;right:0;top:0;height:2px;z-index:9999;overflow:hidden;opacity:0;transition:opacity .25s;pointer-events:none}html.nz-sync #nzsyb{opacity:1}' +
      '#nzsyb i{position:absolute;top:0;bottom:0;left:-35%;width:35%;background:linear-gradient(90deg,transparent,#2a8a66,transparent)}';
    var st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);

    // one soft fade-and-rise each time you open a page or switch a Reports view or Settings section
    var last = '';
    if (typeof render === 'function') {
      var oR = render;
      render = function () {
        var k = (typeof tab !== 'undefined' ? tab : '') + '|' + (typeof rtab !== 'undefined' ? rtab : '') + '|' + (window.nzSet || '');
        var changed = k !== last; last = k;
        var r = oR.apply(this, arguments);
        if (changed) { var a = document.getElementById('app'); if (a) { a.classList.remove('nzmv'); void a.offsetWidth; a.classList.add('nzmv'); } }
        return r;
      };
    }

    // thin green line at the top while data is being saved or loaded
    var bar = document.createElement('div');
    bar.id = 'nzsyb'; bar.setAttribute('aria-hidden', 'true'); bar.innerHTML = '<i></i>';
    document.body.appendChild(bar);
    var busy = 0;
    function mark() { document.documentElement.classList.toggle('nz-sync', busy > 0); }
    ['push', 'pull', 'runSync'].forEach(function (nm) {
      var f = window[nm];
      if (typeof f !== 'function') return;
      window[nm] = function () {
        var r = f.apply(this, arguments);
        if (r && typeof r.then === 'function') { busy++; mark(); var d = function () { busy = Math.max(0, busy - 1); mark(); }; r.then(d, d); }
        return r;
      };
    });
  })();
  /* ---- Business details: email and Instagram for customer statements ---- */
  (function () {
    if (typeof bizC !== 'function' || typeof bizSave !== 'function') return;
    var oC = bizC, oS = bizSave;
    bizC = function () {
      var b = S.biz || {};
      return oC().replace('<label for="ba">Address</label>',
        '<div class="fg2"><div><label for="bem">Email (shown on customer statements)</label><input id="bem" type="email" inputmode="email" placeholder="e.g. hello@nutryzo.com" value="' + esc(b.email || '') + '"></div>' +
        '<div><label for="big">Instagram ID</label><input id="big" placeholder="e.g. @nutryzo" value="' + esc(b.ig || '') + '"></div></div><label for="ba">Address</label>');
    };
    bizSave = function () {
      var e = $('#bem'), g = $('#big');
      if (e && g && val('bn')) { S.biz = S.biz || {}; S.biz.email = String(e.value || '').trim(); S.biz.ig = String(g.value || '').trim(); }
      oS();
    };
  })();
})();
