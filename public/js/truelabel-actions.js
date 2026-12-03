/**
 * Progressive Optimistic UI Actions for Watchlist, Mute, and Notification Read Toggles.
 * Keeps native POST + redirect behavior intact when JS is disabled.
 */
(function () {
  'use strict';

  function sendJsonPost(form, payload) {
    var csrfInput = form.querySelector('input[name="_csrf"]');
    var csrfToken = csrfInput ? csrfInput.value : '';
    return fetch(form.getAttribute('action'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'x-csrf-token': csrfToken,
      },
      body: JSON.stringify(payload),
    }).then(function (res) {
      if (!res.ok) throw new Error('Request failed');
      return res.json();
    });
  }

  function showInlineNotice(message, isError) {
    var existing = document.getElementById('truelabel-optimistic-toast');
    if (existing) existing.remove();
    var toast = document.createElement('div');
    toast.id = 'truelabel-optimistic-toast';
    toast.setAttribute('role', 'status');
    toast.className =
      'fixed bottom-20 sm:bottom-6 right-4 z-[70] px-4 py-3 rounded-xl border text-xs font-semibold shadow-lg transition-opacity ' +
      (isError
        ? 'bg-rose-50 dark:bg-rose-950 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200'
        : 'bg-slate-900 dark:bg-slate-100 border-slate-800 dark:border-slate-300 text-white dark:text-slate-900');
    toast.textContent = message;
    document.body.appendChild(toast);
    window.setTimeout(function () {
      toast.style.opacity = '0';
      window.setTimeout(function () {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 220);
    }, 2600);
  }

  document.addEventListener('submit', function (event) {
    var form = event.target;
    if (!(form instanceof HTMLFormElement)) return;

    if (form.hasAttribute('data-optimistic-watch')) {
      event.preventDefault();
      var btn = form.querySelector('button[type="submit"]');
      var prodInput = form.querySelector('input[name="productId"]');
      if (!btn || !prodInput) return;

      var wasWatching = btn.getAttribute('data-watching') === 'true';
      var prevText = btn.textContent.trim();
      var prevClass = btn.className;

      // Optimistic toggle
      var nextWatching = !wasWatching;
      btn.setAttribute('data-watching', String(nextWatching));
      btn.textContent = nextWatching ? 'Watching' : 'Watch food';
      btn.className = nextWatching
        ? 'min-h-[44px] inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-md border transition-colors border-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100'
        : 'min-h-[44px] inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-md border transition-colors border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-emerald-600';

      sendJsonPost(form, { productId: Number(prodInput.value) })
        .then(function (data) {
          showInlineNotice(
            data.watching
              ? 'Added to your watchlist.'
              : 'Removed from your watchlist.',
            false,
          );
        })
        .catch(function () {
          btn.setAttribute('data-watching', String(wasWatching));
          btn.textContent = prevText;
          btn.className = prevClass;
          showInlineNotice('Could not update watchlist. Please try again.', true);
        });
      return;
    }

    if (form.hasAttribute('data-optimistic-mute')) {
      event.preventDefault();
      var muteBtn = form.querySelector('button[type="submit"]');
      if (!muteBtn) return;
      var prevMuteText = muteBtn.textContent.trim();
      var wasMuted = prevMuteText.toLowerCase().indexOf('unmute') !== -1;
      var card = form.closest('[data-watch-row]');
      var badge = card ? card.querySelector('[data-watch-status-badge]') : null;

      muteBtn.textContent = wasMuted ? 'Mute alerts' : 'Unmute alerts';
      if (badge) {
        badge.textContent = wasMuted ? 'Alerts active' : 'Muted';
      }

      sendJsonPost(form, {})
        .then(function (data) {
          muteBtn.textContent = data.isMuted ? 'Unmute alerts' : 'Mute alerts';
          if (badge) {
            badge.textContent = data.isMuted ? 'Muted' : 'Alerts active';
          }
          showInlineNotice(
            data.isMuted ? 'Alerts muted for this food.' : 'Alerts reactivated.',
            false,
          );
        })
        .catch(function () {
          muteBtn.textContent = prevMuteText;
          if (badge) badge.textContent = wasMuted ? 'Muted' : 'Alerts active';
          showInlineNotice('Could not update mute setting.', true);
        });
      return;
    }

    if (form.hasAttribute('data-optimistic-read')) {
      event.preventDefault();
      var readBtn = form.querySelector('button[type="submit"]');
      var row = form.closest('[data-notif-row]');
      if (!readBtn) return;

      readBtn.disabled = true;
      readBtn.textContent = 'Read';

      sendJsonPost(form, {})
        .then(function () {
          if (row) {
            row.classList.remove('bg-emerald-50/30', 'dark:bg-emerald-950/10');
            var dot = row.querySelector('[data-unread-dot]');
            if (dot) dot.remove();
          }
          form.innerHTML =
            '<span class="text-xs text-slate-400 dark:text-slate-500 px-2">Read</span>';
          document.querySelectorAll('[data-unread-badge]').forEach(function (el) {
            var count = Math.max(0, Number(el.textContent) - 1);
            if (count === 0) el.remove();
            else el.textContent = String(count);
          });
        })
        .catch(function () {
          readBtn.disabled = false;
          readBtn.textContent = 'Mark read';
          showInlineNotice('Could not mark alert as read.', true);
        });
    }
  });
})();
