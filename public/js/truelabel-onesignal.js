/**
 * TrueLabel OneSignal Web SDK v16 Watchlist Push Integration.
 * Isolates OneSignal Service Worker to /push/onesignal/ so /sw.js offline caching stays intact.
 */
(function () {
  'use strict';

  function getConfig() {
    var body = document.body;
    if (!body) return { appId: '', externalId: '', eligible: false };
    return {
      appId: (body.getAttribute('data-onesignal-app-id') || '').trim(),
      externalId: (body.getAttribute('data-onesignal-external-id') || '').trim(),
      eligible: body.getAttribute('data-onesignal-eligible') === 'true',
    };
  }

  var state = {
    sdkReady: false,
    optedIn: false,
    permission: typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
    error: null,
  };

  function setStatusBadge(el, label, tone) {
    if (!el) return;
    el.textContent = label;
    var base = 'px-2 py-0.5 rounded text-[11px] font-semibold border ';
    if (tone === 'emerald') {
      el.className =
        base +
        'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
    } else if (tone === 'rose') {
      el.className =
        base +
        'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800';
    } else if (tone === 'amber') {
      el.className =
        base +
        'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800';
    } else {
      el.className =
        base +
        'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
    }
  }

  function renderPanels() {
    var cfg = getConfig();
    var panels = document.querySelectorAll('[data-onesignal-panel]');
    if (!panels.length) return;

    var serverConfigured = Boolean(cfg.appId);
    var browserSupported =
      typeof window !== 'undefined' &&
      'Notification' in window &&
      'serviceWorker' in navigator;

    panels.forEach(function (panel) {
      var statusEl = panel.querySelector('[data-onesignal-status]');
      var descEl = panel.querySelector('[data-onesignal-desc]');
      var toggleBtn = panel.querySelector('[data-onesignal-toggle]');
      var testBtn = panel.querySelector('[data-onesignal-test-btn]');

      if (!serverConfigured || panel.getAttribute('data-push-configured') !== 'true') {
        setStatusBadge(statusEl, 'Setup required', 'amber');
        if (descEl) {
          descEl.textContent =
            'Add ONESIGNAL_APP_ID and ONESIGNAL_REST_API_KEY in your environment to activate live browser push notifications.';
        }
        if (toggleBtn) {
          toggleBtn.disabled = true;
          toggleBtn.textContent = 'Enable push alerts';
        }
        if (testBtn) testBtn.disabled = true;
        return;
      }

      if (!browserSupported) {
        setStatusBadge(statusEl, 'Unsupported browser', 'slate');
        if (descEl) {
          descEl.textContent =
            'This browser does not support Web Push notifications. In-app alerts remain active.';
        }
        if (toggleBtn) toggleBtn.disabled = true;
        if (testBtn) testBtn.disabled = true;
        return;
      }

      if (state.permission === 'denied') {
        setStatusBadge(statusEl, 'Blocked in browser', 'rose');
        if (descEl) {
          descEl.textContent =
            'Notifications are blocked in your browser site settings. Allow notifications for this site and reload to subscribe.';
        }
        if (toggleBtn) {
          toggleBtn.disabled = true;
          toggleBtn.textContent = 'Permission blocked';
        }
        if (testBtn) testBtn.disabled = true;
        return;
      }

      if (state.error) {
        setStatusBadge(statusEl, 'Connection issue', 'amber');
        if (descEl) descEl.textContent = state.error;
        if (toggleBtn) toggleBtn.disabled = false;
        return;
      }

      if (!state.sdkReady) {
        setStatusBadge(statusEl, 'Connecting', 'slate');
        if (toggleBtn) toggleBtn.disabled = true;
        return;
      }

      if (state.optedIn) {
        setStatusBadge(statusEl, 'Active on this device', 'emerald');
        if (descEl) {
          descEl.textContent =
            'Receiving instant push alerts for unmuted watched foods matching your alert rules.';
        }
        if (toggleBtn) {
          toggleBtn.disabled = false;
          toggleBtn.textContent = 'Pause push alerts';
          toggleBtn.setAttribute('data-subscribed', 'true');
        }
        if (testBtn) testBtn.disabled = false;
      } else {
        setStatusBadge(statusEl, 'Off on this device', 'slate');
        if (descEl) {
          descEl.textContent =
            'Turn on browser push notifications to get notified immediately when a watched food changes score, label, or status.';
        }
        if (toggleBtn) {
          toggleBtn.disabled = false;
          toggleBtn.textContent = 'Enable push alerts';
          toggleBtn.setAttribute('data-subscribed', 'false');
        }
        if (testBtn) testBtn.disabled = true;
      }
    });
  }

  function showPanelFeedback(panel, message, isError) {
    var box = panel ? panel.querySelector('[data-onesignal-feedback]') : null;
    if (!box) return;
    box.textContent = message;
    box.className =
      'text-xs font-semibold mt-2 ' +
      (isError
        ? 'text-rose-700 dark:text-rose-400'
        : 'text-emerald-700 dark:text-emerald-400');
    box.classList.remove('hidden');
  }

  function initOneSignalSdk() {
    var cfg = getConfig();
    if (!cfg.appId) {
      renderPanels();
      return;
    }

    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async function (OneSignal) {
      try {
        await OneSignal.init({
          appId: cfg.appId,
          serviceWorkerPath: 'push/onesignal/OneSignalSDKWorker.js',
          serviceWorkerParam: { scope: '/push/onesignal/' },
        });

        if (cfg.eligible && cfg.externalId) {
          await OneSignal.login(cfg.externalId);
        } else {
          await OneSignal.logout();
        }

        state.sdkReady = true;
        state.permission =
          typeof Notification !== 'undefined' ? Notification.permission : 'default';
        state.optedIn = Boolean(
          OneSignal.User &&
            OneSignal.User.PushSubscription &&
            OneSignal.User.PushSubscription.optedIn,
        );

        if (
          OneSignal.User &&
          OneSignal.User.PushSubscription &&
          typeof OneSignal.User.PushSubscription.addEventListener === 'function'
        ) {
          OneSignal.User.PushSubscription.addEventListener('change', function (ev) {
            state.optedIn = Boolean(ev && ev.current && ev.current.optedIn);
            state.permission =
              typeof Notification !== 'undefined' ? Notification.permission : state.permission;
            renderPanels();
          });
        }

        if (
          OneSignal.Notifications &&
          typeof OneSignal.Notifications.addEventListener === 'function'
        ) {
          OneSignal.Notifications.addEventListener('permissionChange', function () {
            state.permission =
              typeof Notification !== 'undefined' ? Notification.permission : state.permission;
            renderPanels();
          });

          OneSignal.Notifications.addEventListener('click', function (event) {
            var data = event && event.notification && event.notification.additionalData;
            var linkUrl = data && typeof data.linkUrl === 'string' ? data.linkUrl : '';
            if (linkUrl && linkUrl.startsWith('/') && !linkUrl.startsWith('//')) {
              window.location.href = linkUrl;
            }
          });
        }

        renderPanels();
      } catch (err) {
        state.error =
          (err && err.message) || 'Could not initialize OneSignal Web Push SDK.';
        renderPanels();
      }
    });
  }

  function bindPanelEvents() {
    document.addEventListener('click', function (event) {
      var target = event.target;
      if (!(target instanceof Element)) return;
      var btn = target.closest('[data-onesignal-toggle]');
      if (!btn) return;

      var panel = btn.closest('[data-onesignal-panel]');
      var cfg = getConfig();
      if (!cfg.appId || !window.OneSignalDeferred) return;

      btn.disabled = true;
      window.OneSignalDeferred.push(async function (OneSignal) {
        try {
          var isSubscribed = btn.getAttribute('data-subscribed') === 'true';
          if (isSubscribed) {
            await OneSignal.User.PushSubscription.optOut();
            state.optedIn = false;
            showPanelFeedback(panel, 'Browser push alerts paused on this device.', false);
          } else {
            if (OneSignal.Notifications && OneSignal.Notifications.requestPermission) {
              await OneSignal.Notifications.requestPermission();
            }
            if (cfg.eligible && cfg.externalId) {
              await OneSignal.login(cfg.externalId);
            }
            if (OneSignal.User && OneSignal.User.PushSubscription) {
              await OneSignal.User.PushSubscription.optIn();
            }
            state.permission =
              typeof Notification !== 'undefined' ? Notification.permission : state.permission;
            state.optedIn = Boolean(
              OneSignal.User &&
                OneSignal.User.PushSubscription &&
                OneSignal.User.PushSubscription.optedIn,
            );
            if (state.permission === 'denied') {
              showPanelFeedback(
                panel,
                'Browser permission was denied. Allow notifications in site settings to enable alerts.',
                true,
              );
            } else if (state.optedIn) {
              showPanelFeedback(panel, 'Browser push alerts enabled for your watchlist.', false);
            }
          }
        } catch (err) {
          showPanelFeedback(
            panel,
            (err && err.message) || 'Could not update push subscription.',
            true,
          );
        } finally {
          renderPanels();
        }
      });
    });

    document.addEventListener('submit', function (event) {
      var form = event.target;
      if (!(form instanceof HTMLFormElement)) return;

      if (form.getAttribute('action') && form.getAttribute('action').indexOf('/auth/logout') !== -1) {
        if (window.OneSignalDeferred) {
          window.OneSignalDeferred.push(function (OneSignal) {
            if (OneSignal && typeof OneSignal.logout === 'function') {
              OneSignal.logout();
            }
          });
        }
        return;
      }

      if (!form.hasAttribute('data-onesignal-test-form')) return;
      event.preventDefault();

      var panel = form.closest('[data-onesignal-panel]');
      var submitBtn = form.querySelector('button[type="submit"]');
      var csrfInput = form.querySelector('input[name="_csrf"]');
      var csrfToken = csrfInput ? csrfInput.value : '';

      if (submitBtn) submitBtn.disabled = true;

      fetch(form.getAttribute('action'), {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'x-csrf-token': csrfToken,
        },
        body: JSON.stringify({}),
      })
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then(function (data) {
          if (data && data.ok) {
            showPanelFeedback(
              panel,
              'Test push sent via OneSignal. It should appear in your system notifications shortly.',
              false,
            );
          } else if (data && data.skipped) {
            showPanelFeedback(
              panel,
              'OneSignal REST API keys are not configured on the server.',
              true,
            );
          } else {
            showPanelFeedback(
              panel,
              (data && data.error) || 'OneSignal could not deliver the test push.',
              true,
            );
          }
        })
        .catch(function () {
          showPanelFeedback(panel, 'Could not reach server to dispatch test push.', true);
        })
        .finally(function () {
          if (submitBtn) submitBtn.disabled = false;
        });
    });
  }

  function start() {
    renderPanels();
    bindPanelEvents();
    initOneSignalSdk();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
