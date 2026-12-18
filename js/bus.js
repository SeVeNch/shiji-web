// 日食记网页版 · 极简渲染总线：视图里改完状态调 rerender()，由 app.js 统一重画。

let renderer = null;

export function setRenderer(fn) { renderer = fn; }

export function rerender() {
  if (renderer) renderer();
}
