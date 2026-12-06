/* safety.js — two safety nets:
   1. asks "are you sure?" before saving a payment that looks like a typing mistake;
   2. the Kitchen prep card on Plan meals counts the real orders, so a cancelled or deleted order drops out.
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
})();
