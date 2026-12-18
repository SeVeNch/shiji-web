// 日食记网页版 · 记录 tab：月历（一格一天的能量环）+ 选中那天的完整详情 + 记一笔/改/删

import {
  store, SLOTS, MEAL_TYPES, mealLabel, slotOfMeal, defaultMealForSlot,
  intakeOfDay, activityOfDay, intakeTotalOfDay, waterTotalOfDay,
  activeKcalOfDay, manualKcalOfDay, burnKcal, waterTarget, basalKcal,
  ringInfo, noActivity, mealDone, todayKey,
  addIntake, updateIntake, deleteIntake, restoreIntake,
  addActivity, updateActivity, deleteActivity, restoreActivity,
} from '../store.js';
import { openWaterSheet } from './water.js';
import { shellHtml } from './shell.js';
import { rerender } from '../bus.js';
import { friendlyError } from '../supabase.js';
import { icon, iconSolid, openSheet, closeSheet, openConfirm, toast } from '../ui.js';
import {
  esc, dayKeyOf, noonOfDayKey, fmtMonthDay, monthTitle,
  toLocalInputValue, fromLocalInputValue, round0, naturalDayKey,
} from '../util.js';

// MARK: - 页面

export function renderRecord(app) {
  const selected = store.ui.selectedDayKey || todayKey();
  const content = `<div class="record-page">
    ${calendarSectionHtml()}
    ${detailHtml(selected)}
    ${historyEntryHtml()}
  </div>`;
  app.innerHTML = shellHtml({ title: '记录', content, active: 'record' });
  bindRecord(app);
  attachAutoCollapse(app);
}

function calendarSectionHtml() {
  if (store.ui.calCollapsed) return collapsedSummaryHtml();
  return `<div class="cal-wrap">${monthHeaderHtml()}${weekdaysHtml()}${gridHtml()}${legendHtml()}</div>`;
}

function monthHeaderHtml() {
  const month = store.ui.calMonth || new Date();
  const now = new Date();
  const isCurrentMonth = month.getFullYear() === now.getFullYear() && month.getMonth() === now.getMonth();
  return `<div class="month-header">
    <button type="button" class="cal-arrow" id="cal-prev" aria-label="上个月">${icon('chevronLeft')}</button>
    <button type="button" class="month-title" id="cal-collapse" aria-label="收起月历">
      <span>${esc(monthTitle(month))}</span>${icon('chevronUp')}
    </button>
    <button type="button" class="cal-arrow" id="cal-next" aria-label="下个月" ${isCurrentMonth ? 'disabled' : ''}>${icon('chevronRight')}</button>
  </div>`;
}

function collapsedSummaryHtml() {
  const month = store.ui.calMonth || new Date();
  const sel = store.ui.selectedDayKey || todayKey();
  return `<button type="button" class="card collapsed-summary" id="cal-expand" aria-label="展开月历">
    ${icon('calendar', 'muted')}
    <span class="cs-month">${esc(monthTitle(month))}</span>
    <span class="muted cs-sel">· 选中 ${fmtMonthDay(noonOfDayKey(sel))}</span>
    <span class="grow"></span>
    ${icon('chevronDown', 'faint')}
  </button>`;
}

function weekdaysHtml() {
  return `<div class="weekdays" aria-hidden="true">${['一', '二', '三', '四', '五', '六', '日'].map(w => `<span>${w}</span>`).join('')}</div>`;
}

function monthWeeks(month) {
  const y = month.getFullYear();
  const m = month.getMonth();
  const first = new Date(y, m, 1);
  const firstIndex = (first.getDay() + 6) % 7; // 周一 = 0
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const tk = todayKey();
  const now = Date.now();
  const cells = [];
  for (let i = 0; i < firstIndex; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(y, m, d);
    const key = naturalDayKey(date);
    cells.push({ date, key, isToday: key === tk, isFuture: date.getTime() > now });
  }
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

const RING_VAR = {
  deficit: '--deficit',
  surplus: '--surplus',
  surplusDeep: '--surplus-deep',
  surplusMax: '--surplus-max',
  ink3: '--track',
};

function gridHtml() {
  const weeks = monthWeeks(store.ui.calMonth || new Date());
  const selected = store.ui.selectedDayKey || todayKey();
  return `<div class="cal-grid">${weeks.map(week =>
    `<div class="cal-week">${week.map(cell => dayCellHtml(cell, selected)).join('')}</div>`).join('')}</div>`;
}

function dayCellHtml(cell, selected) {
  if (!cell) return '<div class="day-cell empty" aria-hidden="true"></div>';
  const { date, key, isToday: today, isFuture } = cell;
  const sel = key === selected;
  const info = ringInfo(key);
  const hasDot = noActivity(key);
  const R = 15;
  const C = 2 * Math.PI * R;
  const dash = info.hasData ? C * info.progress : 0;
  const ringVar = RING_VAR[info.color] || '--deficit';
  return `<button type="button" class="day-cell ${sel ? 'selected' : ''} ${today ? 'today' : ''} ${isFuture ? 'future' : ''}" data-day="${key}" ${isFuture ? 'disabled' : ''} aria-label="${fmtMonthDay(date)}${sel ? '，已选中' : ''}" aria-pressed="${sel}">
    <span class="day-ring">
      <svg viewBox="0 0 40 40" aria-hidden="true">
        ${sel ? '<circle cx="20" cy="20" r="19" fill="none" stroke="var(--accent)" stroke-width="2"/>' : ''}
        <circle cx="20" cy="20" r="15" fill="none" stroke="${isFuture ? 'transparent' : 'var(--line)'}" stroke-width="4"/>
        ${info.hasData ? `<circle cx="20" cy="20" r="15" fill="none" stroke="var(${ringVar})" stroke-width="4" stroke-linecap="round" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${(C - dash).toFixed(2)}" transform="rotate(-90 20 20)"/>` : ''}
      </svg>
      <span class="day-num">${date.getDate()}</span>
    </span>
    <span class="day-dot ${hasDot ? 'on' : ''}"></span>
  </button>`;
}

const LEGEND = [
  ['--deficit', '有结余'],
  ['--surplus', '超一点'],
  ['--surplus-deep', '超挺多'],
  ['--surplus-max', '超很多'],
  ['--ink3', '没记录'],
];

function legendHtml() {
  return `<div class="legend">${LEGEND.map(([v, t]) => `<span class="legend-item"><i style="background:var(${v})"></i>${t}</span>`).join('')}</div>`;
}

// MARK: - 选中那天的详情（对应 iOS RecordDayDetailView）

function detailHtml(dayKey) {
  const isToday = dayKey === todayKey();
  const recs = intakeOfDay(dayKey);
  const intake = intakeTotalOfDay(dayKey);
  const burn = burnKcal(dayKey);
  const waterTotal = waterTotalOfDay(dayKey);
  const target = waterTarget();
  const drank = waterTotal > 0;

  const doneMeals = ['breakfast', 'lunch', 'dinner'].filter(s => mealDone(dayKey, s)).length;
  const completed = doneMeals + (drank ? 1 : 0);
  const checklistText = completed === 4
    ? (isToday ? '今日 4 项已打卡' : '这天 4 项已打卡')
    : `已完成 ${completed} 项`;

  return `<div class="detail">
    <div class="day-head">
      <h2>${fmtMonthDay(noonOfDayKey(dayKey))}</h2>
      ${isToday ? '<span class="pill">今天</span>' : ''}
    </div>

    <div class="card checklist">
      <div class="check-head">
        <span class="card-title">${isToday ? '今日清单' : '当日清单'}</span>
        <span class="check-count ${completed === 4 ? 'done' : ''}">${checklistText}</span>
      </div>
      ${['breakfast', 'lunch', 'dinner'].map(s => checkRowHtml(s, dayKey)).join('')}
      <div class="hr"></div>
      ${waterRowHtml(drank)}
    </div>

    ${energyCardHtml({ dayKey, intake, burn, isToday })}

    ${waterCardHtml({ waterTotal, target, isToday })}

    <div class="meal-cards">${SLOTS.map(s => mealCardHtml(s, recs)).join('')}</div>

    ${activityCardHtml(dayKey)}
  </div>`;
}

function checkRowHtml(slotValue, dayKey) {
  const slot = SLOTS.find(s => s.value === slotValue);
  const done = mealDone(dayKey, slotValue);
  return `<button type="button" class="check-row" data-add-slot="${slotValue}">
    ${icon(slot.icon, done ? 'accent' : 'faint')}
    <span class="check-label ${done ? 'done' : ''}">${slot.label}</span>
    <span class="grow"></span>
    ${checkMarkHtml(done)}
  </button>`;
}

function waterRowHtml(drank) {
  return `<button type="button" class="check-row" data-open-water="1">
    ${iconSolid('drop', drank ? 'accent' : 'faint')}
    <span class="check-label ${drank ? 'done' : ''}">喝水</span>
    <span class="grow"></span>
    ${checkMarkHtml(drank)}
  </button>`;
}

function checkMarkHtml(done) {
  return `<span class="check-mark ${done ? 'done' : ''}" aria-hidden="true">${done ? icon('check') : ''}</span>`;
}

function energyCardHtml({ intake, burn, isToday }) {
  const diff = intake - burn;
  const hasBurn = burn > 0;
  let barVar = '--deficit';
  if (diff > 0 && hasBurn) {
    const over = diff / burn;
    barVar = over <= 0.2 ? '--surplus' : (over <= 0.5 ? '--surplus-deep' : '--surplus-max');
  }
  const phraseVar = diff > 0 ? barVar : (diff < 0 ? '--deficit' : '--ink');
  const label = !hasBurn ? '还没记' : (diff > 0 ? '已超' : (diff < 0 ? '还能吃' : '刚好持平'));
  const value = !hasBurn ? '—' : String(Math.round(Math.abs(diff)));
  const progress = hasBurn ? Math.min(Math.max(intake / burn, 0), 1) : 0;
  const intakeDanger = intake > 5000;
  return `<button type="button" class="card energy-card" data-energy-info="1" aria-label="摄入 ${round0(intake)} 大卡，消耗 ${round0(burn)} 大卡">
    <div class="energy-top">
      <div class="metric left">
        <div class="m-label">摄入</div>
        <div class="m-value ${intakeDanger ? 'danger' : ''}">${round0(Math.min(intake, 9999))}</div>
      </div>
      <div class="energy-mid">
        <div class="m-label" style="color:var(${phraseVar})">${label}</div>
        <div class="balance"><span class="balance-num" style="color:var(${phraseVar})">${value}</span><span class="unit">大卡</span></div>
      </div>
      <div class="metric right">
        <div class="m-label">消耗</div>
        <div class="m-value">${round0(burn)}</div>
      </div>
    </div>
    <div class="progress"><div class="progress-fill ${progress > 0 ? 'on' : ''}" style="width:${(progress * 100).toFixed(1)}%; background:var(${barVar})"></div></div>
  </button>`;
}

function waterCardHtml({ waterTotal, target, isToday }) {
  const ratio = target > 0 ? Math.min(Math.max(waterTotal / target, 0), 1) : 0;
  const left = target - Math.round(waterTotal);
  const hint = left <= 0
    ? (isToday ? '今天的目标已经达成' : '这天的目标已经达成')
    : `还差 ${left} 毫升`;
  return `<div class="card water-card">
    <button type="button" class="water-main" data-open-water="1">
      <div class="water-top">
        <span class="water-label">${iconSolid('drop', 'accent')}<span>喝水</span></span>
        <span class="grow"></span>
        <span class="muted sm">${round0(waterTotal)} / ${target} 毫升</span>
      </div>
      <div class="progress"><div class="progress-fill accent ${ratio > 0 ? 'on' : ''}" style="width:${(ratio * 100).toFixed(1)}%"></div></div>
      <div class="muted sm">${hint}</div>
    </button>
    <button type="button" class="water-plus" data-open-water="1" aria-label="记喝水">${icon('plus')}</button>
  </div>`;
}

function shortName(name) {
  const chars = Array.from(String(name || ''));
  return chars.length > 3 ? chars.slice(0, 3).join('') + '…' : chars.join('');
}

function mealCardHtml(slot, recs) {
  const items = recs
    .filter(r => slotOfMeal(r.meal_type) === slot.value)
    .sort((a, b) => new Date(a.eaten_at) - new Date(b.eaten_at));
  if (!items.length) {
    return `<button type="button" class="card meal-empty" data-add-slot="${slot.value}">
      <span class="dash-box">${icon('plus')}</span>
      <span class="meal-empty-text">点这里记${slot.label}</span>
    </button>`;
  }
  const subtotal = items.reduce((s, r) => s + (Number(r.kcal) || 0), 0);
  return `<div class="card meal-card">
    <div class="meal-head">
      <span class="card-title">${slot.label}</span>
      <span class="grow"></span>
      <span class="muted sm">${round0(subtotal)} 大卡</span>
      <button type="button" class="add-circle" data-add-slot="${slot.value}" aria-label="记${slot.label}">${icon('plus')}</button>
    </div>
    <div class="meal-chips">${items.slice().reverse().map(r => `
      <button type="button" class="meal-chip" data-edit-intake="${r.id}">
        <span class="chip-box">${esc(shortName(r.food_name))}</span>
        ${slot.value === 'snack' ? `<span class="chip-cat">${esc(mealLabel(r.meal_type))}</span>` : ''}
      </button>`).join('')}</div>
  </div>`;
}

function activityCardHtml(dayKey) {
  const list = activityOfDay(dayKey).slice().sort((a, b) => new Date(a.occurred_at) - new Date(b.occurred_at));
  if (!list.length) {
    return `<div class="card activity-empty">
      ${icon('run', 'muted')}
      <span class="activity-label">运动</span>
      <span class="grow"></span>
      <button type="button" class="add-circle" data-add-activity="1" aria-label="记运动">${icon('plus')}</button>
    </div>`;
  }
  const total = list.reduce((s, a) => s + (Number(a.kcal) || 0), 0);
  return `<div class="card activity-card">
    <div class="meal-head">
      <span class="card-title">运动</span>
      <span class="grow"></span>
      <span class="muted sm">${list.length} 项 · ${round0(total)} 大卡</span>
      <button type="button" class="add-circle" data-add-activity="1" aria-label="记运动">${icon('plus')}</button>
    </div>
    <div class="meal-chips">${list.slice().reverse().map(a => `
      <button type="button" class="act-chip" data-edit-activity="${a.id}">
        <span class="act-name">${esc(a.name)}</span>
        <span class="act-detail">${round0(a.kcal)} 大卡</span>
      </button>`).join('')}</div>
  </div>`;
}

function historyEntryHtml() {
  return `<button type="button" class="card row-btn history-entry" id="open-history">
    ${icon('list', 'muted')}<span>查看每日记录</span><span class="grow"></span>${icon('chevronRight', 'faint')}
  </button>`;
}

// MARK: - 事件

function bindRecord(app) {
  const page = app.querySelector('.record-page');
  if (!page) return;
  page.addEventListener('click', (ev) => {
    const day = ev.target.closest('[data-day]');
    if (day) {
      if (day.disabled) return;
      store.ui.selectedDayKey = day.dataset.day;
      rerender();
      return;
    }
    if (ev.target.closest('#cal-prev')) { moveMonth(-1); return; }
    if (ev.target.closest('#cal-next')) { moveMonth(1); return; }
    if (ev.target.closest('#cal-collapse')) { store.ui.calCollapsed = true; rerender(); return; }
    if (ev.target.closest('#cal-expand')) { store.ui.calCollapsed = false; rerender(); return; }
    if (ev.target.closest('[data-open-water]')) { openWaterSheet(); return; }
    if (ev.target.closest('[data-energy-info]')) { showEnergyInfo(); return; }
    const addSlot = ev.target.closest('[data-add-slot]');
    if (addSlot) { openIntakeSheet({ slot: addSlot.dataset.addSlot }); return; }
    const editIntake = ev.target.closest('[data-edit-intake]');
    if (editIntake) { openIntakeSheet({ recordId: editIntake.dataset.editIntake }); return; }
    if (ev.target.closest('[data-add-activity]')) { openActivitySheet({}); return; }
    const editAct = ev.target.closest('[data-edit-activity]');
    if (editAct) { openActivitySheet({ recordId: editAct.dataset.editActivity }); return; }
    if (ev.target.closest('#open-history')) { openHistorySheet(); }
  });
}

function moveMonth(delta) {
  const cur = store.ui.calMonth || new Date();
  const next = new Date(cur.getFullYear(), cur.getMonth() + delta, 1);
  const now = new Date();
  const nowMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  if (next > nowMonth) return;
  store.ui.calMonth = next;
  rerender();
}

/** 详情区滚到月历上沿时自动收起月历（只自动收，不自动展开；展开只认点摘要行）。 */
function attachAutoCollapse(app) {
  if (store.ui.calCollapsed) return;
  const content = app.querySelector('#view-content');
  const wrap = app.querySelector('.cal-wrap');
  if (!content || !wrap) return;
  const trigger = Math.max(140, wrap.offsetHeight - 90);
  let raf = 0;
  content.addEventListener('scroll', () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!store.ui.calCollapsed && content.scrollTop > trigger) {
        store.ui.calCollapsed = true;
        rerender();
      }
    });
  }, { passive: true });
}

function showEnergyInfo() {
  const dayKey = store.ui.selectedDayKey || todayKey();
  const isToday = dayKey === todayKey();
  const activeMissing = activeKcalOfDay(dayKey) <= 0 && manualKcalOfDay(dayKey) <= 0;
  let text;
  if (activeMissing) {
    text = isToday
      ? '今天没有读到活动数据。可能是 iOS 端没授权健康权限，也可能今天没戴表；消耗只算了基础代谢。'
      : '这天没有读到活动数据。可能是 iOS 端没授权健康权限，也可能那天没戴表；消耗只算了基础代谢。';
  } else {
    const basal = round0(basalKcal());
    const basalText = store.settings.basalProrated
      ? `基础（按已过时长折算，全天 ${basal}）`
      : `基础（按全天算 ${basal}）`;
    text = `消耗 = ${basalText} + 手表活动 + 手动填的运动量${isToday ? '，算到此刻为止' : ''}。`;
  }
  openConfirm({ title: text, buttons: [{ label: '好', value: 'ok' }] });
}

// MARK: - 记一笔 / 改一条进食

let intakeDraft = null;

function mealOptionsForSlot(slot, current) {
  const base = MEAL_TYPES.filter(m => m.slot === slot);
  const list = base.slice();
  if (current && !list.some(m => m.value === current)) {
    list.push({ value: current, label: mealLabel(current), slot });
  }
  return list;
}

function openIntakeSheet({ slot, recordId } = {}) {
  if (recordId) {
    const rec = store.intake.find(r => r.id === recordId && !r.deleted_at);
    if (!rec) return;
    intakeDraft = {
      id: rec.id,
      slot: slotOfMeal(rec.meal_type),
      meal: rec.meal_type,
      name: rec.food_name || '',
      kcalText: String(round0(rec.kcal)),
      gramsText: Number(rec.grams) > 0 ? String(Math.round(Number(rec.grams))) : '',
      at: new Date(rec.eaten_at),
      saving: false,
      error: '',
    };
  } else {
    const s = slot || 'snack';
    const sel = store.ui.selectedDayKey || todayKey();
    intakeDraft = {
      id: null,
      slot: s,
      meal: defaultMealForSlot(s),
      name: '',
      kcalText: '',
      gramsText: '',
      at: sel === todayKey() ? new Date() : noonOfDayKey(sel),
      saving: false,
      error: '',
    };
  }
  showIntakeSheet();
}

function showIntakeSheet() {
  const d = intakeDraft;
  if (!d) return;
  const opts = mealOptionsForSlot(d.slot, d.meal);
  const slotLabel = SLOTS.find(s => s.value === d.slot)?.label || '一笔';
  const body = `<div class="form-sheet">
    <label class="field">
      <span class="field-label">吃的什么</span>
      <input class="input" id="in-name" placeholder="如：红烧肉" value="${esc(d.name)}" autocomplete="off">
    </label>
    <div class="field-row">
      <label class="field grow">
        <span class="field-label">热量</span>
        <div class="unit-input"><input class="input" id="in-kcal" inputmode="decimal" placeholder="如：480" value="${esc(d.kcalText)}"><span>大卡</span></div>
      </label>
      <label class="field grow">
        <span class="field-label">份量（可不填）</span>
        <div class="unit-input"><input class="input" id="in-grams" inputmode="numeric" placeholder="100" value="${esc(d.gramsText)}"><span>克</span></div>
      </label>
    </div>
    ${opts.length > 1 ? `<label class="field">
      <span class="field-label">哪一顿</span>
      <select class="select" id="in-meal">${opts.map(m => `<option value="${esc(m.value)}" ${m.value === d.meal ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select>
    </label>` : ''}
    <label class="field">
      <span class="field-label">什么时候吃的</span>
      <input class="input" id="in-at" type="datetime-local" value="${toLocalInputValue(d.at)}">
    </label>
    ${d.error ? `<div class="form-msg error" role="alert">${esc(d.error)}</div>` : ''}
    <div class="sheet-btns">
      <button type="button" class="btn btn-primary btn-block" id="in-save" ${d.saving ? 'disabled' : ''}>${d.saving ? '正在保存…' : '保存'}</button>
      ${d.id ? `<button type="button" class="btn btn-danger-ghost btn-block" id="in-delete">删除这条记录</button>` : ''}
    </div>
  </div>`;
  openSheet({
    title: d.id ? '这条记录' : `记${slotLabel}`,
    body,
    onOpen: (root) => bindIntakeSheet(root.querySelector('.sheet-body')),
  });
}

function bindIntakeSheet(body) {
  if (!body) return;
  body.addEventListener('input', (ev) => {
    const t = ev.target;
    if (!intakeDraft) return;
    if (t.id === 'in-name') intakeDraft.name = t.value;
    else if (t.id === 'in-kcal') intakeDraft.kcalText = t.value;
    else if (t.id === 'in-grams') intakeDraft.gramsText = t.value;
  });
  body.addEventListener('change', (ev) => {
    const t = ev.target;
    if (!intakeDraft) return;
    if (t.id === 'in-meal') intakeDraft.meal = t.value;
    else if (t.id === 'in-at') intakeDraft.at = fromLocalInputValue(t.value);
  });
  body.addEventListener('click', async (ev) => {
    if (!intakeDraft) return;
    if (ev.target.closest('#in-save')) { await saveIntake(); return; }
    if (ev.target.closest('#in-delete')) await askDeleteIntake();
  });
}

async function saveIntake() {
  const d = intakeDraft;
  if (!d || d.saving) return;
  const name = d.name.trim();
  const kcal = Number(d.kcalText);
  const gramsRaw = String(d.gramsText).trim();
  const grams = gramsRaw === '' ? 0 : Number(gramsRaw);
  if (!name) { d.error = '写一下吃了什么'; showIntakeSheet(); return; }
  if (!(kcal > 0 && kcal <= 9999)) { d.error = '热量填一个 0 到 9999 之间的数字'; showIntakeSheet(); return; }
  if (gramsRaw !== '' && !(grams > 0 && grams <= 9999)) { d.error = '份量填克数，不填也行'; showIntakeSheet(); return; }
  d.saving = true;
  d.error = '';
  const btn = document.querySelector('#in-save');
  if (btn) { btn.disabled = true; btn.textContent = '正在保存…'; }
  try {
    if (d.id) {
      await updateIntake(d.id, {
        food_name: name,
        kcal: Math.round(kcal),
        grams: grams > 0 ? grams : 100,
        meal_type: d.meal,
        eaten_at: d.at.toISOString(),
      });
    } else {
      await addIntake({
        foodName: name,
        grams: grams > 0 ? grams : null,
        kcal: Math.round(kcal),
        mealType: d.meal,
        eatenAt: d.at,
        source: 'manual',
      });
    }
    intakeDraft = null;
    closeSheet();
    rerender();
  } catch (e) {
    d.saving = false;
    d.error = '没存上：' + friendlyError(e);
    showIntakeSheet();
  }
}

async function askDeleteIntake() {
  const d = intakeDraft;
  if (!d || !d.id) return;
  const id = d.id;
  const label = `「${d.name.trim() || '这条记录'}」${round0(Number(d.kcalText) || 0)} 大卡`;
  const choice = await openConfirm({
    title: '删掉这条记录？',
    message: `${label}。删了之后当天的摄入和月历环会跟着变。`,
    buttons: [
      { label: '删除', value: 'del', style: 'danger' },
      { label: '取消', value: 'cancel', style: 'cancel' },
    ],
  });
  if (!intakeDraft) return;
  if (choice !== 'del') { showIntakeSheet(); return; }
  try {
    await deleteIntake(id);
    intakeDraft = null;
    closeSheet();
    rerender();
    toast('已删除这条记录', {
      actionLabel: '撤销',
      onAction: async () => {
        try { await restoreIntake(id); rerender(); }
        catch (e) { toast('撤销失败：' + friendlyError(e)); }
      },
    });
  } catch (e) {
    intakeDraft.error = '没删掉：' + friendlyError(e);
    showIntakeSheet();
  }
}

// MARK: - 记一笔 / 改一条运动

let actDraft = null;

function openActivitySheet({ recordId } = {}) {
  if (recordId) {
    const rec = store.activity.find(r => r.id === recordId && !r.deleted_at);
    if (!rec) return;
    actDraft = {
      id: rec.id,
      name: rec.name || '',
      kcalText: String(round0(rec.kcal)),
      at: new Date(rec.occurred_at),
      saving: false,
      error: '',
    };
  } else {
    const sel = store.ui.selectedDayKey || todayKey();
    actDraft = {
      id: null,
      name: '',
      kcalText: '',
      at: sel === todayKey() ? new Date() : noonOfDayKey(sel),
      saving: false,
      error: '',
    };
  }
  showActivitySheet();
}

function showActivitySheet() {
  const d = actDraft;
  if (!d) return;
  const body = `<div class="form-sheet">
    <div class="muted sm">手动记一笔运动。没带手表或没授权健康时，估个消耗。</div>
    <label class="field">
      <span class="field-label">做了什么</span>
      <input class="input" id="ac-name" placeholder="如：跑步" value="${esc(d.name)}" autocomplete="off">
    </label>
    <label class="field">
      <span class="field-label">大概消耗</span>
      <div class="unit-input"><input class="input" id="ac-kcal" inputmode="numeric" placeholder="300" value="${esc(d.kcalText)}"><span>大卡</span></div>
    </label>
    <label class="field">
      <span class="field-label">什么时候</span>
      <input class="input" id="ac-at" type="datetime-local" value="${toLocalInputValue(d.at)}">
    </label>
    ${d.error ? `<div class="form-msg error" role="alert">${esc(d.error)}</div>` : ''}
    <div class="sheet-btns">
      <button type="button" class="btn btn-primary btn-block" id="ac-save" ${d.saving ? 'disabled' : ''}>${d.saving ? '正在保存…' : '保存'}</button>
      ${d.id ? `<button type="button" class="btn btn-danger-ghost btn-block" id="ac-delete">删除这条记录</button>` : ''}
    </div>
  </div>`;
  openSheet({
    title: d.id ? '运动记录' : '手动记运动',
    body,
    onOpen: (root) => bindActivitySheet(root.querySelector('.sheet-body')),
  });
}

function bindActivitySheet(body) {
  if (!body) return;
  body.addEventListener('input', (ev) => {
    const t = ev.target;
    if (!actDraft) return;
    if (t.id === 'ac-name') actDraft.name = t.value;
    else if (t.id === 'ac-kcal') actDraft.kcalText = t.value;
  });
  body.addEventListener('change', (ev) => {
    if (actDraft && ev.target.id === 'ac-at') actDraft.at = fromLocalInputValue(ev.target.value);
  });
  body.addEventListener('click', async (ev) => {
    if (!actDraft) return;
    if (ev.target.closest('#ac-save')) { await saveActivityFlow(); return; }
    if (ev.target.closest('#ac-delete')) await askDeleteActivity();
  });
}

async function saveActivityFlow() {
  const d = actDraft;
  if (!d || d.saving) return;
  const name = d.name.trim();
  const kcal = Number(d.kcalText);
  if (!name) { d.error = '写一下做了什么运动'; showActivitySheet(); return; }
  if (!(kcal > 0 && kcal <= 9999)) { d.error = '消耗填一个 0 到 9999 之间的数字'; showActivitySheet(); return; }
  d.error = '';
  if (!d.id) {
    const key = dayKeyOf(d.at, store.profile);
    if (activeKcalOfDay(key) > 0) {
      const c = await openConfirm({
        title: '可能重复计算',
        message: '你手填的运动会计入消耗，和手表活动叠加。要仍然保存吗？',
        buttons: [
          { label: '仍然保存', value: 'go' },
          { label: '取消', value: 'cancel', style: 'cancel' },
        ],
      });
      if (!actDraft) return;
      if (c !== 'go') { showActivitySheet(); return; }
    }
  }
  await persistActivity();
}

async function persistActivity() {
  const d = actDraft;
  if (!d) return;
  d.saving = true;
  const btn = document.querySelector('#ac-save');
  if (btn) { btn.disabled = true; btn.textContent = '正在保存…'; }
  try {
    if (d.id) {
      await updateActivity(d.id, {
        name: d.name.trim(),
        kcal: Math.round(Number(d.kcalText)),
        occurred_at: d.at.toISOString(),
      });
    } else {
      await addActivity({
        name: d.name.trim(),
        kcal: Math.round(Number(d.kcalText)),
        occurredAt: d.at,
        source: 'manual',
      });
    }
    actDraft = null;
    closeSheet();
    rerender();
  } catch (e) {
    d.saving = false;
    d.error = '没存上：' + friendlyError(e);
    showActivitySheet();
  }
}

async function askDeleteActivity() {
  const d = actDraft;
  if (!d || !d.id) return;
  const id = d.id;
  const choice = await openConfirm({
    title: '删掉这条运动？',
    message: `「${d.name.trim() || '运动'}」${round0(Number(d.kcalText) || 0)} 大卡。删了之后当天的消耗会跟着变。`,
    buttons: [
      { label: '删除', value: 'del', style: 'danger' },
      { label: '取消', value: 'cancel', style: 'cancel' },
    ],
  });
  if (!actDraft) return;
  if (choice !== 'del') { showActivitySheet(); return; }
  try {
    await deleteActivity(id);
    actDraft = null;
    closeSheet();
    rerender();
    toast('已删除这条运动', {
      actionLabel: '撤销',
      onAction: async () => {
        try { await restoreActivity(id); rerender(); }
        catch (e) { toast('撤销失败：' + friendlyError(e)); }
      },
    });
  } catch (e) {
    actDraft.error = '没删掉：' + friendlyError(e);
    showActivitySheet();
  }
}

// MARK: - 每日记录（历史入口）

function openHistorySheet() {
  const days = new Set();
  for (const r of store.intake) if (!r.deleted_at) days.add(r.day_key);
  for (const r of store.water) if (!r.deleted_at) days.add(r.day_key);
  for (const r of store.activity) if (!r.deleted_at) days.add(r.day_key);
  const keys = [...days].sort().reverse().slice(0, 120);

  const body = `<div class="hist-list">${keys.length ? keys.map(k => {
    const inc = intakeTotalOfDay(k);
    const burn = burnKcal(k, { partial: false });
    const water = waterTotalOfDay(k);
    return `<button type="button" class="hist-row" data-hist-day="${k}">
      <span class="hist-main">
        <span class="hist-date">${fmtMonthDay(noonOfDayKey(k))}</span>
        <span class="muted sm">摄入 ${round0(inc)} · 消耗 ${round0(burn)}${water > 0 ? ` · 喝水 ${round0(water)}` : ''}</span>
      </span>
      ${icon('chevronRight', 'faint')}
    </button>`;
  }).join('') : '<div class="muted empty-line">还没有记录</div>'}</div>`;

  openSheet({
    title: '每日记录',
    body,
    onOpen: (root) => {
      root.querySelector('.sheet-body')?.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-hist-day]');
        if (!b) return;
        const k = b.dataset.histDay;
        store.ui.selectedDayKey = k;
        const d = noonOfDayKey(k);
        store.ui.calMonth = new Date(d.getFullYear(), d.getMonth(), 1);
        store.ui.calCollapsed = false;
        closeSheet();
        store.ui.tab = 'record';
        rerender();
      });
    },
  });
}
