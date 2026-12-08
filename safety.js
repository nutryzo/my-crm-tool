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
            '.crm .toast .tbar{height:3px;background:#8be0b5;opacity:.9}';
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
})();
