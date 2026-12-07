/**
 * TrueLabel Scalable Catalog Food Search Combobox
 * Powers live database-backed search-as-you-type across 10,000+ packaged foods
 * for Better-Fit Recommendations (#rec-search-form) and generic [data-food-picker] widgets.
 */
(function () {
  'use strict';

  function initFoodPicker(cfg) {
    var root = cfg.root;
    var input = cfg.input;
    var hiddenId = cfg.hiddenId;
    var listbox = cfg.listbox;
    var statusEl = cfg.statusEl;
    var clearBtn = cfg.clearBtn;
    var selectedChip = cfg.selectedChip;
    var selectedText = cfg.selectedText;
    var endpoint = cfg.endpoint;
    var submitOnSelect = Boolean(cfg.submitOnSelect);
    var prefix = cfg.idPrefix || 'food-picker';

    if (!root || !input || !hiddenId || !listbox || !endpoint) return;

    var debounceTimer = null;
    var activeIndex = -1;
    var currentItems = [];
    var abortCtrl = null;

    function setExpanded(expanded) {
      input.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      if (expanded) {
        listbox.classList.remove('hidden');
      } else {
        listbox.classList.add('hidden');
        activeIndex = -1;
        input.removeAttribute('aria-activedescendant');
      }
    }

    function updateClearButton() {
      if (!clearBtn) return;
      if (input.value.trim().length > 0 || hiddenId.value.trim().length > 0) {
        clearBtn.classList.remove('hidden');
      } else {
        clearBtn.classList.add('hidden');
      }
    }

    function updateSelectedIndicator(item) {
      if (!selectedChip || !selectedText) return;
      if (item && item.id) {
        selectedText.textContent = item.brand
          ? item.name + ' (' + item.brand + ')'
          : item.name;
        selectedChip.classList.remove('hidden');
      } else {
        selectedText.textContent = '';
        selectedChip.classList.add('hidden');
      }
    }

    function selectItem(item) {
      if (!item || !item.id) return;
      hiddenId.value = String(item.id);
      input.value = item.brand ? item.name + ' (' + item.brand + ')' : item.name;
      updateClearButton();
      updateSelectedIndicator(item);
      setExpanded(false);
      if (submitOnSelect && typeof root.submit === 'function') {
        root.submit();
      }
    }

    function renderResults(items, query) {
      listbox.innerHTML = '';
      currentItems = Array.isArray(items) ? items : [];
      activeIndex = -1;

      if (currentItems.length === 0) {
        var empty = document.createElement('div');
        empty.className = 'px-4 py-3 text-xs text-slate-500 dark:text-slate-400';
        empty.textContent = query
          ? 'No active catalog food matched "' + query + '". Try another name, brand, or barcode.'
          : 'Type a food name, brand, category, or barcode to search the catalog.';
        listbox.appendChild(empty);
        setExpanded(true);
        return;
      }

      currentItems.forEach(function (item, idx) {
        var option = document.createElement('button');
        option.type = 'button';
        option.id = prefix + '-option-' + idx;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        option.className =
          'w-full min-h-[44px] px-3.5 py-2.5 text-left flex items-center justify-between gap-3 border-b last:border-b-0 border-slate-100 dark:border-slate-800 hover:bg-emerald-50/70 dark:hover:bg-slate-800/80 transition-colors focus:outline-none';

        var left = document.createElement('div');
        left.className = 'min-w-0 flex-1';

        var nameEl = document.createElement('div');
        nameEl.className = 'text-xs font-bold text-slate-900 dark:text-slate-100 truncate';
        nameEl.textContent = item.name;

        var metaEl = document.createElement('div');
        metaEl.className =
          'flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5';

        if (item.brand) {
          var brandSpan = document.createElement('span');
          brandSpan.textContent = item.brand;
          metaEl.appendChild(brandSpan);
        }
        if (item.category) {
          var catSpan = document.createElement('span');
          catSpan.className = 'px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300';
          catSpan.textContent = item.category;
          metaEl.appendChild(catSpan);
        }
        if (item.barcode) {
          var codeSpan = document.createElement('span');
          codeSpan.className = 'font-mono';
          codeSpan.textContent = item.barcode;
          metaEl.appendChild(codeSpan);
        }

        left.appendChild(nameEl);
        left.appendChild(metaEl);

        var score = Math.round(Number(item.qualityScore || 0));
        var badge = document.createElement('span');
        badge.className =
          'shrink-0 px-2 py-0.5 rounded font-mono text-[11px] font-bold border ' +
          (score >= 80
            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
            : score >= 60
              ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
              : 'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800');
        badge.textContent = score + '/100';

        option.appendChild(left);
        option.appendChild(badge);

        option.addEventListener('mousedown', function (e) {
          // Prevent input blur before selection fires
          e.preventDefault();
        });
        option.addEventListener('click', function () {
          selectItem(item);
        });

        listbox.appendChild(option);
      });

      setExpanded(true);
    }

    function highlightOption(nextIndex) {
      var options = listbox.querySelectorAll('[role="option"]');
      if (options.length === 0) return;

      if (nextIndex < 0) nextIndex = options.length - 1;
      if (nextIndex >= options.length) nextIndex = 0;

      options.forEach(function (opt, idx) {
        var active = idx === nextIndex;
        opt.setAttribute('aria-selected', active ? 'true' : 'false');
        if (active) {
          opt.classList.add('bg-emerald-50', 'dark:bg-slate-800');
          input.setAttribute('aria-activedescendant', opt.id);
          if (typeof opt.scrollIntoView === 'function') {
            opt.scrollIntoView({ block: 'nearest' });
          }
        } else {
          opt.classList.remove('bg-emerald-50', 'dark:bg-slate-800');
        }
      });

      activeIndex = nextIndex;
    }

    function fetchSuggestions(query) {
      if (abortCtrl && typeof abortCtrl.abort === 'function') {
        abortCtrl.abort();
      }
      abortCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;

      if (statusEl) {
        statusEl.textContent = 'Searching...';
        statusEl.classList.remove('hidden');
      }

      var separator = endpoint.indexOf('?') === -1 ? '?' : '&';
      var url = endpoint + separator + 'limit=10&q=' + encodeURIComponent(query || '');
      fetch(url, {
        method: 'GET',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
        signal: abortCtrl ? abortCtrl.signal : undefined,
      })
        .then(function (res) {
          if (!res.ok) throw new Error('Search failed');
          return res.json();
        })
        .then(function (data) {
          if (statusEl) statusEl.classList.add('hidden');
          renderResults(data && data.items ? data.items : [], query);
        })
        .catch(function (err) {
          if (err && err.name === 'AbortError') return;
          if (statusEl) statusEl.classList.add('hidden');
        });
    }

    input.addEventListener('input', function () {
      // Clear stale productId when user edits search text
      hiddenId.value = '';
      updateClearButton();
      updateSelectedIndicator(null);

      var q = input.value.trim();
      window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(function () {
        fetchSuggestions(q);
      }, 180);
    });

    input.addEventListener('focus', function () {
      var q = hiddenId.value ? '' : input.value.trim();
      if (currentItems.length > 0 && q) {
        setExpanded(true);
      } else {
        fetchSuggestions(q);
      }
    });

    input.addEventListener('keydown', function (e) {
      var isOpen = !listbox.classList.contains('hidden');
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (!isOpen) {
          fetchSuggestions(hiddenId.value ? '' : input.value.trim());
        } else {
          highlightOption(activeIndex + 1);
        }
      } else if (e.key === 'ArrowUp' && isOpen) {
        e.preventDefault();
        highlightOption(activeIndex - 1);
      } else if (e.key === 'Enter' && isOpen && activeIndex >= 0 && currentItems[activeIndex]) {
        e.preventDefault();
        selectItem(currentItems[activeIndex]);
      } else if (e.key === 'Escape' && isOpen) {
        e.preventDefault();
        setExpanded(false);
      }
    });

    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        input.value = '';
        hiddenId.value = '';
        updateClearButton();
        updateSelectedIndicator(null);
        input.focus();
        fetchSuggestions('');
      });
    }

    document.addEventListener('click', function (e) {
      if (!root.contains(e.target)) {
        setExpanded(false);
      }
    });

    updateClearButton();
  }

  // Legacy Better-Fit Recommendations widget (#rec-search-form)
  initFoodPicker({
    root: document.getElementById('rec-search-form'),
    input: document.getElementById('rec-search'),
    hiddenId: document.getElementById('rec-product-id'),
    listbox: document.getElementById('rec-search-listbox'),
    statusEl: document.getElementById('rec-search-status'),
    clearBtn: document.getElementById('rec-search-clear'),
    endpoint: '/personal/recommendations/search',
    submitOnSelect: true,
    idPrefix: 'rec',
  });

  // Generic declarative food picker widgets ([data-food-picker])
  var pickers = document.querySelectorAll('[data-food-picker]');
  pickers.forEach(function (container, idx) {
    initFoodPicker({
      root: container,
      input: container.querySelector('[data-food-picker-input]'),
      hiddenId: container.querySelector('[data-food-picker-value]'),
      listbox: container.querySelector('[data-food-picker-listbox]'),
      statusEl: container.querySelector('[data-food-picker-status]'),
      clearBtn: container.querySelector('[data-food-picker-clear]'),
      selectedChip: container.querySelector('[data-food-picker-selected]'),
      selectedText: container.querySelector('[data-food-picker-selected-text]'),
      endpoint: container.getAttribute('data-endpoint') || '/community/products/search',
      submitOnSelect: container.getAttribute('data-submit-on-select') === 'true',
      idPrefix: 'picker-' + idx,
    });
  });
})();
