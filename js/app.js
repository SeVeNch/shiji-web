// 日食记网页版 · 入口：启动加载 / 主题 / 顶层重绘 / Tab 切换

import { store, loadAll, hasProfile } from './store.js';
import { isSignedIn, signOut, friendlyError } from './supabase.js';
import { setRenderer, rerender } from './bus.js';
import { icon } from './ui.js';
import { esc } from './util.js';
import { renderAuth } from './views/auth.js';
import { renderOnboarding } from './views/onboarding.js';
import { renderChat } from './views/chat.js';
import { renderRecord } from './views/record.js';
import { renderHealth } from './views/health.js';
import { renderMe } from './views/me.js';

const app = document.getElementById('app');

// 启动期 UI 状态
store.ui.booting = true;
store.ui.bootError = '';
store.ui.sending = false;
store.ui.visionBusy = false;
store.ui.voiceMode = false;

function applyTheme() {
  const pref = store.settings.theme || 'auto';
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const dark = pref === 'dark' || (pref === 'auto' && !!mq && mq.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#0C0C0E' : '#F2F2F5');
}

function render() {
  applyTheme();

  if (!isSignedIn()) {
    store.ui.booting = false;
    store.ui.bootError = '';
    renderAuth(app);
    return;
  }

  if (store.ui.booting) {
    app.innerHTML = '<div class="center-screen"><div class="spinner"></div><p class="muted">正在打开…</p></div>';
    return;
  }

  if (store.ui.bootError) {
    app.innerHTML = `<div class="center-screen">
      <span class="error-logo">${icon('info')}</span>
      <p class="error-text">${esc(store.ui.bootError)}</p>
      <button type="button" class="btn btn-primary" id="boot-retry">再试一次</button>
      <button type="button" class="btn btn-ghost" id="boot-logout">退出登录</button>
    </div>`;
    app.querySelector('#boot-retry')?.addEventListener('click', () => boot());
    app.querySelector('#boot-logout')?.addEventListener('click', async () => {
      await signOut();
      store.profile = null;
      store.intake = []; store.activity = []; store.water = []; store.body = [];
      store.energy = {}; store.health = {}; store.chat = []; store.loaded = false;
      store.ui.bootError = '';
      store.ui.tab = 'chat';
      rerender();
    });
    return;
  }

  if (!hasProfile()) {
    renderOnboarding(app);
    return;
  }

  switch (store.ui.tab) {
    case 'record': renderRecord(app); break;
    case 'health': renderHealth(app); break;
    case 'me': renderMe(app); break;
    default: renderChat(app);
  }
}

async function boot() {
  store.ui.booting = true;
  store.ui.bootError = '';
  rerender();
  if (!isSignedIn()) {
    store.ui.booting = false;
    rerender();
    return;
  }
  try {
    await loadAll();
  } catch (e) {
    store.ui.bootError = friendlyError(e);
  }
  store.ui.booting = false;
  rerender();
}

// 底部 Tab：委托到 #app（结构每次重画都会换，监听器在 #app 上常驻）
app.addEventListener('click', (ev) => {
  const tabBtn = ev.target.closest('[data-tab]');
  if (!tabBtn) return;
  const tab = tabBtn.dataset.tab;
  if (store.ui.tab === tab) {
    const c = app.querySelector('#view-content');
    if (c && tab !== 'chat') c.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  store.ui.tab = tab;
  rerender();
});

// 跟随系统外观切换
try {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener?.('change', () => {
    if ((store.settings.theme || 'auto') === 'auto') applyTheme();
  });
} catch { /* 老浏览器忽略 */ }

setRenderer(render);
boot();
