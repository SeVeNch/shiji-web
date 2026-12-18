// 日食记网页版 · 喝水弹层（今天汇总 / 快捷加 / 自定义 / 目标 / 今天列表 / 改一条）
// 对应 iOS WaterView + WaterEditView。

import {
  store, todayKey, addWater, updateWater, deleteWater, restoreWater,
  waterTotalOfDay, waterTarget, recommendedWater, latestWeight, setWaterTarget,
} from '../store.js';
import { openSheet, toast, icon } from '../ui.js';
import { friendlyError } from '../supabase.js';
import { rerender } from '../bus.js';
import {
  esc, round0, fmtTime, toLocalInputValue, fromLocalInputValue,
} from '../util.js';

const QUICK = [200, 250, 300, 500];

let editId = null;
let editMl = '';
let editAt = new Date();
let editError = '';
let customText = '';
let targetText = '';

function validCustom() {
  const v = Number(customText);
  return String(customText).trim() !== '' && v > 0 && v <= 5000;
}

function setSheetTitle(title) {
  const t = document.querySelector('#sheet-root .sheet-title');
  if (t) t.textContent = title;
}

export function openWaterSheet() {
  editId = null;
  editError = '';
  customText = '';
  targetText = String(waterTarget());
  openSheet({
    title: '喝水',
    body: sheetBody(),
    onOpen: (root) => bind(root.querySelector('.sheet-body')),
  });
}

/** 只重画弹层内容，保留滚动位置。 */
function paint() {
  const body = document.querySelector('#sheet-root .sheet-body');
  if (!body) return;
  const top = body.scrollTop;
  body.innerHTML = sheetBody();
  body.scrollTop = top;
}

function sheetBody() {
  return editId ? editBodyHtml() : listBodyHtml();
}

// MARK: - 列表视图

function listBodyHtml() {
  const day = todayKey();
  const total = waterTotalOfDay(day);
  const target = waterTarget();
  const rec = recommendedWater(latestWeight());
  const ratio = target > 0 ? Math.min(Math.max(total / target, 0), 1) : 0;
  const left = target - Math.round(total);
  const hint = left > 0 ? `还差 ${left} 毫升` : '今天的目标已经达成';
  const recs = store.water
    .filter(r => r.day_key === day && !r.deleted_at)
    .sort((a, b) => new Date(b.drunk_at) - new Date(a.drunk_at));

  return `<div class="water-sheet">
    <div class="card water-summary">
      <div class="water-sum-line"><span class="numL">${round0(total)}</span><span class="muted">/ ${target} 毫升</span></div>
      <div class="progress"><div class="progress-fill accent ${ratio > 0 ? 'on' : ''}" style="width:${(ratio * 100).toFixed(1)}%"></div></div>
      <div class="muted sm">${hint}</div>
    </div>

    <div class="quick-row">
      ${QUICK.map(ml => `<button type="button" class="quick-btn" data-quick="${ml}">+${ml}</button>`).join('')}
    </div>

    <div class="custom-row">
      <input class="input" id="water-custom" inputmode="numeric" placeholder="自己填毫升" value="${esc(customText)}" aria-label="自己填毫升">
      <button type="button" class="btn btn-primary btn-sm" id="water-custom-save" ${validCustom() ? '' : 'disabled'}>记一笔</button>
    </div>

    <div class="card target-card">
      <div class="card-title">每天的目标</div>
      <div class="target-row">
        <input class="input field-bg" id="water-target" inputmode="numeric" value="${esc(targetText)}" aria-label="目标毫升">
        <span class="muted">毫升</span>
        <button type="button" class="text-btn accent" id="water-target-save">保存</button>
      </div>
      <button type="button" class="text-btn" id="water-use-rec">按体重推荐：${rec} 毫升</button>
      <div class="muted sm">推荐值 = 体重 × 35 毫升/公斤，取整到 100。</div>
    </div>

    <div class="today-water">
      <div class="card-title today-title">今天的记录</div>
      <div class="card today-card">
        ${recs.length ? recs.map(r => `
          <div class="water-row">
            <button type="button" class="water-row-main" data-edit-water="${r.id}">
              <span>${fmtTime(r.drunk_at)}</span><span class="grow"></span><span class="muted">${round0(r.ml)} 毫升</span>
            </button>
            <button type="button" class="icon-btn sm" data-del-water="${r.id}" aria-label="删掉这杯水">${icon('trash')}</button>
          </div>`).join('') : '<div class="muted empty-line">今天还没记。上面点一下就能加。</div>'}
      </div>
    </div>
  </div>`;
}

// MARK: - 编辑一条

function editBodyHtml() {
  return `<div class="water-sheet">
    <label class="field">
      <span class="field-label">多少毫升</span>
      <div class="unit-input"><input class="input field-bg" id="water-edit-ml" inputmode="numeric" value="${esc(editMl)}" placeholder="如：300"><span>毫升</span></div>
    </label>
    <label class="field">
      <span class="field-label">什么时候喝的</span>
      <input class="input field-bg" id="water-edit-at" type="datetime-local" value="${toLocalInputValue(editAt)}">
    </label>
    ${editError ? `<div class="form-msg error" role="alert">${esc(editError)}</div>` : ''}
    <div class="sheet-btns">
      <button type="button" class="btn btn-primary btn-block" id="water-edit-save">保存</button>
      <button type="button" class="btn btn-ghost btn-block" id="water-edit-cancel">返回</button>
    </div>
  </div>`;
}

// MARK: - 绑定（只绑一次到 .sheet-body，paint 只换 innerHTML）

function bind(body) {
  if (!body) return;

  body.addEventListener('click', async (ev) => {
    const q = ev.target.closest('[data-quick]');
    if (q) { await quickAdd(Number(q.dataset.quick)); return; }

    if (ev.target.closest('#water-custom-save')) {
      const ml = Number(customText);
      if (!(ml > 0 && ml <= 5000)) return;
      try {
        await addWater({ ml: Math.round(ml), drunkAt: new Date() });
        customText = '';
        paint();
        rerender();
      } catch (e) { toast('没记上：' + friendlyError(e)); }
      return;
    }

    if (ev.target.closest('#water-target-save')) {
      const ml = Math.round(Number(targetText));
      if (!(ml >= 500 && ml <= 8000)) { toast('目标填 500 到 8000 之间的毫升数'); return; }
      try {
        await setWaterTarget(ml);
        targetText = String(ml);
        paint();
        rerender();
        toast(`喝水目标改成 ${ml} 毫升`);
      } catch (e) { toast('没保存：' + friendlyError(e)); }
      return;
    }

    if (ev.target.closest('#water-use-rec')) {
      try {
        await setWaterTarget(0);
        const t = waterTarget();
        targetText = String(t);
        paint();
        rerender();
        toast(`按体重推荐，目标改成 ${t} 毫升`);
      } catch (e) { toast('没保存：' + friendlyError(e)); }
      return;
    }

    const ed = ev.target.closest('[data-edit-water]');
    if (ed) {
      const r = store.water.find(x => x.id === ed.dataset.editWater);
      if (!r) return;
      editId = r.id;
      editMl = String(round0(r.ml));
      editAt = new Date(r.drunk_at);
      editError = '';
      setSheetTitle('改这条喝水');
      paint();
      return;
    }

    const del = ev.target.closest('[data-del-water]');
    if (del) { await removeWater(del.dataset.delWater); return; }

    if (ev.target.closest('#water-edit-save')) { await saveEdit(); return; }

    if (ev.target.closest('#water-edit-cancel')) {
      editId = null;
      editError = '';
      setSheetTitle('喝水');
      paint();
    }
  });

  body.addEventListener('input', (ev) => {
    const t = ev.target;
    if (t.id === 'water-custom') {
      customText = t.value;
      const b = body.querySelector('#water-custom-save');
      if (b) b.disabled = !validCustom();
    } else if (t.id === 'water-target') {
      targetText = t.value;
    } else if (t.id === 'water-edit-ml') {
      editMl = t.value;
    }
  });

  body.addEventListener('change', (ev) => {
    if (ev.target.id === 'water-edit-at') editAt = fromLocalInputValue(ev.target.value);
  });
}

async function quickAdd(ml) {
  try {
    await addWater({ ml, drunkAt: new Date() });
    paint();
    rerender();
  } catch (e) { toast('没记上：' + friendlyError(e)); }
}

async function saveEdit() {
  const ml = Number(editMl);
  if (!(ml > 0 && ml <= 5000)) {
    editError = '毫升数要在 1 到 5000 之间';
    paint();
    return;
  }
  try {
    await updateWater(editId, { ml: Math.round(ml), drunk_at: editAt.toISOString() });
    editId = null;
    editError = '';
    setSheetTitle('喝水');
    paint();
    rerender();
  } catch (e) {
    editError = '没改成：' + friendlyError(e);
    paint();
  }
}

async function removeWater(id) {
  try {
    const rec = await deleteWater(id);
    if (!rec) return;
    paint();
    rerender();
    toast('删掉了一杯水', {
      actionLabel: '撤销',
      onAction: async () => {
        try { await restoreWater(id); paint(); rerender(); }
        catch (e) { toast('撤销失败：' + friendlyError(e)); }
      },
    });
  } catch (e) { toast('没删掉：' + friendlyError(e)); }
}
