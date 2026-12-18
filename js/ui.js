// 日食记网页版 · 基础 UI：图标 / 提示条 / 底部弹层 / 对话框

const ICONS = {
  chat: '<path d="M4 5h16v11H8l-4 3V5z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  heart: '<path d="M12 20s-7-4.4-9.4-8.5C.8 8 3.2 4.5 6.6 4.5c2 0 3.6 1 4.4 2.5.8-1.5 2.4-2.5 4.4-2.5 3.4 0 5.8 3.5 4 7C17 15.6 12 20 12 20z"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13"/>',
  send: '<circle cx="12" cy="12" r="10"/><path d="M12 16.5V8M8.5 11.5 12 8l3.5 3.5"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>',
  sparkles: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>',
  seal: '<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.7 2.7L16 9.6"/>',
  flame: '<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 1.5-4.5.8 1.5 1.5 2 2.5 2 0-3 1-6 1-7.5z"/>',
  drop: '<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>',
  sunrise: '<path d="M4 18h16M7 14a5 5 0 0 1 10 0M12 3v4M5.5 7.5l1.8 1.8M18.5 7.5l-1.8 1.8"/>',
  sun: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M18.7 5.3l-1.8 1.8M7.1 16.9l-1.8 1.8"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  bag: '<path d="M6 8h12l1 12H5L6 8z"/><path d="M9 8a3 3 0 0 1 6 0"/>',
  run: '<path d="M3 12h4l2-6 4 12 2-6h6"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  chevronLeft: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
  chevronRight: '<path d="M9.5 5.5 16 12l-6.5 6.5"/>',
  chevronUp: '<path d="M5.5 14.5 12 8l6.5 6.5"/>',
  chevronDown: '<path d="M5.5 9.5 12 16l6.5-6.5"/>',
  xmark: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="M4.5 12.5 9.5 17.5 19.5 6.5"/>',
  scale: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M8 14a4 4 0 0 1 8 0"/><path d="M12 14l2-2.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5h.01"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M8 14h8"/>',
};

/** 内联 SVG 图标。 */
export function icon(name, cls = '') {
  const inner = ICONS[name] || ICONS.info;
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

/** 实心图标（勾、火苗这类需要填色的）。 */
export function iconSolid(name, cls = '') {
  const inner = ICONS[name] || ICONS.info;
  return `<svg class="ic ic-solid ${cls}" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">${inner}</svg>`;
}

// MARK: - Toast（底部浮条，可带「撤销」）

let toastTimer = null;
export function toast(message, { actionLabel, onAction, duration = 4000 } = {}) {
  let root = document.getElementById('toast-root');
  if (!root) return;
  clearTimeout(toastTimer);
  root.innerHTML = '';
  const el = document.createElement('div');
  el.className = 'toast';
  const span = document.createElement('span');
  span.textContent = message;
  el.appendChild(span);
  if (actionLabel) {
    const btn = document.createElement('button');
    btn.className = 'toast-action';
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => {
      root.innerHTML = '';
      onAction?.();
    });
    el.appendChild(btn);
  }
  root.appendChild(el);
  toastTimer = setTimeout(() => { root.innerHTML = ''; }, duration);
}

// MARK: - 底部弹层

export function openSheet({ title = '', body = '', onOpen, dismissible = true } = {}) {
  const root = document.getElementById('sheet-root');
  if (!root) return null;
  root.innerHTML = `
    <div class="sheet-backdrop" data-sheet-close="${dismissible ? '1' : ''}"></div>
    <div class="sheet-panel" role="dialog" aria-modal="true">
      <div class="sheet-head">
        <div class="sheet-title">${title}</div>
        ${dismissible ? '<button class="sheet-close" data-sheet-close="1" aria-label="关闭">' + icon('xmark') + '</button>' : ''}
      </div>
      <div class="sheet-body">${body}</div>
    </div>`;
  root.querySelectorAll('[data-sheet-close]').forEach(el => {
    el.addEventListener('click', () => { if (el.dataset.sheetClose) closeSheet(); });
  });
  document.body.classList.add('sheet-open');
  onOpen?.(root);
  return root;
}

export function closeSheet() {
  const root = document.getElementById('sheet-root');
  if (root) root.innerHTML = '';
  document.body.classList.remove('sheet-open');
}

/** 三选一之类的确认对话框（Promise 返回被点的 value；点遮罩返回 null）。 */
export function openConfirm({ title, message = '', buttons }) {
  return new Promise(resolve => {
    const btns = buttons.map((b, i) =>
      `<button class="dialog-btn ${b.style || ''}" data-i="${i}">${b.label}</button>`
    ).join('');
    const root = document.getElementById('sheet-root');
    root.innerHTML = `
      <div class="sheet-backdrop" data-dismiss="1"></div>
      <div class="dialog" role="alertdialog" aria-modal="true">
        <div class="dialog-title">${title}</div>
        ${message ? `<div class="dialog-msg">${message}</div>` : ''}
        <div class="dialog-btns">${btns}</div>
      </div>`;
    let done = false;
    const finish = (v) => {
      if (done) return; done = true;
      closeSheet();
      resolve(v);
    };
    document.body.classList.add('sheet-open');
    root.querySelector('[data-dismiss]')?.addEventListener('click', () => finish(null));
    root.querySelectorAll('.dialog-btn').forEach(b => {
      b.addEventListener('click', () => finish(buttons[Number(b.dataset.i)].value));
    });
  });
}

/** 弹层里的加载中状态。 */
export function openLoading(text = '请稍等…') {
  const root = document.getElementById('sheet-root');
  root.innerHTML = `
    <div class="sheet-backdrop"></div>
    <div class="dialog dialog-loading"><div class="spinner"></div><div class="dialog-msg">${text}</div></div>`;
  document.body.classList.add('sheet-open');
}
