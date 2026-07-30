const SmartSync = (() => {
  'use strict';

  const CACHE_KEY = 'budscanner_cache';
  const SYNC_INTERVAL = 15 * 60 * 1000;

  let cache = { products: {}, members: {}, lastSync: null };
  let _syncTimer = null;

  function load() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        cache.products = parsed.products || {};
        cache.members = parsed.members || {};
        cache.lastSync = parsed.lastSync || null;
      }
    } catch (_) {}
  }

  function save() {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({
        products: cache.products,
        members: cache.members,
        lastSync: cache.lastSync
      }));
    } catch (_) {}
  }

  function cacheProduct(product) {
    if (!product || !product.productCode) return;
    cache.products[product.productCode] = product;
    save();
  }

  function cacheMember(member) {
    if (!member) return;
    cache.members[member.id] = member;
    if (member.authKey) cache.members['_auth_' + member.authKey] = member;
    if (member.memberNumber) cache.members['_num_' + member.memberNumber] = member;
    save();
  }

  function getCachedProduct(code) {
    return cache.products[code] || null;
  }

  function getCachedMemberByAuthKey(key) {
    return cache.members['_auth_' + key] || null;
  }

  function getCachedMemberByNumber(num) {
    return cache.members['_num_' + num] || null;
  }

  async function sync() {
    const toRemove = [];

    const productCodes = Object.keys(cache.products);
    const results = await Promise.allSettled(
      productCodes.map(code =>
        findProductByCode(code).then(found => { if (!found) toRemove.push(code); })
      )
    );
    toRemove.forEach(code => delete cache.products[code]);
    toRemove.length = 0;

    const memberAuthKeys = Object.keys(cache.members).filter(k => k.startsWith('_auth_'));
    const memberAuthResults = await Promise.allSettled(
      memberAuthKeys.map(k =>
        findMemberByAuthKey(k.slice(6)).then(found => { if (!found) toRemove.push(k); })
      )
    );
    toRemove.forEach(k => delete cache.members[k]);
    toRemove.length = 0;

    const memberNums = Object.keys(cache.members).filter(k => k.startsWith('_num_'));
    const memberNumResults = await Promise.allSettled(
      memberNums.map(k =>
        findMemberByNumber(k.slice(5)).then(found => { if (!found) toRemove.push(k); })
      )
    );
    toRemove.forEach(k => delete cache.members[k]);

    cache.lastSync = new Date().toISOString();
    save();
  }

  function startAutoSync() {
    setTimeout(function() { sync(); }, 5000);
    _syncTimer = setInterval(sync, SYNC_INTERVAL);
  }

  function stopAutoSync() {
    if (_syncTimer) { clearInterval(_syncTimer); _syncTimer = null; }
  }

  function getStats() {
    const productCount = Object.keys(cache.products).length;
    const memberCount = new Set(
      Object.keys(cache.members)
        .filter(k => !k.startsWith('_'))
        .map(k => cache.members[k].id)
    ).size;
    return {
      products: productCount,
      members: memberCount,
      lastSync: cache.lastSync
    };
  }

  function formatTime(isoStr) {
    if (!isoStr) return 'Never';
    try {
      return new Date(isoStr).toLocaleString('en-ZA', {
        day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
      });
    } catch (_) { return 'Unknown'; }
  }

  load();

  return {
    cacheProduct,
    cacheMember,
    getCachedProduct,
    getCachedMemberByAuthKey,
    getCachedMemberByNumber,
    sync,
    startAutoSync,
    stopAutoSync,
    getStats,
    formatTime
  };
})();
