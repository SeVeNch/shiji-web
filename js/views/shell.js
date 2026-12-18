// 日食记网页版 · 页面骨架（顶栏 / 内容 / 底部 Tab）

import { icon } from '../ui.js';

const TABS = [
  ['chat', '助手', 'chat'],
  ['record', '记录', 'calendar'],
  ['health', '健康', 'heart'],
  ['me', '我的', 'person'],
];

export function tabbar(active) {
  return `<nav class="tabbar" aria-label="主导航">${TABS.map(([id, label, ic]) =>
    `<button type="button" class="tab-btn ${id === active ? 'active' : ''}" data-tab="${id}" ${id === active ? 'aria-current="page"' : ''}>
      ${icon(ic)}<span>${label}</span>
    </button>`).join('')}</nav>`;
}

export function shellHtml({ title = '', left = '', right = '', content = '', composer = '', active = '', contentClass = '' }) {
  return `<div class="shell">
    <header class="topbar">
      <div class="topbar-side left">${left}</div>
      <div class="topbar-title">${title}</div>
      <div class="topbar-side right">${right}</div>
    </header>
    <main class="content ${contentClass}" id="view-content">${content}</main>
    ${composer}
    ${tabbar(active)}
  </div>`;
}
