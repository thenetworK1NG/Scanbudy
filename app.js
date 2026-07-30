/* ============================================================
   app.js — BudScanner
   Scan-only checkout PWA.
   Views: scan → (product | member) → cart → success
   ============================================================ */
'use strict';

/* ── Helpers ────────────────────────────────────────────────── */
const CATEGORY_ICONS = {
  weed: '🌿', edibles: '🍪', vapes: '💨',
  joints: '🚬', dabs: '💎', other: '📦'
};

function catIcon(cat) {
  return CATEGORY_ICONS[(cat || '').toLowerCase()] || '📦';
}

function fmt(n) { return `R${Number(n).toFixed(2)}`; }

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const $ = id => document.getElementById(id);

function playSound(file) {
  try { new Audio(file).play(); } catch (_) {}
}

/* ── App state ──────────────────────────────────────────────── */
const S = {
  cart:           [],    // [{ itemId, itemName, category, unit, pricePerUnit, quantity, total }]
  member:         null,  // currently-linked member object
  pendingMember:  null,  // member waiting for confirm in member-view
  product:        null,  // product being quantified in product-view
  view:           'scan',
  scannerStarted: false,
  busy:           false  // prevents double-scan processing
};

/* ── Views ──────────────────────────────────────────────────── */
const VIEWS = ['scan', 'product', 'member', 'cart', 'success'];

function showView(name) {
  S.view = name;
  VIEWS.forEach(v => $(`view-${v}`).classList.toggle('active', v === name));

  if (name === 'scan') {
    if (!S.scannerStarted) {
      startCamera();
    } else {
      BarcodeScanner.resume();
      $('scan-status').textContent = 'Hold button to scan';
    }
    refreshScanHeader();
  } else {
    /* Pause camera while another view is active to save battery */
    BarcodeScanner.pause();
  }
}

/* ── Camera ─────────────────────────────────────────────────── */
async function startCamera() {
  $('scan-status').textContent = 'Starting camera…';
  $('scan-loader').hidden = false;

  try {
    await BarcodeScanner.start('reader', handleScan, err => {
      $('scan-status').textContent = '⚠ Camera unavailable — check permissions';
      $('scan-loader').hidden = true;
      console.error(err);
    });
    S.scannerStarted = true;
    $('scan-loader').hidden = true;
    $('scan-status').textContent = 'Hold button to scan';
  } catch (e) {
    $('scan-status').textContent = '⚠ Could not start camera';
    $('scan-loader').hidden = true;
  }
}

/* ── Scan header refresh ────────────────────────────────────── */
function refreshScanHeader() {
  /* Member badge */
  const memberBadge = $('scan-member-badge');
  if (S.member) {
    $('scan-member-name').textContent = S.member.memberName || S.member.memberNumber;
    memberBadge.hidden = false;
  } else {
    memberBadge.hidden = true;
  }

  /* Cart badge */
  const totalQty = S.cart.reduce((acc, i) => acc + i.quantity, 0);
  $('scan-cart-count').textContent = totalQty;
  $('scan-cart-badge').hidden = totalQty === 0;
}

/* ── Smart scan handler ─────────────────────────────────────── */
async function handleScan(code) {
  if (S.busy) return;
  S.busy = true;
  $('scan-status').textContent = '🔍 Looking up…';
  showPulse();

  try {
    /* ── 5-digit numeric → member auth key ── */
    if (/^\d{5}$/.test(code)) {
      const member = await findMemberByAuthKey(code);
      if (member) {
        playSound('scanmember.mp3');
        openMemberView(member);
        return;
      }
      toast('Member not found', 'error');
      BarcodeScanner.resume();
      $('scan-status').textContent = 'Hold button to scan';
      return;
    }

    /* ── 6-digit numeric → product code ── */
    if (/^\d{6}$/.test(code)) {
      const product = await findProductByCode(code);
      if (product) {
        if (product.stockStatus === 'out-of-stock') {
          toast('Out of stock', 'warn');
          BarcodeScanner.resume();
          $('scan-status').textContent = 'Hold button to scan';
          return;
        }
        /* Hidden-from-menu items are still scannable */
        playSound('scanitem.mp3');
        openProductView(product);
        return;
      }
      toast('Product not found', 'error');
      BarcodeScanner.resume();
      $('scan-status').textContent = 'Hold button to scan';
      return;
    }

    /* ── BUD-NNN or BUDNNN → member number ── */
    if (/^BUD-?\d+$/i.test(code)) {
      const num = code.toUpperCase().replace(/^BUD(\d)/, 'BUD-$1');
      const member = await findMemberByNumber(num);
      if (member) {
        playSound('scanmember.mp3');
        openMemberView(member);
        return;
      }
      toast('Member not found', 'error');
      BarcodeScanner.resume();
      $('scan-status').textContent = 'Hold button to scan';
      return;
    }

    /* ── Unknown: try product lookup as last resort ── */
    const fallback = await findProductByCode(code);
    if (fallback) {
      playSound('scanitem.mp3');
      openProductView(fallback);
      return;
    }

    toast('Barcode not recognised', 'warn');
    BarcodeScanner.resume();
    $('scan-status').textContent = 'Hold button to scan';

  } catch (err) {
    console.error('Scan error:', err);
    toast('Lookup error — try again', 'error');
    BarcodeScanner.resume();
    $('scan-status').textContent = 'Hold button to scan';
  } finally {
    S.busy = false;
  }
}

/* ── Product view ────────────────────────────────────────────── */
let _qtyStr = '0';

function openProductView(product) {
  S.product = product;
  _qtyStr = '0';

  $('pv-icon').textContent       = catIcon(product.category);
  $('pv-name').textContent       = product.name;
  $('pv-category').textContent   = product.category || '';
  $('pv-strain').textContent     = product.strain   || '';
  $('pv-price').textContent      = fmt(product.price) + ' / ' + (product.unit || 'g');
  $('pv-unit-label').textContent = product.unit || 'g';

  const stockEl = $('pv-stock');
  if (product.stockStatus === 'low-stock') {
    stockEl.textContent = '⚠ Low stock';
    stockEl.className   = 'pv-stock low';
  } else {
    stockEl.textContent = '';
    stockEl.className   = 'pv-stock';
  }

  syncDialer();
  showView('product');
}

function syncDialer() {
  const qty   = parseInt(_qtyStr, 10) || 0;
  const total = qty * (S.product ? S.product.price : 0);
  $('qty-display').textContent = _qtyStr;
  $('qty-total').textContent   = fmt(total);
  $('qty-add-btn').disabled    = (qty === 0);
}

function numpadPress(val) {
  if (_qtyStr === '0') {
    _qtyStr = val === '0' ? '0' : val;
  } else {
    if (_qtyStr.length >= 5) return;
    _qtyStr += val;
  }
  syncDialer();
}

function numpadBack() {
  _qtyStr = _qtyStr.length <= 1 ? '0' : _qtyStr.slice(0, -1);
  syncDialer();
}

function numpadClear() {
  _qtyStr = '0';
  syncDialer();
}

function addToCart() {
  const qty = parseInt(_qtyStr, 10);
  if (!qty || !S.product) return;

  const p = S.product;

  /* Merge if same product already in cart */
  const existing = S.cart.find(i => i.itemId === p.id);
  if (existing) {
    existing.quantity += qty;
    existing.total     = +(existing.quantity * p.price).toFixed(2);
  } else {
    S.cart.push({
      itemId:       p.id,
      itemName:     p.name,
      category:     p.category,
      unit:         p.unit || 'g',
      pricePerUnit: p.price,
      quantity:     qty,
      total:        +(qty * p.price).toFixed(2)
    });
  }

  toast(`+ ${qty}${p.unit || ''} ${p.name}`, 'success');
  S.product = null;
  showView('scan');
}

/* ── Member view ─────────────────────────────────────────────── */
function openMemberView(member) {
  S.pendingMember = member;

  const isPremium = (member.membershipType || '').toLowerCase() === 'premium';
  const badge = $('mv-type-badge');
  badge.textContent = member.membershipType || 'Basic';
  badge.className   = `mv-type-badge ${isPremium ? 'premium' : 'basic'}`;

  $('mv-number').textContent  = member.memberNumber;
  $('mv-name').textContent    = member.memberName;
  $('mv-spent').textContent   = `Spent: ${fmt(member.totalSpent || 0)}`;
  $('mv-visits').textContent  = `Visits: ${member.purchaseCount || 0}`;

  /* Show "Unlink" only if this member is already linked to the current session */
  $('mv-unlink-btn').hidden = !(S.member && S.member.id === member.id);

  const expiryEl = $('mv-expiry');
  if (member.expiryDate) {
    const expired = member.expiryDate < new Date();
    expiryEl.textContent = (expired ? '⚠ Expired: ' : 'Expires: ')
      + member.expiryDate.toLocaleDateString('en-ZA');
    expiryEl.className = 'mv-expiry' + (expired ? ' expired' : '');
  } else {
    expiryEl.textContent = '';
    expiryEl.className   = 'mv-expiry';
  }

  showView('member');
}

/* ── Cart view ───────────────────────────────────────────────── */
function openCartView() {
  if (S.cart.length === 0) {
    toast('Cart is empty — scan something first', 'warn');
    return;
  }
  renderCartView();
  showView('cart');
}

function renderCartView() {
  const list = $('cart-list');

  list.innerHTML = S.cart.map((item, idx) => `
    <div class="cart-item">
      <span class="ci-icon">${catIcon(item.category)}</span>
      <div class="ci-info">
        <div class="ci-name">${esc(item.itemName)}</div>
        <div class="ci-meta">${item.quantity}${esc(item.unit)} &times; ${fmt(item.pricePerUnit)}</div>
      </div>
      <div class="ci-right">
        <div class="ci-total">${fmt(item.total)}</div>
        <button class="ci-remove" data-idx="${idx}" aria-label="Remove item">&times;</button>
      </div>
    </div>
  `).join('');

  /* Item remove handlers */
  list.querySelectorAll('.ci-remove').forEach(btn => {
    btn.addEventListener('click', () => {
      S.cart.splice(Number(btn.dataset.idx), 1);
      refreshScanHeader();
      if (S.cart.length === 0) {
        showView('scan');
      } else {
        renderCartView();
      }
    });
  });

  const grandTotal = S.cart.reduce((acc, i) => acc + i.total, 0);
  const totalQty   = S.cart.reduce((acc, i) => acc + i.quantity, 0);
  $('cart-grand-total').textContent = fmt(grandTotal);
  $('cart-item-count').textContent  = `${totalQty} item${totalQty !== 1 ? 's' : ''}`;

  /* Member bar */
  const memberBar = $('cart-member-bar');
  if (S.member) {
    $('cart-member-name').textContent   = S.member.memberName;
    $('cart-member-number').textContent = S.member.memberNumber;
    memberBar.hidden = false;
  } else {
    memberBar.hidden = true;
  }

  /* Checkout button — requires a linked member */
  const chk = $('checkout-btn');
  const noMemberNotice = $('cart-no-member-notice');
  if (S.member) {
    chk.disabled    = false;
    chk.textContent = 'Checkout';
    noMemberNotice.hidden = true;
  } else {
    chk.disabled    = true;
    chk.textContent = 'Checkout';
    noMemberNotice.hidden = false;
  }
}

/* ── Checkout ────────────────────────────────────────────────── */
async function checkout() {
  if (S.cart.length === 0) return;
  if (!S.member) {
    toast('Scan a member card first', 'error');
    return;
  }

  const btn = $('checkout-btn');
  btn.disabled    = true;
  btn.textContent = 'Processing…';

  try {
    const grandTotal = +S.cart.reduce((acc, i) => acc + i.total, 0).toFixed(2);

    await recordPurchase({
      items: S.cart.map(i => ({
        itemId:       i.itemId,
        itemName:     i.itemName,
        category:     i.category,
        quantity:     i.quantity,
        unit:         i.unit,
        pricePerUnit: i.pricePerUnit,
        total:        i.total
      })),
      grandTotal,
      memberId:     S.member ? S.member.id           : null,
      memberNumber: S.member ? S.member.memberNumber : null,
      memberName:   S.member ? S.member.memberName   : null
    });

    const doneMember = S.member;
    S.cart   = [];
    S.member = null;
    refreshScanHeader();

    showSuccessView(grandTotal, doneMember);

  } catch (err) {
    console.error('Checkout error:', err);
    toast('Checkout failed — please try again', 'error');
    btn.disabled    = false;
    btn.textContent = 'Checkout';
  }
}

/* ── Success view ────────────────────────────────────────────── */
function showSuccessView(total, member) {
  $('success-total').textContent = fmt(total);
  const memberLine = $('success-member');
  if (member) {
    memberLine.textContent = `Member: ${member.memberName} (${member.memberNumber})`;
    memberLine.hidden = false;
  } else {
    memberLine.hidden = true;
  }
  showView('success');
}

/* ── Toast ──────────────────────────────────────────────────── */
function toast(msg, type) {
  type = type || 'info';
  const el = document.createElement('div');
  el.className   = `toast toast-${type}`;
  el.textContent = msg;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('toast-show'));
  setTimeout(() => {
    el.classList.remove('toast-show');
    setTimeout(() => el.remove(), 300);
  }, 2800);
}

/* ── Scan pulse ─────────────────────────────────────────────── */
function showPulse() {
  var frame = document.querySelector('.scan-frame');
  if (!frame) return;
  frame.classList.add('pulse');
  setTimeout(function() { frame.classList.remove('pulse'); }, 700);
}

/* ── PWA install prompt ──────────────────────────────────────── */
var _installPrompt = null;
window.addEventListener('beforeinstallprompt', function(e) {
  e.preventDefault();
  _installPrompt = e;
  $('install-btn').hidden = false;
});
window.addEventListener('appinstalled', function() { $('install-btn').hidden = true; });

/* ── Wire all interactive elements ──────────────────────────── */
function wireUI() {
  /* Numpad digit keys */
  document.querySelectorAll('.num-key[data-val]').forEach(function(btn) {
    btn.addEventListener('click', function() { numpadPress(btn.dataset.val); });
  });
  $('dialer-back').addEventListener('click',  numpadBack);
  $('dialer-clear').addEventListener('click', numpadClear);

  /* Product view actions */
  $('qty-add-btn').addEventListener('click',    addToCart);
  $('qty-cancel-btn').addEventListener('click', function() {
    S.product = null;
    showView('scan');
  });

  /* Member view actions */
  $('mv-link-btn').addEventListener('click', function() {
    S.member = S.pendingMember;
    S.pendingMember = null;
    toast('\u2713 ' + S.member.memberName + ' linked', 'success');
    showView('scan');
  });
  $('mv-unlink-btn').addEventListener('click', function() {
    S.member = null;
    S.pendingMember = null;
    toast('Member unlinked', 'info');
    showView('scan');
  });
  $('mv-cancel-btn').addEventListener('click', function() {
    S.pendingMember = null;
    showView('scan');
  });

  /* Scan view — hold-to-scan trigger button */
  var trigger = $('scan-trigger');
  trigger.addEventListener('pointerdown', function(e) {
    e.preventDefault();
    BarcodeScanner.press();
    trigger.classList.add('active');
    $('scan-status').textContent = 'Scanning\u2026';
  });
  trigger.addEventListener('pointerup', function(e) {
    BarcodeScanner.release();
    trigger.classList.remove('active');
    $('scan-status').textContent = 'Hold button to scan';
  });
  trigger.addEventListener('pointercancel', function(e) {
    BarcodeScanner.release();
    trigger.classList.remove('active');
    $('scan-status').textContent = 'Hold button to scan';
  });

  /* Scan view — cart badge */
  $('scan-cart-badge').addEventListener('click', openCartView);

  /* Cart view */
  $('cart-back-btn').addEventListener('click',  function() { showView('scan'); });
  $('cart-scan-more').addEventListener('click', function() { showView('scan'); });
  $('checkout-btn').addEventListener('click',   checkout);
  $('cart-remove-member').addEventListener('click', function() {
    S.member = null;
    renderCartView();
    refreshScanHeader();
  });

  /* Success view */
  $('new-sale-btn').addEventListener('click', function() { showView('scan'); });

  /* Install button */
  $('install-btn').addEventListener('click', function() {
    if (!_installPrompt) return;
    _installPrompt.prompt();
    _installPrompt.userChoice.then(function(r) {
      if (r.outcome === 'accepted') $('install-btn').hidden = true;
    });
  });
}

/* ── Service worker ─────────────────────────────────────────── */
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(console.error);
}

/* ── Boot ───────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', function() {
  wireUI();
  showView('scan');
});
