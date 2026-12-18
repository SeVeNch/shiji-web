// 日食记网页版 · 首次引导（性别 / 生日 / 身高 / 体重 → 基础消耗）

import { store, computeBasal, saveOnboarding, fullAge } from '../store.js';
import { rerender } from '../bus.js';
import { esc, naturalDayKey } from '../util.js';

let step = 0;
let sex = 'male';
let birth = '';
let height = '';
let weight = '';
let busy = false;
let error = '';
let basal = 0;

function parseBirth() {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birth)) return null;
  const d = new Date(`${birth}T12:00:00`);
  return isNaN(d.getTime()) ? null : d;
}

function validateProfile() {
  const b = parseBirth();
  if (!b) return '请填写出生日期';
  const age = fullAge(b);
  if (age < 10 || age > 100) return '出生日期不太对，检查一下';
  const h = Number(height);
  if (!(h >= 100 && h <= 250)) return '身高填 100 到 250 之间的厘米数';
  const w = Number(weight);
  if (!(w >= 20 && w <= 300)) return '体重填 20 到 300 之间的公斤数';
  return '';
}

export function renderOnboarding(app) {
  if (step === 0) renderProfileStep(app);
  else renderBasalStep(app);
}

function stepsHtml() {
  return `<div class="steps" aria-hidden="true">
    <span class="step-bar on"></span>
    <span class="step-bar ${step >= 1 ? 'on' : ''}"></span>
  </div>`;
}

function renderProfileStep(app) {
  app.innerHTML = `
  <div class="onboard-screen">
    <div class="onboard-inner">
      ${stepsHtml()}
      <form class="onboard-body" id="ob-form" novalidate>
        <h1 class="page-title">先填一下你的基本情况</h1>
        <p class="muted sm">这些只用来算基础消耗，存在你的云端账号里。</p>
        <div class="field">
          <span class="field-label">性别</span>
          <div class="seg" role="group" aria-label="性别">
            <button type="button" class="seg-btn ${sex === 'male' ? 'on' : ''}" data-sex="male">男</button>
            <button type="button" class="seg-btn ${sex === 'female' ? 'on' : ''}" data-sex="female">女</button>
          </div>
        </div>
        <label class="field">
          <span class="field-label">出生日期</span>
          <input class="input" id="ob-birth" type="date" min="1900-01-01" max="${naturalDayKey(new Date())}" value="${esc(birth)}">
        </label>
        <label class="field">
          <span class="field-label">身高</span>
          <div class="unit-input"><input class="input" id="ob-height" inputmode="numeric" placeholder="172" value="${esc(height)}"><span>厘米</span></div>
        </label>
        <label class="field">
          <span class="field-label">体重</span>
          <div class="unit-input"><input class="input" id="ob-weight" inputmode="decimal" placeholder="62.5" value="${esc(weight)}"><span>公斤</span></div>
        </label>
        ${error ? `<div class="form-msg error" role="alert">${esc(error)}</div>` : ''}
        <button class="btn btn-primary btn-block" type="submit">下一步</button>
      </form>
    </div>
  </div>`;

  const birthEl = app.querySelector('#ob-birth');
  const heightEl = app.querySelector('#ob-height');
  const weightEl = app.querySelector('#ob-weight');

  const read = () => {
    birth = birthEl.value;
    height = heightEl.value.trim();
    weight = weightEl.value.trim();
  };
  [birthEl, heightEl, weightEl].forEach(el => {
    el.addEventListener('input', read);
    el.addEventListener('change', read);
  });

  app.querySelectorAll('[data-sex]').forEach(btn => btn.addEventListener('click', () => {
    read();
    sex = btn.dataset.sex;
    rerender();
  }));

  app.querySelector('#ob-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    read();
    const err = validateProfile();
    if (err) { error = err; rerender(); return; }
    const bmr = computeBasal(sex, parseBirth(), Number(height), Number(weight));
    if (bmr < 800 || bmr > 4000) {
      error = '算出的基础消耗不在正常范围内，请检查身高和体重';
      rerender();
      return;
    }
    error = '';
    basal = bmr;
    step = 1;
    rerender();
  });
}

function renderBasalStep(app) {
  app.innerHTML = `
  <div class="onboard-screen">
    <div class="onboard-inner">
      ${stepsHtml()}
      <div class="onboard-body bmr-step">
        <h1 class="page-title">你的静态基础消耗</h1>
        <div class="bmr-num">${basal}</div>
        <div class="muted">大卡 / 天</div>
        <p class="muted center bmr-desc">这是你什么都不做，身体一天也要消耗的热量。之后在「我的」里可以随时按最新体重重算。</p>
        ${error ? `<div class="form-msg error" role="alert">${esc(error)}</div>` : ''}
        <div class="onboard-btns">
          <button type="button" class="btn btn-primary btn-block" id="ob-finish" ${busy ? 'disabled' : ''}>${busy ? '正在保存…' : '开始使用'}</button>
          <button type="button" class="btn btn-ghost btn-block" id="ob-back" ${busy ? 'disabled' : ''}>上一步</button>
        </div>
      </div>
    </div>
  </div>`;

  app.querySelector('#ob-back').addEventListener('click', () => {
    step = 0;
    error = '';
    rerender();
  });

  app.querySelector('#ob-finish').addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    error = '';
    rerender();
    try {
      await saveOnboarding({
        sex,
        birthDate: parseBirth(),
        heightCm: Number(height),
        weightKg: Number(weight),
      });
      busy = false;
      step = 0;
      store.ui.tab = 'chat';
      rerender();
    } catch (e) {
      busy = false;
      error = '保存失败，检查一下网络后再试一次';
      rerender();
    }
  });
}
