export function buildRoleNav(items) {
  const mobilePrimary = items.slice(0, 3);
  const top = `
    <nav class="ce-role-nav ce-role-nav--top">
      ${items
        .map(
          (item) => `
            <button class="ce-role-nav__item" data-nav-target="${item.target}">
              <span class="ce-role-nav__icon">${item.icon}</span>
              <span>${item.label}</span>
            </button>
          `
        )
        .join('')}
    </nav>
  `;

  const bottom = `
    <nav class="ce-role-nav ce-role-nav--bottom">
      ${mobilePrimary
        .map(
          (item) => `
            <button class="ce-role-nav__item ce-role-nav__item--bottom" data-nav-target="${item.target}">
              <span class="ce-role-nav__icon">${item.icon}</span>
              <span>${item.label}</span>
            </button>
          `
        )
        .join('')}
      <button class="ce-role-nav__item ce-role-nav__item--bottom" data-nav-more="true">
        <span class="ce-role-nav__icon">⋯</span>
        <span>More</span>
      </button>
    </nav>
    <div class="ce-nav-drawer" id="ce-nav-drawer" aria-hidden="true">
      <div class="ce-nav-drawer__backdrop" data-nav-close="true"></div>
      <div class="ce-nav-drawer__sheet">
        <div class="ce-nav-drawer__header">
          <strong>Quick Links</strong>
          <button class="ce-btn ce-btn--ghost" data-nav-close="true">Close</button>
        </div>
        <div class="ce-nav-drawer__list">
          ${items
            .map(
              (item) => `
                <button class="ce-role-nav__item" data-nav-target="${item.target}">
                  <span class="ce-role-nav__icon">${item.icon}</span>
                  <span>${item.label}</span>
                </button>
              `
            )
            .join('')}
        </div>
      </div>
    </div>
  `;

  return { top, bottom };
}

export function bindRoleNav(rootEl) {
  if (!rootEl) return;
  const drawer = rootEl.querySelector('#ce-nav-drawer');
  const moreBtn = rootEl.querySelector('[data-nav-more="true"]');
  const closeBtns = rootEl.querySelectorAll('[data-nav-close="true"]');

  moreBtn?.addEventListener('click', () => {
    drawer?.classList.add('ce-nav-drawer--open');
    if (drawer) drawer.inert = false;
  });

  closeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
      drawer?.classList.remove('ce-nav-drawer--open');
      if (drawer) drawer.inert = true;
    });
  });

  const navButtons = rootEl.querySelectorAll('[data-nav-target]');
  const panels = rootEl.querySelectorAll('.ce-nav-panel');

  function activateTarget(target) {
    const targetEl = document.getElementById(target);
    panels.forEach((panel) => {
      panel.classList.toggle('ce-hidden', panel.id !== target);
    });
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    navButtons.forEach((b) => b.classList.remove('ce-role-nav__item--active'));
    const sameTargetButtons = rootEl.querySelectorAll(`[data-nav-target="${target}"]`);
    sameTargetButtons.forEach((b) => b.classList.add('ce-role-nav__item--active'));
    drawer?.classList.remove('ce-nav-drawer--open');
    if (drawer) drawer.inert = true;
  }

  navButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-nav-target');
      activateTarget(target);
    });
  });

  // By default, show only the first panel and hide the rest.
  const firstTarget = navButtons.length ? navButtons[0].getAttribute('data-nav-target') : null;
  if (drawer) drawer.inert = true;
  if (firstTarget) {
    activateTarget(firstTarget);
  }
}

