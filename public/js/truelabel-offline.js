/**
 * TrueLabel Grocery-Aisle Offline Resilience & Service Worker Registration.
 * Stores non-sensitive product snapshots for offline fallback and clears on logout.
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'truelabel_offline_foods_v1';
  var MAX_CACHED_ITEMS = 30;

  // Register Service Worker safely
  if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').catch(function () {
        // Non-fatal in unsupported contexts
      });
    });
  }

  // Save product dossier snapshot when viewing /catalog/product/:id
  function saveCurrentProductSnapshot() {
    var scriptEl = document.getElementById('truelabel-offline-snapshot');
    if (!scriptEl) return;
    try {
      var snap = JSON.parse(scriptEl.textContent || '{}');
      if (!snap || !snap.id) return;
      var raw = localStorage.getItem(STORAGE_KEY);
      var list = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list)) list = [];
      list = list.filter(function (item) {
        return item && item.id !== snap.id;
      });
      snap.cachedAt = new Date().toISOString();
      list.unshift(snap);
      if (list.length > MAX_CACHED_ITEMS) {
        list = list.slice(0, MAX_CACHED_ITEMS);
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch (e) {
      // Ignore storage quota errors
    }
  }

  // Clear local offline cache on logout for shared-device privacy
  document.addEventListener('submit', function (event) {
    var form = event.target;
    if (form instanceof HTMLFormElement) {
      var action = form.getAttribute('action') || '';
      if (action.indexOf('/auth/logout') !== -1) {
        try {
          localStorage.removeItem(STORAGE_KEY);
        } catch (e) {}
      }
    }
  });

  // Show discreet offline indicator banner if browser loses connectivity
  function updateOfflineBanner() {
    var bannerId = 'truelabel-offline-banner';
    var existing = document.getElementById(bannerId);
    if (!navigator.onLine) {
      if (!existing) {
        var bar = document.createElement('div');
        bar.id = bannerId;
        bar.className =
          'bg-amber-950 text-amber-100 text-xs px-4 py-2 text-center font-medium border-b border-amber-800';
        bar.textContent =
          'Offline mode: showing cached data where available. Reconnect to verify live recall and ban status.';
        document.body.insertBefore(bar, document.body.firstChild);
      }
    } else if (existing) {
      existing.remove();
    }
  }

  window.addEventListener('online', updateOfflineBanner);
  window.addEventListener('offline', updateOfflineBanner);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      saveCurrentProductSnapshot();
      updateOfflineBanner();
    });
  } else {
    saveCurrentProductSnapshot();
    updateOfflineBanner();
  }
})();
