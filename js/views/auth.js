// 日食记网页版 · 登录 / 注册（Supabase Auth 邮箱+密码，和 iOS 版同一个账号）

import { signIn, signUp, friendlyError } from '../supabase.js';
import { store, loadAll } from '../store.js';
import { rerender } from '../bus.js';
import { icon } from '../ui.js';
import { esc } from '../util.js';

let mode = 'login';      // login | signup
let busy = false;
let error = '';
let notice = '';
let email = '';
let password = '';

export function renderAuth(app) {
  const isLogin = mode === 'login';
  app.innerHTML = `
  <div class="auth-screen">
    <div class="auth-hero">
      <div class="auth-logo">${icon('seal')}</div>
      <h1>日食记</h1>
      <p>记下每一口，看懂每天的消耗与结余</p>
    </div>
    <form class="card auth-card" id="auth-form" novalidate>
      <div class="seg" role="tablist" aria-label="登录或注册">
        <button type="button" class="seg-btn ${isLogin ? 'on' : ''}" data-mode="login" role="tab" aria-selected="${isLogin}">登录</button>
        <button type="button" class="seg-btn ${!isLogin ? 'on' : ''}" data-mode="signup" role="tab" aria-selected="${!isLogin}">注册</button>
      </div>
      <label class="field">
        <span class="field-label">邮箱</span>
        <input class="input" id="auth-email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="name@example.com" value="${esc(email)}">
      </label>
      <label class="field">
        <span class="field-label">密码</span>
        <input class="input" id="auth-pass" type="password" autocomplete="${isLogin ? 'current-password' : 'new-password'}" placeholder="至少 6 位" value="${esc(password)}">
      </label>
      ${error ? `<div class="form-msg error" role="alert">${esc(error)}</div>` : ''}
      ${notice ? `<div class="form-msg notice">${esc(notice)}</div>` : ''}
      <button class="btn btn-primary btn-block" type="submit" ${busy ? 'disabled' : ''}>${busy ? '请稍等…' : (isLogin ? '登录' : '注册')}</button>
    </form>
    <p class="auth-foot">和 iOS 版共用同一个账号与云端记录<br>AI 功能用你自己的 DeepSeek Key</p>
  </div>`;

  const form = app.querySelector('#auth-form');
  const emailEl = app.querySelector('#auth-email');
  const passEl = app.querySelector('#auth-pass');

  app.querySelectorAll('[data-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      email = emailEl.value;
      password = passEl.value;
      if (mode === btn.dataset.mode) return;
      mode = btn.dataset.mode;
      error = '';
      notice = '';
      rerender();
    });
  });

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (busy) return;
    email = emailEl.value.trim();
    password = passEl.value;
    notice = '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      error = '邮箱格式不对，检查一下';
      rerender();
      return;
    }
    if (password.length < 6) {
      error = '密码至少 6 位';
      rerender();
      return;
    }
    error = '';
    busy = true;
    rerender();
    try {
      if (mode === 'login') {
        await signIn(email, password);
      } else {
        const r = await signUp(email, password);
        if (!r.signedIn) {
          busy = false;
          mode = 'login';
          notice = '注册成功，去邮箱点一下确认链接，再回来登录';
          rerender();
          return;
        }
      }
      // 已登录：交给 app 的加载流程
      busy = false;
      password = '';
      store.ui.booting = true;
      store.ui.bootError = '';
      rerender();
      try {
        await loadAll();
      } catch (err) {
        store.ui.bootError = friendlyError(err);
      }
      store.ui.booting = false;
      rerender();
    } catch (err) {
      busy = false;
      error = friendlyError(err);
      rerender();
    }
  });
}
