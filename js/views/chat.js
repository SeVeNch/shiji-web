// 日食记网页版 · 助手 tab（聊天流 + 每日建议 + 输入栏：语音⇄键盘 / 输入框 / 相机 / 发送）

import {
  store, pushChat, clearChat, saveChat, streakInfo, guessMeal,
} from '../store.js';
import {
  parseSentence, estimateImage, compressImageFile, advise, aiErrorText, recentSummaryText,
} from '../ai.js';
import { rerender } from '../bus.js';
import { icon, iconSolid, toast, openConfirm } from '../ui.js';
import { openConfirmSheet } from './confirm.js';
import { shellHtml } from './shell.js';
import { esc, naturalDayKey, noonOfDayKey, fmtMonthDay } from '../util.js';

const EXAMPLES = [
  '中午吃了两碗米饭一个鸡腿',
  '昨晚吃了火锅，今早吃了包子',
  '喝了 300 毫升水',
];

let recognition = null;
let recording = false;
/** 自动生成建议失败后，本次会话里同一状态（同一天 + 同样的记录条数）不再自动重试，免得每次进页面都失败一次。 */
let adviceSkipKey = '';

// MARK: - 渲染

export function renderChat(app) {
  const streak = streakInfo();
  const days = streak.days || 0;
  const streakText = days > 0
    ? `连续记录 ${days} 天`
    : (streak.longest >= 3 ? `上次连续 ${streak.longest} 天` : '记一餐就算开始');
  const left = `<span class="streak" aria-label="${esc(streakText)}">${iconSolid('flame', days > 0 ? 'flame-on' : '')}<span>${esc(streakText)}</span></span>`;
  const right = `<button type="button" class="icon-btn" id="chat-clear" aria-label="清空聊天" ${store.chat.length ? '' : 'disabled'}>${icon('trash')}</button>`;

  const voice = !!store.ui.voiceMode;
  const busy = !!store.ui.sending;
  const composer = `<div class="composer">
    <button type="button" class="composer-btn" id="chat-voice-toggle" aria-label="${voice ? '切回键盘' : '语音输入'}">${icon(voice ? 'keyboard' : 'mic', 'accent')}</button>
    ${voice
      ? `<button type="button" class="hold-talk ${busy ? 'disabled' : ''}" id="hold-talk" ${busy ? 'disabled' : ''}>按住说话</button>`
      : `<textarea class="chat-input" id="chat-input" rows="1" placeholder="说一句就记一笔" enterkeyhint="send" ${busy ? 'disabled' : ''}>${esc(store.ui.chatDraft || '')}</textarea>`}
    <button type="button" class="composer-btn" id="chat-camera-btn" aria-label="拍照记录" ${busy ? 'disabled' : ''}>${icon('camera', 'accent')}</button>
    <span class="send-slot" id="chat-send-slot">${sendSlotHtml()}</span>
    <input type="file" id="chat-camera-input" accept="image/*" capture="environment" hidden>
  </div>`;

  app.innerHTML = shellHtml({
    title: '助手',
    left, right,
    content: `<div class="chat-list">${chatListHtml()}</div>`,
    composer,
    active: 'chat',
    contentClass: 'content-chat',
  });

  bindChat(app);
  const c = app.querySelector('#view-content');
  if (c) c.scrollTop = c.scrollHeight;
  ensureTodayAdvice();
}

function sendSlotHtml() {
  if (store.ui.sending) return '<span class="spinner small"></span>';
  if ((store.ui.chatDraft || '').trim()) {
    return `<button type="button" class="composer-btn" id="chat-send" aria-label="发送">${icon('send', 'accent')}</button>`;
  }
  return '';
}

function refreshSendSlot() {
  const slot = document.getElementById('chat-send-slot');
  if (slot) slot.innerHTML = sendSlotHtml();
}

function autoGrow(el) {
  el.style.height = 'auto';
  const h = Math.min(el.scrollHeight, 96);
  el.style.height = `${Math.max(44, h)}px`;
}

// MARK: - 聊天流

function daySepText(key) {
  const now = new Date();
  if (key === naturalDayKey(now)) return '今天';
  if (key === naturalDayKey(new Date(now.getTime() - 86400000))) return '昨天';
  return fmtMonthDay(noonOfDayKey(key));
}

function groupByDay(list) {
  const map = new Map();
  for (const m of list) {
    const k = naturalDayKey(new Date(m.createdAt));
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(m);
  }
  return [...map.keys()].sort().map(k => ({ key: k, items: map.get(k) }));
}

function emptyHintHtml() {
  return `<div class="card empty-hint">
    <div class="empty-title">跟我说一句就记一笔</div>
    <div class="muted sm">吃了什么、喝了多少、动了多久，一次说几件也行；拍照也能记。</div>
    <div class="examples">${EXAMPLES.map(x => `<button type="button" class="example-btn" data-example="${esc(x)}">${esc(x)}</button>`).join('')}</div>
  </div>`;
}

function bubbleHtml(m) {
  if (m.role === 'user') {
    return `<div class="msg-row user"><div class="bubble user">${esc(m.text)}</div></div>`;
  }
  const isAdvice = m.kind === 'advice';
  const canRefresh = isAdvice
    && !store.ui.generatingAdvice
    && naturalDayKey(new Date(m.createdAt)) === naturalDayKey(new Date());
  return `<div class="msg-row assistant">
    <span class="ai-icon">${icon(isAdvice ? 'sparkles' : 'seal', isAdvice ? 'flame' : '')}</span>
    <div class="bubble assistant">
      <div class="bubble-text">${esc(m.text)}</div>
      ${canRefresh ? `<button type="button" class="advice-refresh" data-refresh-advice="1">${icon('refresh')}<span>重新生成</span></button>` : ''}
    </div>
  </div>`;
}

function thinkRow(iconName, text) {
  return `<div class="msg-row assistant">
    <span class="ai-icon">${icon(iconName, iconName === 'sparkles' ? 'flame' : '')}</span>
    <div class="bubble assistant thinking"><span class="spinner small"></span><span>${esc(text)}</span></div>
  </div>`;
}

function chatListHtml() {
  const out = [];
  if (!store.chat.length && !store.ui.generatingAdvice && !store.ui.sending && !store.ui.visionBusy) {
    out.push(emptyHintHtml());
  }
  for (const g of groupByDay(store.chat)) {
    out.push(`<div class="day-sep">${esc(daySepText(g.key))}</div>`);
    for (const m of g.items) out.push(bubbleHtml(m));
  }
  if (store.ui.generatingAdvice) out.push(thinkRow('sparkles', '正在看最近几天的记录…'));
  if (store.ui.sending) out.push(thinkRow('seal', '正在理解这句话…'));
  if (store.ui.visionBusy) out.push(thinkRow('camera', '正在看这张图…'));
  return out.join('');
}

// MARK: - 绑定

function focusInputAtEnd() {
  const input = document.getElementById('chat-input');
  if (!input) return;
  try {
    input.focus({ preventScroll: true });
    const n = input.value.length;
    input.setSelectionRange(n, n);
  } catch { /* ignore */ }
}

function bindChat(app) {
  const content = app.querySelector('#view-content');
  const composer = app.querySelector('.composer');
  const input = app.querySelector('#chat-input');
  const clearBtn = app.querySelector('#chat-clear');
  const voiceBtn = app.querySelector('#chat-voice-toggle');
  const camBtn = app.querySelector('#chat-camera-btn');
  const camInput = app.querySelector('#chat-camera-input');

  clearBtn?.addEventListener('click', async () => {
    const v = await openConfirm({
      title: '清空全部聊天记录？',
      message: '只删聊天和用餐建议。已经记下的饮食、喝水、运动不受影响。',
      buttons: [
        { label: '清空', value: 'clear', style: 'danger' },
        { label: '取消', value: 'cancel', style: 'cancel' },
      ],
    });
    if (v === 'clear') { clearChat(); rerender(); }
  });

  voiceBtn?.addEventListener('click', () => {
    stopRecognition();
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!store.ui.voiceMode && !SR) {
      toast('这个浏览器不支持语音输入，先用打字或拍照');
      return;
    }
    store.ui.voiceMode = !store.ui.voiceMode;
    rerender();
    if (!store.ui.voiceMode) focusInputAtEnd();
  });

  const hold = app.querySelector('#hold-talk');
  if (hold) {
    const down = (ev) => { ev.preventDefault(); startHold(hold); };
    const up = (ev) => { ev.preventDefault(); stopRecognition(); };
    hold.addEventListener('pointerdown', down);
    hold.addEventListener('pointerup', up);
    hold.addEventListener('pointercancel', up);
    hold.addEventListener('pointerleave', up);
    hold.addEventListener('contextmenu', (ev) => ev.preventDefault());
  }

  camBtn?.addEventListener('click', () => { if (camInput) camInput.click(); });
  camInput?.addEventListener('change', () => {
    const file = camInput.files && camInput.files[0];
    camInput.value = '';
    if (file) handleImageFile(file);
  });

  if (input) {
    autoGrow(input);
    input.addEventListener('input', () => {
      store.ui.chatDraft = input.value;
      autoGrow(input);
      refreshSendSlot();
    });
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
        ev.preventDefault();
        sendChatInput();
      }
    });
  }

  // 发送按钮在 send-slot 里会被动态替换，用委托
  composer?.addEventListener('click', (ev) => {
    if (ev.target.closest('#chat-send')) sendChatInput();
  });

  content?.addEventListener('click', (ev) => {
    const ex = ev.target.closest('[data-example]');
    if (ex && input) {
      store.ui.chatDraft = ex.dataset.example;
      input.value = store.ui.chatDraft;
      autoGrow(input);
      refreshSendSlot();
      focusInputAtEnd();
      return;
    }
    if (ev.target.closest('[data-refresh-advice]')) generateAdvice(true);
  });
}

// MARK: - 语音（Web Speech API，Chrome / Edge / Safari 可用）

function stopRecognition() {
  const rec = recognition;
  recognition = null;
  recording = false;
  if (rec) { try { rec.stop(); } catch { /* ignore */ } }
}

function startHold(btn) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('这个浏览器不支持语音输入，先用打字或拍照'); return; }
  if (recording) return;
  let rec;
  try { rec = new SR(); } catch { toast('语音识别启动失败，先用打字吧'); return; }

  rec.lang = 'zh-CN';
  rec.continuous = true;
  rec.interimResults = true;

  const baseDraft = store.ui.chatDraft || '';
  let finalPart = '';
  recording = true;
  recognition = rec;
  btn.classList.add('recording');
  btn.textContent = '松开 结束';

  rec.onresult = (ev) => {
    let interim = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      const txt = r[0] && r[0].transcript ? r[0].transcript : '';
      if (r.isFinal) finalPart += txt; else interim += txt;
    }
    store.ui.chatDraft = baseDraft + finalPart + interim;
  };
  rec.onerror = (ev) => {
    const code = ev.error || '';
    if (code === 'not-allowed' || code === 'service-not-allowed') {
      toast('麦克风或语音识别没开权限，去浏览器设置里允许一下');
      store.ui.voiceMode = false;
    } else if (code === 'no-speech') {
      toast('没听到声音，再按住说一次');
    } else if (code !== 'aborted') {
      toast('语音识别出了点问题，先用打字吧');
    }
  };
  rec.onend = () => {
    if (recognition === rec) recognition = null;
    recording = false;
    const draft = (store.ui.chatDraft || '').trim();
    // 松手后自动切回键盘：文字留在输入框里，能改再发送（同 iOS）
    if (draft) store.ui.voiceMode = false;
    if (store.ui.tab === 'chat') {
      rerender();
      if (draft) focusInputAtEnd();
    }
  };
  try {
    rec.start();
  } catch {
    recording = false;
    if (recognition === rec) recognition = null;
    btn.classList.remove('recording');
    btn.textContent = '按住说话';
  }
}

// MARK: - 发送 / 拍照

async function sendChatInput() {
  const text = (store.ui.chatDraft || '').trim();
  if (!text || store.ui.sending || store.ui.visionBusy) return;
  stopRecognition();
  store.ui.sending = true;
  rerender();
  try {
    const result = await parseSentence(text);
    store.ui.sending = false;
    store.ui.chatDraft = '';
    store.ui.voiceMode = false;
    pushChat({ role: 'user', kind: 'chat', text });
    rerender();
    openConfirmSheet({ entries: result.entries, sourceText: text });
  } catch (e) {
    // 没解析成功：保留输入内容，方便改完或配好 Key 后再发
    store.ui.sending = false;
    rerender();
    toast(aiErrorText(e));
  }
}

async function handleImageFile(file) {
  if (store.ui.sending || store.ui.visionBusy) return;
  store.ui.visionBusy = true;
  rerender();
  try {
    const dataUrl = await compressImageFile(file);
    const res = await estimateImage(dataUrl);
    store.ui.visionBusy = false;
    pushChat({ role: 'user', kind: 'chat', text: '［拍照］帮我记这一餐' });
    rerender();
    const now = new Date();
    openConfirmSheet({
      entries: [{
        kind: 'food',
        items: res.items,
        waterMl: 0,
        exercise: { name: '', kcal: 0 },
        meal: guessMeal(now),
        time: now,
        note: res.note,
      }],
    });
  } catch (e) {
    store.ui.visionBusy = false;
    rerender();
    toast(aiErrorText(e));
  }
}

// MARK: - 每日建议

async function ensureTodayAdvice() {
  if (store.ui.generatingAdvice) return;
  const today = naturalDayKey(new Date());
  if (store.chat.some(m => m.kind === 'advice' && naturalDayKey(new Date(m.createdAt)) === today)) return;
  if (adviceSkipKey === `${today}|${store.intake.length}`) return;
  if (!(store.settings.apiKey || '').trim()) return;
  const pack = recentSummaryText();
  if (!pack.hasFood) return;
  await generateAdvice(false, true);
}

async function generateAdvice(refresh, auto = false) {
  if (store.ui.generatingAdvice) return;
  store.ui.generatingAdvice = true;
  if (store.ui.tab === 'chat') rerender();
  try {
    const text = await advise();
    if (refresh) {
      const today = naturalDayKey(new Date());
      store.chat = store.chat.filter(m => !(m.kind === 'advice' && naturalDayKey(new Date(m.createdAt)) === today));
      saveChat();
    }
    store.ui.generatingAdvice = false;
    adviceSkipKey = '';
    pushChat({ role: 'assistant', kind: 'advice', text });
    if (store.ui.tab === 'chat') rerender();
  } catch (e) {
    store.ui.generatingAdvice = false;
    if (auto) adviceSkipKey = `${naturalDayKey(new Date())}|${store.intake.length}`;
    if (store.ui.tab === 'chat') rerender();
    if (e && e.code && e.code !== 'empty' && e.code !== 'no_key') toast(aiErrorText(e));
  }
}
