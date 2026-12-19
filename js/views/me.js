// 日食记网页版 · 我的（账号 / 身体档案 / 记录设置 / 喝水目标 / 识别服务 / 外观 / 关于）

import {
  store, saveSettings, recalcBasalFromRecentAverage,
  waterTarget, basalKcal, fullAge, clearChat, loadAll,
} from '../store.js';
import {
  signOut, deleteRows, currentUid, currentEmail, friendlyError, callRpc,
} from '../supabase.js';
import { rerender } from '../bus.js';
import { icon, openConfirm, toast } from '../ui.js';
import { openWaterSheet } from './water.js';
import { shellHtml } from './shell.js';
import { APP_VERSION, DEEPSEEK_MODEL } from '../config.js';
import { esc, round0 } from '../util.js';

export function renderMe(app) {
  const p = store.profile || {};
  const email = currentEmail();
  const avatar = (email[0] || '我').toUpperCase();
  const sexLabel = p.sex === 'female' ? '女' : '男';
  const age = p.birth_date ? fullAge(new Date(`${p.birth_date}T12:00:00`)) : null;
  const hour = Math.floor((Number(p.day_start_minutes) || 0) / 60);
  const basal = round0(basalKcal());
  const apiKey = (store.settings.apiKey || '').trim();
  const theme = store.settings.theme || 'auto';
  const prorated = !!store.settings.basalProrated;
  const countActivity = !!store.settings.countActivity;
  const uploadToken = store.ui.uploadToken;

  const content = `<div class="page me-page">
    <div class="card account-card">
      <div class="avatar" aria-hidden="true">${esc(avatar)}</div>
      <div class="account-info">
        <div class="account-email">${esc(email)}</div>
        <div class="muted sm">云端账号 · 和 iOS 版通用</div>
      </div>
    </div>

    <div class="section-title">身体档案</div>
    <div class="card list-card">
      <div class="list-row"><span>性别 / 年龄</span><span class="muted">${sexLabel}${age != null ? ` · ${age} 岁` : ''}</span></div>
      <div class="list-row"><span>身高</span><span class="muted">${p.height_cm ? `${round0(p.height_cm)} 厘米` : '—'}</span></div>
      <button type="button" class="list-row" id="me-basal"><span>静态基础消耗</span><span class="muted">${basal} 大卡 ${icon('chevronRight', 'faint')}</span></button>
    </div>

    <div class="section-title">记录设置</div>
    <div class="card list-card">
      <div class="list-row col">
        <div>
          <div class="row-title">基础消耗按小时折算</div>
          <div class="muted sm">${prorated ? '开：按已过时间逐步算' : '关：按全天算，一早就知道还能吃多少'}</div>
        </div>
        <label class="switch"><input type="checkbox" id="me-prorated" ${prorated ? 'checked' : ''} aria-label="基础消耗按小时折算"><span class="slider"></span></label>
      </div>
      <div class="list-row col">
        <div>
          <div class="row-title">计入运动消耗</div>
          <div class="muted sm">${countActivity ? '开：运动消耗算进今天能吃的额度' : '关：只按基础消耗算，运动仅做记录'}</div>
        </div>
        <label class="switch"><input type="checkbox" id="me-count-activity" ${countActivity ? 'checked' : ''} aria-label="计入运动消耗"><span class="slider"></span></label>
      </div>
      <button type="button" class="list-row" id="me-daystart"><span>一天起始时间</span><span class="muted">${hour} 点 ${icon('chevronRight', 'faint')}</span></button>
    </div>

    <div class="section-title">喝水目标</div>
    <div class="card list-card">
      <button type="button" class="list-row" id="me-water"><span>每天的目标</span><span class="muted">${waterTarget()} 毫升 ${icon('chevronRight', 'faint')}</span></button>
    </div>

    <div class="section-title">识别服务（DeepSeek）</div>
    <div class="card list-card pad">
      <div class="muted sm">一句话记录、每日建议和拍照识别都调用 DeepSeek（${esc(DEEPSEEK_MODEL)}）。Key 只存在这台设备的浏览器里，不上传云端。</div>
      <input class="input field-bg" id="me-apikey" type="password" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="${apiKey ? `已配置 ····${esc(apiKey.slice(-4))}，粘贴新的可替换` : '粘贴 sk- 开头的 Key'}" aria-label="DeepSeek API Key">
      <div class="key-btns">
        <button type="button" class="btn btn-soft btn-sm" id="me-apikey-save">保存 Key</button>
        ${apiKey ? '<button type="button" class="btn btn-ghost btn-sm" id="me-apikey-clear">清除</button>' : ''}
        <a class="text-link" href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener noreferrer">去拿 Key</a>
      </div>
      <div class="muted sm">状态：${apiKey ? `已配置 ····${esc(apiKey.slice(-4))}` : '未配置，AI 功能不可用'}</div>
    </div>

    <div class="section-title">快捷指令上传</div>
    <div class="card list-card pad">
      <div class="muted sm">在 iPhone「快捷指令」里运行一次，就会把当天的健康「活跃能量」传到这里；网页版「消耗」里算的手表那一份就是它。令牌相当于这个账号的上传密码，不要发给别人。</div>
      ${uploadToken
        ? `<div class="token-box"><code id="me-upload-token">${esc(uploadToken)}</code></div>
           <div class="key-btns">
             <button type="button" class="btn btn-soft btn-sm" id="me-token-copy">复制令牌</button>
             <button type="button" class="btn btn-ghost btn-sm" id="me-token-rotate">重新生成</button>
           </div>`
        : `<div class="muted sm">${store.ui.uploadTokenLoading ? '正在读取令牌…' : '令牌还没读到，离开再回来会自动重试。'}</div>`}
    </div>

    <div class="section-title">外观</div>
    <div class="card list-card pad">
      <div class="seg" role="group" aria-label="外观">
        ${[['auto', '跟随系统'], ['light', '浅色'], ['dark', '深色']].map(([v, l]) =>
          `<button type="button" class="seg-btn ${theme === v ? 'on' : ''}" data-theme-set="${v}">${l}</button>`).join('')}
      </div>
    </div>

    <div class="section-title">关于</div>
    <div class="card list-card">
      <div class="list-row"><span>版本</span><span class="muted">${esc(APP_VERSION)}</span></div>
      <button type="button" class="list-row danger-text" id="me-reset"><span>清空云端全部记录</span>${icon('chevronRight', 'faint')}</button>
    </div>

    <button type="button" class="btn btn-ghost btn-block" id="me-signout">退出登录</button>
    <div class="muted sm center foot-note">数据存在你自己的云端账号里。心率、睡眠由快捷指令上传；血氧、步数只留在 iPhone 本机，网页版看不到。</div>
  </div>`;

  app.innerHTML = shellHtml({ title: '我的', content, active: 'me' });
  bindMe(app);
  ensureUploadToken();
}

// 进「我的」页时向云端取快捷指令上传令牌（首次会自动生成）
async function ensureUploadToken() {
  if (store.ui.uploadToken || store.ui.uploadTokenLoading) return;
  store.ui.uploadTokenLoading = true;
  try {
    const t = await callRpc('get_health_upload_token');
    if (typeof t === 'string' && t) {
      store.ui.uploadToken = t;
      if (store.ui.tab === 'me') rerender();
    }
  } catch (e) {
    console.warn('读取上传令牌失败', e);
  } finally {
    store.ui.uploadTokenLoading = false;
  }
}

function resetStore() {
  store.profile = null;
  store.intake = [];
  store.activity = [];
  store.water = [];
  store.body = [];
  store.energy = {};
  store.health = {};
  store.chat = [];
  store.loaded = false;
  store.syncError = '';
  store.ui.tab = 'chat';
  store.ui.selectedDayKey = null;
  store.ui.calMonth = null;
  store.ui.calCollapsed = false;
  store.ui.chatDraft = '';
  store.ui.voiceMode = false;
  store.ui.sending = false;
  store.ui.visionBusy = false;
  store.ui.generatingAdvice = false;
  store.ui.uploadToken = null;
  store.ui.uploadTokenLoading = false;
}

function bindMe(app) {
  const page = app.querySelector('.me-page');
  if (!page) return;

  const prorated = app.querySelector('#me-prorated');
  prorated?.addEventListener('change', () => {
    saveSettings({ basalProrated: prorated.checked });
    rerender();
  });
  const countActivity = app.querySelector('#me-count-activity');
  countActivity?.addEventListener('change', () => {
    saveSettings({ countActivity: countActivity.checked });
    rerender();
  });

  page.addEventListener('click', async (ev) => {
    // 外观
    const themeBtn = ev.target.closest('[data-theme-set]');
    if (themeBtn) {
      saveSettings({ theme: themeBtn.dataset.themeSet });
      rerender();
      return;
    }

    // 重新计算基础消耗
    if (ev.target.closest('#me-basal')) {
      const c = await openConfirm({
        title: '重新计算基础代谢',
        message: '用近 7 天平均体重重新计算静态基础消耗。',
        buttons: [
          { label: '重新计算', value: 'go' },
          { label: '先不算', value: 'cancel', style: 'cancel' },
        ],
      });
      if (c !== 'go') return;
      try {
        const basal = await recalcBasalFromRecentAverage();
        rerender();
        toast(`基础消耗已更新为 ${basal} 大卡`);
      } catch (e) {
        toast(e?.message || '重算失败，先记一条体重再试');
      }
      return;
    }

    // 一天起始时间（只读说明）
    if (ev.target.closest('#me-daystart')) {
      const hour = Math.floor((Number(store.profile?.day_start_minutes) || 0) / 60);
      openConfirm({
        title: '一天起始时间',
        message: `现在是 ${hour} 点起算，切点之前的时间算前一天。切点只能在 iOS 版里改（0 点、3 点、5 点），网页版会按同一个切点算。`,
        buttons: [{ label: '好', value: 'ok' }],
      });
      return;
    }

    // 喝水目标
    if (ev.target.closest('#me-water')) { openWaterSheet(); return; }

    // 保存 / 清除 API Key
    if (ev.target.closest('#me-apikey-save')) {
      const input = app.querySelector('#me-apikey');
      const val = (input?.value || '').trim();
      if (!val) { toast('先把 Key 粘贴进输入框'); return; }
      if (!/^sk-[A-Za-z0-9_-]{16,}$/.test(val)) {
        toast('看起来不像 DeepSeek 的 Key（一般以 sk- 开头）');
        return;
      }
      saveSettings({ apiKey: val });
      rerender();
      toast('Key 已保存，只存在这台设备上');
      return;
    }
    if (ev.target.closest('#me-apikey-clear')) {
      saveSettings({ apiKey: '' });
      rerender();
      toast('已清除 Key');
      return;
    }

    // 快捷指令上传令牌：复制 / 重新生成
    if (ev.target.closest('#me-token-copy')) {
      const t = store.ui.uploadToken || '';
      if (!t) return;
      try {
        await navigator.clipboard.writeText(t);
        toast('令牌已复制');
      } catch {
        toast('复制失败，长按令牌手动复制');
      }
      return;
    }
    if (ev.target.closest('#me-token-rotate')) {
      const c = await openConfirm({
        title: '重新生成上传令牌？',
        message: '生成后旧令牌立刻失效，快捷指令里要换成新令牌。',
        buttons: [
          { label: '重新生成', value: 'go', style: 'danger' },
          { label: '取消', value: 'cancel', style: 'cancel' },
        ],
      });
      if (c !== 'go') return;
      try {
        const t = await callRpc('rotate_health_upload_token');
        if (typeof t === 'string' && t) store.ui.uploadToken = t;
        rerender();
        toast('已重新生成，快捷指令记得换成新令牌');
      } catch (e) {
        toast(friendlyError(e));
      }
      return;
    }

    // 清空云端
    if (ev.target.closest('#me-reset')) {
      const c = await openConfirm({
        title: '清空云端全部记录？',
        message: '将删除这个账号云端的饮食、运动、喝水、体重和活动能量记录，档案也会重置；iOS 端同步后也会变空。此操作不可撤销。',
        buttons: [
          { label: '清空全部', value: 'go', style: 'danger' },
          { label: '取消', value: 'cancel', style: 'cancel' },
        ],
      });
      if (c === 'go') await resetCloud();
      return;
    }

    // 退出登录
    if (ev.target.closest('#me-signout')) {
      const c = await openConfirm({
        title: '退出登录？',
        message: '本机只保留设置，云端记录不会动。',
        buttons: [
          { label: '退出登录', value: 'go', style: 'danger' },
          { label: '取消', value: 'cancel', style: 'cancel' },
        ],
      });
      if (c !== 'go') return;
      await signOut();
      resetStore();
      rerender();
    }
  });
}

async function resetCloud() {
  const uid0 = currentUid();
  if (!uid0) return;
  const tables = [
    ['intake_records', { user_id: `eq.${uid0}` }],
    ['activity_records', { user_id: `eq.${uid0}` }],
    ['water_records', { user_id: `eq.${uid0}` }],
    ['body_records', { user_id: `eq.${uid0}` }],
    ['daily_energy', { user_id: `eq.${uid0}` }],
    ['daily_health', { user_id: `eq.${uid0}` }],
    ['profiles', { id: `eq.${uid0}` }],
  ];
  let failed = '';
  for (const [table, query] of tables) {
    try {
      await deleteRows(table, query);
    } catch (e) {
      if (table === 'daily_energy' || table === 'daily_health') continue; // 后加的表，可能还没建
      failed = table;
      console.warn('清空失败', table, e);
    }
  }
  if (failed) {
    toast(`部分数据没清掉（${failed}），检查网络后再试一次`);
    return;
  }
  clearChat();
  resetStore();
  try { await loadAll(); } catch (e) { console.warn('清空后重新加载失败', e); }
  store.ui.tab = 'chat';
  rerender();
  toast('已清空，回到首次设置');
}
