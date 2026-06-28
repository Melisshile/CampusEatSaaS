// Lightweight toast system for in-app notifications

const TOAST_DURATION_MS = 4000;

export function showToast(message, options = {}) {
  const container = getContainer();
  const el = document.createElement('div');
  el.className = 'ce-toast';
  const textEl = document.createElement('span');
  textEl.textContent = String(message ?? '');
  const closeEl = document.createElement('span');
  closeEl.className = 'ce-toast__close';
  closeEl.setAttribute('aria-label', 'Close');
  closeEl.textContent = '\u00D7';
  el.appendChild(textEl);
  el.appendChild(closeEl);

  const closeBtn = el.querySelector('.ce-toast__close');
  const remove = () => {
    if (el.parentNode) {
      el.parentNode.removeChild(el);
    }
  };

  closeBtn.addEventListener('click', remove);
  container.appendChild(el);

  const duration = options.duration ?? TOAST_DURATION_MS;
  if (duration > 0) {
    setTimeout(remove, duration);
  }
}

function getContainer() {
  let container = document.getElementById('ce-toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'ce-toast-container';
    container.className = 'ce-toast-container';
    document.body.appendChild(container);
  }
  return container;
}

