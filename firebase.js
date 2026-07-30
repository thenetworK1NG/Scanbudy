/* ============================================================
   firebase.js — BudScanner App
   Uses the shared Firebase Realtime Database (budmemberapp).
   Firebase Compat SDK loaded via CDN in index.html.
   ============================================================ */

const _firebaseConfig = {
  apiKey:            'AIzaSyCW625XFVSBubJXeg7TOgjiiCNVg9ESipc',
  authDomain:        'budmemberapp.firebaseapp.com',
  databaseURL:       'https://budmemberapp-default-rtdb.firebaseio.com',
  projectId:         'budmemberapp',
  storageBucket:     'budmemberapp.firebasestorage.app',
  messagingSenderId: '269040218229',
  appId:             '1:269040218229:web:3ca449a0b0dd1801ce083c'
};

firebase.initializeApp(_firebaseConfig);
const db = firebase.database();

/* ------------------------------------------------------------------ */
/*  PRODUCT LOOKUP                                                      */
/* ------------------------------------------------------------------ */

/**
 * Look up a stock item by its 6-digit product code.
 * Returns the product object or null if not found / out of stock.
 */
async function findProductByCode(code) {
  const snap = await db.ref('stock')
    .orderByChild('productCode')
    .equalTo(String(code))
    .once('value');
  if (!snap.exists()) return null;
  let result = null;
  snap.forEach(child => {
    const d = child.val();
    result = {
      id:             child.key,
      name:           d.name            || 'Unknown Product',
      category:       d.category        || '',
      strain:         d.strain          || '',
      unit:           d.unit            || 'g',
      gramsInfo:      d.gramsInfo       || '',
      price:          Number(d.price)   || 0,
      icon:           d.icon            || '',
      stockStatus:    d.stockStatus     || 'in-stock',
      hiddenFromMenu: !!d.hiddenFromMenu,
      productCode:    d.productCode     || code,
      tags:           Array.isArray(d.tags) ? d.tags : []
    };
  });
  return result;
}

/* ------------------------------------------------------------------ */
/*  MEMBER LOOKUP                                                       */
/* ------------------------------------------------------------------ */

/**
 * Normalise raw member DB data into a plain object.
 */
function _normaliseMember(key, d) {
  var member = {
    id:             key,
    memberNumber:   d.memberNumber   || '',
    memberName:     d.memberName     || '',
    membershipType: d.membershipType || 'Basic',
    authKey:        d.authKey        || '',
    totalSpent:     Number(d.totalSpent)    || 0,
    purchaseCount:  Number(d.purchaseCount) || 0,
    expiryDate:     d.expiryDate ? new Date(d.expiryDate) : null
  };
  // Pass through any additional raw fields from the database
  Object.keys(d).forEach(function(k) {
    if (!(k in member)) {
      member[k] = d[k];
    }
  });
  return member;
}

/**
 * Look up a member by their 5-digit authenticity key (printed on member card).
 */
async function findMemberByAuthKey(key) {
  const snap = await db.ref('members')
    .orderByChild('authKey')
    .equalTo(String(key))
    .once('value');
  if (!snap.exists()) return null;
  let result = null;
  snap.forEach(child => { result = _normaliseMember(child.key, child.val()); });
  return result;
}

/**
 * Look up a member by member number (e.g. "BUD-001").
 */
async function findMemberByNumber(memberNumber) {
  const snap = await db.ref('members')
    .orderByChild('memberNumber')
    .equalTo(String(memberNumber).toUpperCase())
    .once('value');
  if (!snap.exists()) return null;
  let result = null;
  snap.forEach(child => { result = _normaliseMember(child.key, child.val()); });
  return result;
}

/* ------------------------------------------------------------------ */
/*  PURCHASE RECORDING                                                  */
/* ------------------------------------------------------------------ */

/**
 * Record a full cart checkout as a single purchase.
 *
 * data.items = [
 *   { itemId, itemName, category, quantity, unit, pricePerUnit, total }
 * ]
 * If data.memberId is supplied, member totalSpent and purchaseCount are
 * atomically incremented.
 */
async function recordPurchase(data) {
  const ref = await db.ref('purchases').push({
    items:        data.items,
    grandTotal:   data.grandTotal   || 0,
    itemCount:    data.items.length,
    memberId:     data.memberId     || null,
    memberNumber: data.memberNumber || null,
    memberName:   data.memberName   || null,
    soldAt:       firebase.database.ServerValue.TIMESTAMP
  });

  if (data.memberId) {
    await db.ref('members').child(data.memberId).transaction(m => {
      if (!m) return m;
      m.totalSpent    = (m.totalSpent    || 0) + (data.grandTotal || 0);
      m.purchaseCount = (m.purchaseCount || 0) + 1;
      return m;
    });
  }

  return ref.key;
}
