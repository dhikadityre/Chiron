(() => {
  function alignActiveDocumentTab() {
    const strip = document.querySelector('.topbar-tabs-scroll');
    const activeTab = strip?.querySelector('.doc-tab.active');

    if (!strip || !activeTab) {
      return;
    }

    strip.scrollLeft += activeTab.getBoundingClientRect().left - strip.getBoundingClientRect().left;
  }

  function addCloseAllTabsButton() {
    const strip = document.querySelector('.topbar-tabs-scroll');
    if (!strip || strip.querySelector('.doc-tabs-close-all')) {
      return;
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'doc-tabs-close-all';
    button.textContent = '× Tutup tab lain';
    button.title = 'Tutup semua tab lain; tab aktif tetap terbuka';
    button.setAttribute(
      'aria-label',
      'Tutup semua tab lain; tab aktif tetap terbuka',
    );
    button.setAttribute('aria-live', 'polite');

    const activeTab = strip.querySelector('.doc-tab.active');
    const otherTabs = strip.querySelectorAll('.doc-tab:not(.active)');
    if (!activeTab || otherTabs.length === 0) {
      button.textContent = activeTab ? 'Tidak ada tab lain' : 'Tab aktif tidak ditemukan';
      button.setAttribute('aria-label', button.textContent);
      button.disabled = true;
    } else {
      button.addEventListener('click', () => {
        strip.querySelectorAll('.doc-tab:not(.active)').forEach((tab) => tab.remove());
        button.textContent = 'Tab lain ditutup';
        button.title = 'Tab aktif tetap terbuka';
        button.setAttribute('aria-label', 'Tab lain ditutup; tab aktif tetap terbuka');
        button.disabled = true;
      });
    }

    strip.append(button);
  }

  function positionFilterDropdown() {
    const trigger = document.getElementById('chironFilterDropdownBtn');
    const menu = document.getElementById('chironFilterMenu');
    const isOpen = Boolean(trigger && menu?.classList.contains('open'));
    document
      .querySelector('.app-topbar')
      ?.classList.toggle('filter-menu-open', isOpen);
    if (!isOpen) {
      return;
    }

    const triggerRect = trigger.getBoundingClientRect();
    const menuWidth = menu.offsetWidth;
    const menuHeight = menu.offsetHeight;
    const edge = 8;
    const left = Math.max(
      edge,
      Math.min(triggerRect.right - menuWidth, window.innerWidth - menuWidth - edge),
    );
    const below = triggerRect.bottom + 6;
    const top =
      below + menuHeight <= window.innerHeight - edge
        ? below
        : Math.max(edge, triggerRect.top - menuHeight - 6);

    menu.style.left = `${left}px`;
    menu.style.right = 'auto';
    menu.style.top = `${top}px`;
  }

  document.addEventListener(
    'click',
    (event) => {
      const menu = document.getElementById('chironFilterMenu');
      const target = event.target;
      const clickedTrigger =
        target instanceof Element && target.closest('#chironFilterDropdownBtn');
      if (!clickedTrigger && !menu?.classList.contains('open')) {
        return;
      }

      requestAnimationFrame(positionFilterDropdown);
    },
    true,
  );
  window.addEventListener('resize', positionFilterDropdown, { passive: true });

  function enableHorizontalStripDragScroll() {
    document.querySelectorAll('.topbar-tools, .topbar-tabs-scroll').forEach((strip) => {
      let activePointerId = null;
      let startX = 0;
      let startScrollLeft = 0;
      let dragged = false;
      let suppressClick = false;

      const endDrag = (event) => {
        if (event.pointerId !== activePointerId) {
          return;
        }

        activePointerId = null;
        strip.classList.remove('is-dragging');
        if (dragged) {
          suppressClick = true;
          window.setTimeout(() => {
            suppressClick = false;
          }, 0);
        }
      };


      strip.addEventListener('pointerdown', (event) => {
        if (
          event.pointerType !== 'mouse' ||
          event.button !== 0 ||
          strip.scrollWidth <= strip.clientWidth ||
          (event.target instanceof Element && event.target.closest('.chiron-dropdown-menu'))
        ) {
          return;
        }

        activePointerId = event.pointerId;
        startX = event.clientX;
        startScrollLeft = strip.scrollLeft;
        dragged = false;
      });

      window.addEventListener(
        'pointermove',
        (event) => {
          if (event.pointerId !== activePointerId) {
            return;
          }

          const delta = event.clientX - startX;
          if (!dragged && Math.abs(delta) <= 8) {
            return;
          }

          const nextScrollLeft = Math.max(
            0,
            Math.min(strip.scrollWidth - strip.clientWidth, startScrollLeft - delta),
          );
          if (!dragged && nextScrollLeft === startScrollLeft) {
            return;
          }

          dragged = true;
          strip.classList.add('is-dragging');
          strip.scrollLeft = nextScrollLeft;
          event.preventDefault();
        },
        { passive: false },
      );

      window.addEventListener('pointerup', endDrag);
      window.addEventListener('pointercancel', endDrag);

      strip.addEventListener('dragstart', (event) => {
        event.preventDefault();
      });

      strip.addEventListener(
        'click',
        (event) => {
          if (!suppressClick) {
            return;
          }

          event.preventDefault();
          event.stopImmediatePropagation();
          suppressClick = false;
        },
        true,
      );
    });
  }

  addCloseAllTabsButton();
  enableHorizontalStripDragScroll();

  function scheduleActiveDocumentTabAlignment() {
    requestAnimationFrame(alignActiveDocumentTab);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scheduleActiveDocumentTabAlignment, { once: true });
  } else {
    scheduleActiveDocumentTabAlignment();
  }

  window.addEventListener('resize', scheduleActiveDocumentTabAlignment, { passive: true });
})();
