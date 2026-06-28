// Simple hash-based router with role-aware views

const routes = {};

export function registerRoute(path, renderFn) {
  routes[path] = renderFn;
}

export function initRouter(defaultPath) {
  window.addEventListener('hashchange', () => navigate(location.hash || defaultPath));
  navigate(location.hash || defaultPath);
}

export function navigate(path) {
  if (!path.startsWith('#')) {
    path = '#' + path;
  }
  if (location.hash !== path) {
    location.hash = path;
    return;
  }
  const target = routes[path] || routes['#/404'];
  if (typeof target === 'function') {
    target();
  }
}

