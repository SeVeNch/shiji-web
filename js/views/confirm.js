// 日食记网页版 · AI 解析结果确认弹层（对应 iOS AssistantConfirmView）
// 一句话拆出的多条记录逐条列出、可改可删；保存时「那天 + 那顿」已有记录的会先问追加还是替换。

import {
  store, MEAL_TYPES, mealLabel, guessMeal,
  addIntake, addWater, addActivity, deleteIntake, pushChat,
} from '../store.js';
import { openSheet, closeSheet, openConfirm, toast, icon } from '../ui.js';
import { friendlyError } from '../supabase.js';
import { rerender } from '../bus.js';
import {
  esc, uid, dayKeyOf, fmtMonthDay, noonOfDayKey,
  toLocalInputValue, fromLocalInputValue,
} from '../util.js';

let state = null; // { entries, saving, replacing, sourceText }

const KIND_NAME = { food: '吃的', water: '喝水', exercise: '运动' };

function toEditable(e) {
  const at = e.time instanceof Date ? e.time : new Date(e.time || Date.now());
  const time = isNaN(at.getTime()) ? new Date() : at;
  return {
    id: uid(),
    kind: e.kind === 'water' || e.kind === 'exercise' ? e.kind : 'food',
    foods: (Array.isArray(e.items) ? e.items : []).map(it => ({
      id: uid(),
      name: String(it?.name || ''),
      gramsText: it?.grams > 0 ? String(Math.round(it.grams)) : '',
      kcalText: it?.kcal > 0 ? String(Math.round(it.kcal)) : '',
    })),
    waterMlText: e.waterMl > 0 ? String(Math.round(e.waterMl)) : '',
    exerciseName: String(e.exercise?.name || ''),
    exerciseKcalText: e.exercise?.kcal > 0 ? String(Math.round(e.exercise.kcal)) : '',
    meal: e.meal || guessMeal(time),
    date: time,
    note: String(e.note || ''),
  };
}

/** 打开确认弹层。entries 来自 parseSentence().entries 或拍照识别结果（chat.js 里组好）。 */
export function openConfirmSheet({ entries, sourceText = '' }) {
  state = { entries: (entries || []).map(toEditable), saving: false, replacing: [], sourceText };
  renderSheet();
}

function renderSheet() {
  openSheet({
    title: '确认记录',
    body: sheetBodyHtml(),
    onOpen: (root) => bind(root.querySelector('.sheet-body')),
  });
}

function sheetBodyHtml() {
  const cards = state.entries.map(entryCardHtml).join('');
  return `<div class="confirm-wrap">
    <div class="confirm-tip">${icon('sparkles', 'flame')}<span>下面是 AI 的估算，每一条都能改</span></div>
    ${cards || '<div class="muted center empty-line">都删掉了</div>'}
    <div class="confirm-foot">
      <button type="button" class="btn btn-primary btn-block" id="confirm-save" ${state.saving || !state.entries.length ? 'disabled' : ''}>${state.saving ? '正在保存…' : '保存'}</button>
    </div>
  </div>`;
}

function entryCardHtml(e) {
  let inner = '';
  if (e.kind === 'food') {
    inner = `<div class="food-list">${e.foods.map(f => `
        <div class="food-row" data-fid="${f.id}">
          <input class="input" data-f="name" value="${esc(f.name)}" placeholder="食物名称" aria-label="食物名称">
          <div class="food-nums">
            <input class="input num" data-f="gramsText" inputmode="numeric" value="${esc(f.gramsText)}" placeholder="克" aria-label="克数"><span class="unit">克</span>
            <input class="input num" data-f="kcalText" inputmode="numeric" value="${esc(f.kcalText)}" placeholder="大卡" aria-label="热量"><span class="unit">大卡</span>
          </div>
        </div>`).join('')}
      </div>
      <div class="confirm-row">
        <span class="muted">哪一顿</span>
        <select class="select" data-meal="${e.id}" aria-label="哪一顿">${MEAL_TYPES.map(m => `<option value="${m.value}" ${m.value === e.meal ? 'selected' : ''}>${m.label}</option>`).join('')}</select>
      </div>`;
  } else if (e.kind === 'water') {
    inner = `<div class="unit-input"><input class="input num" data-water="${e.id}" inputmode="numeric" value="${esc(e.waterMlText)}" placeholder="如：300" aria-label="毫升"><span class="unit">毫升</span></div>`;
  } else {
    inner = `<input class="input" data-exname="${e.id}" value="${esc(e.exerciseName)}" placeholder="运动名称，如：跑步" aria-label="运动名称">
      <div class="unit-input"><input class="input num" data-exkcal="${e.id}" inputmode="numeric" value="${esc(e.exerciseKcalText)}" placeholder="大卡" aria-label="消耗大卡"><span class="unit">大卡</span></div>`;
  }
  return `<div class="confirm-card" data-eid="${e.id}">
    <div class="confirm-card-head">
      <span class="tag-accent">${KIND_NAME[e.kind]}</span>
      <button type="button" class="icon-btn sm" data-remove-entry="${e.id}" aria-label="删掉这一条">${icon('trash')}</button>
    </div>
    ${inner}
    <input class="input date-input" type="datetime-local" data-date="${e.id}" value="${toLocalInputValue(e.date)}" aria-label="时间">
    ${e.note ? `<div class="confirm-note">${esc(e.note)}</div>` : ''}
  </div>`;
}

function bind(body) {
  if (!body) return;

  const findEntry = (el) => {
    const card = el.closest('[data-eid]');
    return card ? state?.entries.find(x => x.id === card.dataset.eid) : null;
  };

  body.addEventListener('input', (ev) => {
    const t = ev.target;
    if (!(t instanceof HTMLInputElement) || t.type === 'datetime-local' || !state) return;
    const e = findEntry(t);
    if (!e) return;
    if (t.dataset.water) { e.waterMlText = t.value; return; }
    if (t.dataset.exname) { e.exerciseName = t.value; return; }
    if (t.dataset.exkcal) { e.exerciseKcalText = t.value; return; }
    const fEl = t.closest('[data-fid]');
    if (fEl) {
      const f = e.foods.find(x => x.id === fEl.dataset.fid);
      if (f && t.dataset.f) f[t.dataset.f] = t.value;
    }
  });

  body.addEventListener('change', (ev) => {
    const t = ev.target;
    if (!state) return;
    const e = findEntry(t);
    if (!e) return;
    if (t.dataset && t.dataset.meal) { e.meal = t.value; return; }
    if (t.dataset && t.dataset.date) { e.date = fromLocalInputValue(t.value); }
  });

  body.addEventListener('click', (ev) => {
    if (!state) return;
    const rm = ev.target.closest('[data-remove-entry]');
    if (rm) {
      state.entries = state.entries.filter(x => x.id !== rm.dataset.removeEntry);
      if (!state.entries.length) {
        state = null;
        closeSheet();
        toast('都删掉了，这次不记');
        return;
      }
      renderSheet();
      return;
    }
    if (ev.target.closest('#confirm-save')) handleSave();
  });
}

// MARK: - 冲突检测与保存

function findConflicts(entries) {
  const groups = new Map();
  for (const e of entries) {
    if (e.kind !== 'food') continue;
    const key = dayKeyOf(e.date, store.profile);
    const count = store.intake.filter(r => r.day_key === key && r.meal_type === e.meal && !r.deleted_at).length;
    if (count <= 0) continue;
    const id = `${key}#${e.meal}`;
    if (!groups.has(id)) groups.set(id, { id, dayKey: key, mealType: e.meal, count });
  }
  return [...groups.values()];
}

function conflictTitle(conflicts) {
  const parts = conflicts.map(g => `${fmtMonthDay(noonOfDayKey(g.dayKey))}${mealLabel(g.mealType)}已有${g.count}条`);
  return parts.join('、') + '。怎么处理？';
}

async function handleSave() {
  if (!state || state.saving) return;
  const conflicts = findConflicts(state.entries);
  if (!conflicts.length) {
    state.replacing = [];
    await saveAll();
    return;
  }
  const choice = await openConfirm({
    title: conflictTitle(conflicts),
    buttons: [
      { label: '追加，都保留', value: 'append' },
      { label: `替换，删掉已有的 ${conflicts.length} 处`, value: 'replace', style: 'danger' },
      { label: '取消', value: 'cancel', style: 'cancel' },
    ],
  });
  if (!state) return;
  if (choice === 'append') {
    state.replacing = [];
    await saveAll();
  } else if (choice === 'replace') {
    state.replacing = conflicts;
    await saveAll();
  } else {
    // 取消 / 点遮罩：回到确认弹层
    renderSheet();
  }
}

async function saveAll() {
  if (!state) return;
  state.saving = true;
  const btn = document.querySelector('#confirm-save');
  if (btn) { btn.disabled = true; btn.textContent = '正在保存…'; }
  try {
    if (state.replacing.length) {
      for (const g of state.replacing) {
        const old = store.intake.filter(r => r.day_key === g.dayKey && r.meal_type === g.mealType && !r.deleted_at);
        for (const r of old) {
          try { await deleteIntake(r.id); } catch (err) { console.warn('替换时删旧记录失败', err); }
        }
      }
    }

    let count = 0;
    const lines = [];
    for (const e of state.entries) {
      const day = fmtMonthDay(e.date);
      if (e.kind === 'food') {
        const foods = [];
        for (const f of e.foods) {
          const name = f.name.trim();
          const kcal = Number(f.kcalText) || 0;
          if (!name || kcal <= 0) continue;
          const grams = Number(f.gramsText) || 0;
          await addIntake({
            foodName: name,
            grams: grams > 0 ? grams : null,
            kcal,
            mealType: e.meal,
            eatenAt: e.date,
            source: 'assistant',
          });
          foods.push(`${name}约${Math.round(kcal)}大卡`);
        }
        if (foods.length) {
          count++;
          lines.push(`· ${day}（${mealLabel(e.meal)}）${foods.join('、')}`);
        }
      } else if (e.kind === 'water') {
        const ml = Number(e.waterMlText) || 0;
        if (ml > 0) {
          await addWater({ ml, drunkAt: e.date });
          count++;
          lines.push(`· ${day}喝水 ${Math.round(ml)} 毫升`);
        }
      } else {
        const name = e.exerciseName.trim();
        const kcal = Number(e.exerciseKcalText) || 0;
        if (name && kcal > 0) {
          await addActivity({ name, kcal, occurredAt: e.date });
          count++;
          lines.push(`· ${day}运动 ${name} 约${Math.round(kcal)}大卡`);
        }
      }
    }

    if (!count) {
      state.saving = false;
      if (btn) { btn.disabled = false; btn.textContent = '保存'; }
      toast('没有可保存的内容：名字不能空，热量要大于 0');
      return;
    }

    pushChat({ role: 'assistant', kind: 'chat', text: `已记下 ${count} 笔：\n` + lines.join('\n') });
    state = null;
    closeSheet();
    rerender();
  } catch (err) {
    console.warn(err);
    if (state) state.saving = false;
    if (btn) { btn.disabled = false; btn.textContent = '保存'; }
    toast('保存失败：' + friendlyError(err));
  }
}
