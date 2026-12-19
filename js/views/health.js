// 日食记网页版 · 健康 tab（喝水 / 身体测量·体重 / 心率 / 睡眠 / 近 7 天摄入与消耗 / 网页版说明）
// 体重、心率、睡眠可由快捷指令每天上传（心率、睡眠需要 Apple Watch）；血氧、步数仍只留在 iPhone 本机。

import {
  store, todayKey, waterTotalOfDay, waterTarget, avgWeightRecent7,
  intakeTotalOfDay, burnKcal, addBody, deleteBody, restoreBody,
} from '../store.js';
import { openWaterSheet } from './water.js';
import { shellHtml } from './shell.js';
import { rerender } from '../bus.js';
import { friendlyError } from '../supabase.js';
import { icon, iconSolid, openSheet, closeSheet, toast } from '../ui.js';
import {
  esc, naturalDayKey, fmtMonthDay, fmtTime, toLocalInputValue, fromLocalInputValue, round0,
} from '../util.js';

export function renderHealth(app) {
  const content = `<div class="page">
    ${waterCardHtml()}
    ${weightCardHtml()}
    ${heartCardHtml()}
    ${sleepCardHtml()}
    ${weekChartHtml()}
    ${noteCardHtml()}
  </div>`;
  app.innerHTML = shellHtml({ title: '健康', content, active: 'health' });
  bindHealth(app);
}

function waterCardHtml() {
  const total = waterTotalOfDay(todayKey());
  const target = waterTarget();
  const ratio = target > 0 ? Math.min(Math.max(total / target, 0), 1) : 0;
  const left = target - Math.round(total);
  return `<button type="button" class="card health-card" id="health-water">
    <div class="hc-head"><span class="hc-title">${iconSolid('drop', 'accent')}<span>喝水</span></span><span class="grow"></span>${icon('chevronRight', 'faint')}</div>
    <div class="hc-big"><span class="num">${round0(total)}</span><span class="unit">/ ${target} 毫升</span></div>
    <div class="progress"><div class="progress-fill accent ${ratio > 0 ? 'on' : ''}" style="width:${(ratio * 100).toFixed(1)}%"></div></div>
    <div class="muted sm">${left > 0 ? `今天还差 ${left} 毫升` : '今天的目标已经达成'}</div>
  </button>`;
}

function weightCardHtml() {
  const list = store.body
    .filter(r => !r.deleted_at)
    .slice()
    .sort((a, b) => new Date(b.measured_at) - new Date(a.measured_at));
  const latest = list[0];
  const prev = list[1];
  const avg = avgWeightRecent7();
  const diff = latest && prev ? Number(latest.weight_kg) - Number(prev.weight_kg) : null;
  const trend = diff == null ? '' : `比上次 ${diff >= 0 ? '+' : ''}${diff.toFixed(1)} 公斤`;
  const avgText = avg ? `近 7 天平均 ${avg.toFixed(1)} 公斤` : '';
  return `<div class="card health-card">
    <div class="hc-head">
      <span class="hc-title">${icon('scale', 'accent')}<span>身体测量</span></span>
      <span class="grow"></span>
      <button type="button" class="add-circle" id="health-add-weight" aria-label="记录体重">${icon('plus')}</button>
    </div>
    ${latest ? `<div class="hc-big"><span class="num">${Number(latest.weight_kg).toFixed(1)}</span><span class="unit">公斤</span></div>
      <div class="muted sm">${esc([trend, avgText].filter(Boolean).join(' · '))}</div>` : '<div class="muted">还没有体重记录。点右上角加一条。</div>'}
    ${list.length ? `<div class="weight-list">${list.slice(0, 12).map(r => `
      <div class="weight-row">
        <span class="weight-date">${fmtMonthDay(r.measured_at)} ${fmtTime(r.measured_at)}</span>
        <span class="grow"></span>
        <span class="weight-val">${Number(r.weight_kg).toFixed(1)} 公斤</span>
        <button type="button" class="icon-btn sm" data-del-weight="${r.id}" aria-label="删除这条体重">${icon('trash')}</button>
      </div>`).join('')}</div>` : ''}
  </div>`;
}

function yesterdayKey() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return naturalDayKey(d);
}

function shortDayLabel(key) {
  if (key === todayKey()) return '今天';
  if (key === yesterdayKey()) return '昨天';
  return `${Number(key.slice(5, 7))}月${Number(key.slice(8, 10))}日`;
}

function hasHr(h) {
  return h && (h.resting_hr != null || h.hr_avg != null || h.hr_min != null || h.hr_max != null);
}

function sleepMinutesOf(h) {
  if (!h) return null;
  if (h.sleep_minutes != null) return Number(h.sleep_minutes);
  if (h.sleep_start && h.sleep_end) {
    const m = Math.round((new Date(h.sleep_end).getTime() - new Date(h.sleep_start).getTime()) / 60000);
    return m > 0 ? m : null;
  }
  return null;
}

function heartCardHtml() {
  const keys = Object.keys(store.health || {}).filter(k => hasHr(store.health[k])).sort().reverse();
  const key = keys[0];
  const h = key ? store.health[key] : null;
  if (!h) {
    return `<div class="card health-card">
      <div class="hc-head"><span class="hc-title">${icon('heart', 'accent')}<span>心率</span></span></div>
      <div class="muted">还没有心率数据。在快捷指令里跑一次「上传健康数据」就有了（需要戴 Apple Watch）。</div>
    </div>`;
  }
  let bigVal; let bigLabel;
  if (h.resting_hr != null) { bigVal = Number(h.resting_hr); bigLabel = '静息心率'; }
  else if (h.hr_avg != null) { bigVal = Number(h.hr_avg); bigLabel = '平均心率'; }
  else if (h.hr_max != null) { bigVal = Number(h.hr_max); bigLabel = '最高心率'; }
  else { bigVal = Number(h.hr_min); bigLabel = '最低心率'; }
  const details = [];
  if (h.hr_avg != null && Number(h.hr_avg) !== bigVal) details.push(`平均 ${round0(h.hr_avg)}`);
  if (h.hr_min != null && Number(h.hr_min) !== bigVal) details.push(`最低 ${round0(h.hr_min)}`);
  if (h.hr_max != null && Number(h.hr_max) !== bigVal) details.push(`最高 ${round0(h.hr_max)}`);
  return `<div class="card health-card">
    <div class="hc-head">
      <span class="hc-title">${icon('heart', 'accent')}<span>心率</span></span>
      <span class="grow"></span>
      <span class="muted sm">${shortDayLabel(key)}</span>
    </div>
    <div class="hc-big"><span class="num">${round0(bigVal)}</span><span class="unit">次/分 · ${bigLabel}</span></div>
    <div class="muted sm">${details.length ? details.join(' · ') : `${bigLabel}，没有更多全天数据`}</div>
  </div>`;
}

function sleepCardHtml() {
  const keys = Object.keys(store.health || {}).filter(k => sleepMinutesOf(store.health[k]) != null).sort().reverse();
  const key = keys[0];
  const h = key ? store.health[key] : null;
  if (!h) {
    return `<div class="card health-card">
      <div class="hc-head"><span class="hc-title">${icon('moon', 'accent')}<span>睡眠</span></span></div>
      <div class="muted">还没有睡眠数据。在快捷指令里跑一次「上传健康数据」就有了（需要戴 Apple Watch 睡觉）。</div>
    </div>`;
  }
  const mins = sleepMinutesOf(h) || 0;
  const hrs = Math.floor(mins / 60);
  const restM = mins % 60;
  const label = (key === todayKey() || key === yesterdayKey()) ? '昨晚' : `${shortDayLabel(key)} 醒来`;
  const when = (h.sleep_start && h.sleep_end)
    ? `${fmtTime(h.sleep_start)} 入睡 · ${fmtTime(h.sleep_end)} 起床`
    : '';
  return `<div class="card health-card">
    <div class="hc-head">
      <span class="hc-title">${icon('moon', 'accent')}<span>睡眠</span></span>
      <span class="grow"></span>
      <span class="muted sm">${label}</span>
    </div>
    <div class="hc-big"><span class="num">${hrs}</span><span class="unit">小时</span><span class="num">${restM}</span><span class="unit">分</span></div>
    <div class="muted sm">${when || '只记了总时长'}</div>
  </div>`;
}

function weekChartHtml() {
  const now = new Date();
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i, 12);
    const key = naturalDayKey(d);
    days.push({ key, date: d, intake: intakeTotalOfDay(key), burn: burnKcal(key) });
  }
  const max = Math.max(1, ...days.map(x => Math.max(x.intake, x.burn)));
  return `<div class="card health-card">
    <div class="hc-head"><span class="hc-title">${icon('flame', 'accent')}<span>近 7 天摄入与消耗</span></span></div>
    <div class="week-legend">
      <span><i style="background:var(--accent)"></i>摄入</span>
      <span><i style="background:var(--ink3)"></i>消耗</span>
      <span class="grow"></span>
      <span class="muted sm">大卡</span>
    </div>
    <div class="week-chart">${days.map(x => `
      <div class="week-col">
        <div class="week-bars">
          <div class="week-bar" style="height:${Math.round(x.intake / max * 100)}%;background:var(--accent)"></div>
          <div class="week-bar" style="height:${Math.round(x.burn / max * 100)}%;background:var(--ink3)"></div>
        </div>
        <div class="week-day">${x.date.getMonth() + 1}/${x.date.getDate()}</div>
      </div>`).join('')}</div>
    <div class="muted sm">消耗 = 基础代谢 + 手表活动（iOS 版推上来）+ 手动运动。没戴表的日子只算基础代谢。</div>
  </div>`;
}

function noteCardHtml() {
  return `<div class="card health-card">
    <div class="hc-head"><span class="hc-title">${icon('info', 'accent')}<span>网页版能看到什么</span></span></div>
    <ul class="note-list muted sm">
      <li>饮食、喝水、运动、体重、心率、睡眠和活动能量都存在同一个云端账号里，和 iOS 版通用。</li>
      <li>手表活动能量由 iOS 版从苹果健康同步上来，网页版只读。</li>
      <li>体重、心率、睡眠由快捷指令每天上传（心率、睡眠需要戴 Apple Watch）；血氧、步数等仍只留在 iPhone 本机，网页版看不到。</li>
    </ul>
  </div>`;
}

function bindHealth(app) {
  const page = app.querySelector('.page');
  if (!page) return;
  page.addEventListener('click', async (ev) => {
    if (ev.target.closest('#health-water')) { openWaterSheet(); return; }
    if (ev.target.closest('#health-add-weight')) { openWeightSheet(); return; }
    const del = ev.target.closest('[data-del-weight]');
    if (del) await removeWeight(del.dataset.delWeight);
  });
}

async function removeWeight(id) {
  try {
    const rec = await deleteBody(id);
    if (!rec) return;
    rerender();
    toast('已删除这条体重', {
      actionLabel: '撤销',
      onAction: async () => {
        try { await restoreBody(id); rerender(); }
        catch (e) { toast('撤销失败：' + friendlyError(e)); }
      },
    });
  } catch (e) { toast('没删掉：' + friendlyError(e)); }
}

// MARK: - 记录体重弹层

let weightDraft = null;

function openWeightSheet() {
  weightDraft = { text: '', at: new Date(), saving: false, error: '' };
  showWeightSheet();
}

function showWeightSheet() {
  const d = weightDraft;
  if (!d) return;
  const body = `<div class="form-sheet">
    <label class="field">
      <span class="field-label">体重</span>
      <div class="unit-input big"><input class="input" id="wt-val" inputmode="decimal" placeholder="96.4" value="${esc(d.text)}"><span>公斤</span></div>
    </label>
    <label class="field">
      <span class="field-label">什么时候称的</span>
      <input class="input" id="wt-at" type="datetime-local" value="${toLocalInputValue(d.at)}">
    </label>
    ${d.error ? `<div class="form-msg error" role="alert">${esc(d.error)}</div>` : ''}
    <button type="button" class="btn btn-primary btn-block" id="wt-save" ${d.saving ? 'disabled' : ''}>${d.saving ? '正在保存…' : '保存'}</button>
  </div>`;
  openSheet({
    title: '记录体重',
    body,
    onOpen: (root) => {
      const el = root.querySelector('.sheet-body');
      if (!el) return;
      el.addEventListener('input', (ev) => {
        const t = ev.target;
        if (!weightDraft) return;
        if (t.id === 'wt-val') weightDraft.text = t.value;
        else if (t.id === 'wt-at') weightDraft.at = fromLocalInputValue(t.value);
      });
      el.addEventListener('change', (ev) => {
        if (weightDraft && ev.target.id === 'wt-at') weightDraft.at = fromLocalInputValue(ev.target.value);
      });
      el.addEventListener('click', async (ev) => {
        if (!ev.target.closest('#wt-save') || !weightDraft || weightDraft.saving) return;
        const kg = Number(weightDraft.text);
        if (!(kg >= 20 && kg <= 300)) {
          weightDraft.error = '体重要在 20 到 300 公斤之间';
          showWeightSheet();
          return;
        }
        weightDraft.saving = true;
        weightDraft.error = '';
        const btn = el.querySelector('#wt-save');
        if (btn) { btn.disabled = true; btn.textContent = '正在保存…'; }
        try {
          await addBody(Math.round(kg * 10) / 10, weightDraft.at);
          weightDraft = null;
          closeSheet();
          rerender();
          toast('已记下体重');
        } catch (e) {
          weightDraft.saving = false;
          weightDraft.error = '没存上：' + friendlyError(e);
          showWeightSheet();
        }
      });
    },
  });
}
