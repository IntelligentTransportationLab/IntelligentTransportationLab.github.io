/* 在样式表加载前应用主题，避免跳转页面时闪过另一套配色。 */
(() => {
  'use strict';

  const root = document.documentElement;
  const browserColor = document.querySelector('meta[name="theme-color"]');
  const storageKey = 'lab-theme';
  let control;
  let timer;

  function savedPreference() {
    try {
      const value = localStorage.getItem(storageKey);
      if (value === 'day' || value === 'night') return value;
    } catch {
      // 存储不可用时，当前页面仍可自动或手动切换。
    }
    return 'auto';
  }

  let preference = savedPreference();

  function applyTheme() {
    clearTimeout(timer);
    const now = new Date();
    const hour = now.getHours();
    const theme = preference === 'auto'
      ? (hour >= 7 && hour < 19 ? 'day' : 'night')
      : preference;

    if (control) control.value = preference;
    if (root.dataset.theme !== theme) {
      root.dataset.theme = theme;
      if (browserColor) browserColor.content = theme === 'day' ? '#ffffff' : '#0c0c15';
      document.dispatchEvent(new Event('site-theme-change'));
    }

    if (preference === 'auto') {
      timer = setTimeout(applyTheme, 60000 - now.getTime() % 60000);
    }
  }

  applyTheme();
  window.addEventListener('pageshow', applyTheme);
  window.addEventListener('focus', applyTheme);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) applyTheme();
  });
  window.addEventListener('storage', event => {
    if (event.key === storageKey || event.key === null) {
      preference = savedPreference();
      applyTheme();
    }
  });

  document.addEventListener('DOMContentLoaded', () => {
    const nav = document.querySelector('.lab-header nav');
    if (!nav) return;

    const label = document.createElement('label');
    label.className = 'lab-theme';
    const caption = document.createElement('span');
    caption.textContent = '配色主题';
    control = document.createElement('select');
    control.setAttribute('aria-label', '配色主题');
    control.title = '配色主题（自动模式按设备本地时间切换）';
    control.add(new Option('自动', 'auto'));
    control.add(new Option('白天', 'day'));
    control.add(new Option('夜晚', 'night'));
    control.value = preference;
    control.addEventListener('change', () => {
      preference = control.value;
      try {
        if (preference === 'auto') localStorage.removeItem(storageKey);
        else localStorage.setItem(storageKey, preference);
      } catch {
        // 存储不可用时保留当前页面的选择。
      }
      applyTheme();
    });
    label.append(caption, control);
    nav.append(label);
  });
})();
