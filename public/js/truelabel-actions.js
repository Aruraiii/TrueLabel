/**
 * Progressive Optimistic UI Actions for Watchlist, Mute, Notification Read, and Community Reaction Toggles.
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

  function syncReactionUi(postKey, liked, count) {
    var railBtnClassActive =
      'min-h-[44px] min-w-[44px] flex flex-col items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60';
    var railBtnClassIdle =
      'min-h-[44px] min-w-[44px] flex flex-col items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-emerald-700 dark:hover:text-emerald-400';

    var barBtnClassActive = 'tl-btn tl-btn-emerald-soft';
    var barBtnClassIdle = 'tl-btn tl-btn-secondary';

    document
      .querySelectorAll('form[data-optimistic-reaction="' + postKey + '"]')
      .forEach(function (f) {
        var btn = f.querySelector('button[name="action"]');
        if (!btn) return;
        btn.value = liked ? 'remove' : 'add';
        btn.setAttribute('aria-pressed', liked ? 'true' : 'false');
        btn.setAttribute('data-liked', liked ? 'true' : 'false');

        var variant = btn.getAttribute('data-reaction-variant') || 'rail';
        if (variant === 'bar') {
          btn.className = liked ? barBtnClassActive : barBtnClassIdle;
          btn.textContent = liked ? 'Unlike' : 'Like';
        } else {
          btn.className = liked ? railBtnClassActive : railBtnClassIdle;
          var svg = btn.querySelector('svg');
          if (svg) svg.setAttribute('fill', liked ? 'currentColor' : 'none');
        }
      });

    document
      .querySelectorAll('[data-reaction-count="' + postKey + '"]')
      .forEach(function (el) {
        el.textContent = String(count);
      });

    document
      .querySelectorAll('[data-reaction-label="' + postKey + '"]')
      .forEach(function (el) {
        el.textContent = count === 1 ? '1 like' : count + ' likes';
      });
  }

  function formatLocalTimestamps() {
    if (typeof Intl === 'undefined' || !Intl.DateTimeFormat) return;
    var formatter = new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
    document
      .querySelectorAll('time[data-local-datetime][datetime]')
      .forEach(function (el) {
        var raw = el.getAttribute('datetime');
        if (!raw) return;
        var date = new Date(raw);
        if (Number.isNaN(date.getTime())) return;
        el.textContent = formatter.format(date);
        el.setAttribute('title', date.toLocaleString());
      });
  }

  formatLocalTimestamps();

  document.addEventListener('submit', function (event) {
    var form = event.target;
    if (!(form instanceof HTMLFormElement)) return;

    if (form.hasAttribute('data-optimistic-reaction')) {
      event.preventDefault();
      var postKey = form.getAttribute('data-optimistic-reaction');
      var reactBtn = form.querySelector('button[name="action"]');
      if (!postKey || !reactBtn) return;

      var action = reactBtn.value === 'remove' ? 'remove' : 'add';
      var wasLiked = action === 'remove';
      var countEl = document.querySelector('[data-reaction-count="' + postKey + '"]');
      var prevCount = countEl ? Math.max(0, Number(countEl.textContent) || 0) : 0;
      var nextLiked = action === 'add';
      var optimisticCount = nextLiked ? prevCount + 1 : Math.max(0, prevCount - 1);

      syncReactionUi(postKey, nextLiked, optimisticCount);

      sendJsonPost(form, { action: action })
        .then(function (data) {
          var finalLiked = typeof data.liked === 'boolean' ? data.liked : nextLiked;
          var finalCount =
            typeof data.reactionCount === 'number' ? data.reactionCount : optimisticCount;
          syncReactionUi(postKey, finalLiked, finalCount);
        })
        .catch(function () {
          syncReactionUi(postKey, wasLiked, prevCount);
          showInlineNotice('Could not update reaction. Please try again.', true);
        });
      return;
    }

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
        ? 'tl-btn tl-btn-emerald-soft border-emerald-600 dark:border-emerald-500'
        : 'tl-btn tl-btn-secondary';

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
            '<span class="min-h-[44px] sm:min-h-[36px] inline-flex items-center text-xs font-semibold text-slate-400 dark:text-slate-500 px-3">Read</span>';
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
