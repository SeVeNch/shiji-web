// 日食记网页版 · DeepSeek 调用（解析一句话 / 每日建议 / 拍照识别）
// 提示词与 iOS 版 DeepSeekEstimator.swift 保持一致，保证两边行为一样。

import { DEEPSEEK_URL, DEEPSEEK_MODEL } from './config.js';
import { store, latestWeight } from './store.js';
import { pad2, dayKeyOf } from './util.js';

export class AIError extends Error {
  constructor(code, detail = '') {
    super(code);
    this.code = code;
    this.detail = detail;
  }
}

export function aiErrorText(e) {
  if (e instanceof AIError) {
    switch (e.code) {
      case 'no_key': return '还没配 AI 服务，去「我的」把 DeepSeek Key 填上';
      case 'unauthorized': return 'DeepSeek 的 Key 不对或余额不够';
      case 'timeout': return 'AI 那边超时了，再试一次';
      case 'network': return '连不上网络，检查一下信号';
      case 'bad': return 'AI 返回的内容没看懂，再试一次';
      case 'empty': return '没听懂，换个说法试试';
      default: return '出了点问题，再试一次';
    }
  }
  return '出了点问题，再试一次';
}

function apiKey() {
  return (store.settings.apiKey || '').trim();
}

async function callDeepSeek({ system, user, maxTokens = 600, temperature = 0.3, timeout = 25 }) {
  const key = apiKey();
  if (!key) throw new AIError('no_key');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout * 1000);
  let res;
  try {
    res = await fetch(DEEPSEEK_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: DEEPSEEK_MODEL,
        thinking: { type: 'disabled' },
        temperature,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: ctrl.signal,
    });
  } catch (e) {
    clearTimeout(timer);
    if (e?.name === 'AbortError') throw new AIError('timeout');
    throw new AIError('network', String(e));
  }
  clearTimeout(timer);
  if ([401, 402, 403].includes(res.status)) throw new AIError('unauthorized');
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new AIError('bad', `HTTP ${res.status} ${text.slice(0, 200)}`);
  }
  const data = await res.json().catch(() => null);
  const content = data?.choices?.[0]?.message?.content;
  if (!content || !String(content).trim()) throw new AIError('bad', 'empty content');
  return String(content).trim();
}

function stripCodeFence(content) {
  let text = String(content).trim();
  if (text.startsWith('```')) {
    text = text.replace(/```json/g, '').replace(/```/g, '').trim();
  }
  return text;
}

function jsonFromAI(content) {
  const text = stripCodeFence(content);
  try {
    return JSON.parse(text);
  } catch (e) {
    // 容错：截取第一个 { 到最后一个 }
    const i = text.indexOf('{');
    const j = text.lastIndexOf('}');
    if (i >= 0 && j > i) {
      try { return JSON.parse(text.slice(i, j + 1)); } catch { /* fallthrough */ }
    }
    throw new AIError('bad', text.slice(0, 200));
  }
}

function num(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  if (typeof v === 'string') {
    const m = v.match(/[-+]?\d+(?:\.\d+)?/);
    return m ? Number(m[0]) : 0;
  }
  return 0;
}

// MARK: - 一句话 → 多条记录意图

const VALID_MEALS = new Set(['breakfast', 'lunch', 'dinner', 'latenight', 'alcohol', 'beverage', 'nosh']);

function parseTimeStr(s, fallback) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(s || '').trim());
  if (!m) return fallback;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), 0, 0);
  return isNaN(d.getTime()) ? fallback : d;
}

function guessMealByHour(date) {
  const h = date.getHours();
  if (h >= 5 && h < 10) return 'breakfast';
  if (h >= 10 && h < 15) return 'lunch';
  if (h >= 15 && h < 21) return 'dinner';
  if (h >= 21 && h < 22) return 'nosh';
  return 'latenight';
}

function nowStr(now) {
  const d = now instanceof Date ? now : new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function parsePrompt(now) {
  return `你是饮食记录助手。现在的时间是 ${now}。用户会说一句日常的话（可能同时提到多个时间段的饮食，如"昨晚吃了火锅，今天早上吃了包子"），你要把提到的每一次饮食/喝水/运动都解析成独立的记录。

严格遵守以下规则：
1. 只输出一个 JSON 对象，不要输出任何解释文字，不要用 markdown 代码块包裹。
2. 输出格式必须是：
{"entries":[{"kind":"food","items":[{"name":"米饭","grams":200,"kcal":230}],"water_ml":0,"exercise":{"name":"","kcal":0},"meal":"lunch","time":"${now}","note":"估算依据一句话"}],"note":"整句的补充说明，没有就空字符串"}
3. 用户提到几次饮食，entries 就有几条（按提到的时间顺序排）。kind 只能是 food（吃东西）、water（喝水）、exercise（运动）三个之一。
4. time 是这条记录发生的具体时间，格式必须是 "yyyy-MM-dd HH:mm"（如 "${now}"）。「昨晚」按昨天 20:00 算、「今天早上」按今天 08:00、「中午」按 12:00、「刚才/没提时间」按当前时间。用户说了具体时间（如"晚上9点"）就用那个。
5. meal 是这条的餐次，只能是 breakfast/lunch/dinner/latenight/alcohol/beverage/nosh 之一，按 time 的时间段和内容判断：早上 breakfast、中午 lunch、傍晚 15-21 点 dinner、21-22 点 nosh、22 点到凌晨 5 点 latenight、酒水 alcohol、饮料 beverage。water 和 exercise 填空字符串。
6. kind=food 时 items 填这份的所有食物：name 用中文常见叫法，grams 估可食用部分重量（整数），kcal 估这份总热量（整数，中餐按常见做法估用油量）。water_ml 和 exercise 填空值。
7. kind=water 时 water_ml 填毫升数（整数），没说量按 250 估并在 note 说明。
8. kind=exercise 时 exercise 填 {"name":"跑步","kcal":300}，kcal 按常见强度估算，没说时长按 30 分钟估并在 note 说明。
9. 用户说了具体数字（碗数、杯数、毫升、分钟）必须用它。
10. 完全听不懂在说什么时，返回 {"entries":[],"note":"没听懂"}。
11. 不要输出 JSON 以外的任何字符。`;
}

/**
 * 解析一句话，返回 { entries: [...], note }。
 * entry: { kind, items:[{name,grams,kcal}], waterMl, exercise:{name,kcal}, meal, time: Date, note }
 */
export async function parseSentence(text) {
  const now = new Date();
  const content = await callDeepSeek({
    system: parsePrompt(nowStr(now)),
    user: text,
    maxTokens: 900,
    temperature: 0.1,
  });
  const raw = jsonFromAI(content);
  const rawEntries = Array.isArray(raw?.entries) ? raw.entries : [];
  const entries = [];
  for (const e of rawEntries) {
    const kind = ['food', 'water', 'exercise'].includes(e?.kind) ? e.kind : 'food';
    const items = (Array.isArray(e?.items) ? e.items : []).map(it => ({
      name: String(it?.name || '').trim(),
      grams: Math.max(1, Math.round(num(it?.grams))),
      kcal: Math.max(0, Math.round(num(it?.kcal))),
    })).filter(it => it.name);
    const waterMl = Math.max(0, Math.round(num(e?.water_ml)));
    const exName = String(e?.exercise?.name || '').trim();
    const exKcal = Math.max(0, Math.round(num(e?.exercise?.kcal)));
    // 单条有效性：废条跳过，不挡其他条
    if (kind === 'food' && items.length === 0) continue;
    if (kind === 'water' && waterMl <= 0) continue;
    if (kind === 'exercise' && !exName) continue;
    const time = parseTimeStr(e?.time, now);
    let meal = VALID_MEALS.has(String(e?.meal || '').toLowerCase()) ? String(e.meal).toLowerCase() : null;
    if (kind !== 'food' || !meal) meal = kind === 'food' ? (meal || guessMealByHour(time)) : '';
    entries.push({
      kind,
      items,
      waterMl,
      exercise: { name: exName, kcal: exKcal },
      meal,
      time,
      note: e?.note || '',
    });
  }
  if (entries.length === 0) {
    throw new AIError('empty', raw?.note || raw?.message || '');
  }
  return { entries, note: raw?.note || '' };
}

// MARK: - 每日建议

const ADVICE_PROMPT = `你是用户的私人饮食顾问。你会收到用户最近几天的真实饮食记录，你要基于记录给出具体建议。

严格遵守以下规则：
1. 输出 2 到 4 句话，每句单独一行，不要编号，不要 markdown，不要表情。
2. 每句话必须基于记录里的真实数据（提到具体食物、天数、数字），例如"你这三天都没吃蔬菜""昨天宵夜占了全天热量的一半"。
3. 禁止空泛的话："均衡饮食""少吃油腻""多喝水""注意营养搭配"这类没有信息量的句子一个字都不能出现。
4. 语气平和，像朋友随口一提，不说教，禁止"你必须""你不该""建议你一定要"。
5. 最多指出一个问题加一个可行的改法，不要列一堆毛病。
6. 记录太少时（不足两天），就说"记录还少，先正常吃，记满几天再看分析"。
7. 只输出建议句子本身。`;

/** 打包近 7 天记录成文本（同 iOS ChatAssistantHelper.packRecentSummary）。 */
export function recentSummaryText() {
  const end = new Date();
  const start = new Date(end.getTime() - 6 * 86400000);
  const fromKey = dayKeyOf(start, store.profile);
  const intake = store.intake.filter(r => !r.deleted_at && r.day_key >= fromKey);
  const water = store.water.filter(r => !r.deleted_at && r.day_key >= fromKey);

  const byDay = {};
  for (const r of intake) (byDay[r.day_key] ||= []).push(r);
  const waterByDay = {};
  for (const r of water) waterByDay[r.day_key] = (waterByDay[r.day_key] || 0) + Number(r.ml || 0);

  const keys = [...new Set([...Object.keys(byDay), ...Object.keys(waterByDay)])].sort();
  const lines = [];
  let hasFood = false;
  for (const key of keys) {
    const dayPart = key.slice(5);
    let line = dayPart + '：';
    const meals = (byDay[key] || []).sort((a, b) => new Date(a.eaten_at) - new Date(b.eaten_at));
    if (meals.length) {
      hasFood = true;
      const total = Math.round(meals.reduce((s, r) => s + Number(r.kcal || 0), 0));
      const detail = meals.map(r => `${r.food_name}${Math.round(Number(r.kcal || 0))}大卡`).join('、');
      line += `吃了${detail}，合计${total}大卡`;
    } else {
      line += '没记吃东西';
    }
    if (waterByDay[key] > 0) line += `；喝水${Math.round(waterByDay[key])}毫升`;
    lines.push(line);
  }
  if (!lines.length) lines.push('（最近七天没有记录）');
  const w = latestWeight();
  if (w != null) lines.push(`最新体重${w.toFixed(1)}公斤`);
  return { text: lines.join('\n'), hasFood };
}

export async function advise() {
  const pack = recentSummaryText();
  if (!pack.hasFood) throw new AIError('empty', 'no food');
  const content = await callDeepSeek({
    system: ADVICE_PROMPT,
    user: pack.text,
    maxTokens: 400,
    temperature: 0.5,
  });
  const text = stripCodeFence(content);
  const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 4);
  if (!lines.length) throw new AIError('bad');
  return lines.join('\n');
}

// MARK: - 拍照识别（多模态）

const VISION_PROMPT = `你是一个中餐食物热量估算助手。用户会给你一张饭菜照片，你需要识别出图中所有可食用的食物，并估算每一样的重量和热量。

严格遵守以下规则：
1. 只输出一个 JSON 对象，不要输出任何解释文字，不要用 markdown 代码块包裹。
2. 输出格式必须是：
{"items":[{"name":"红烧肉","grams":150,"kcal":480,"protein_g":15,"carb_g":10,"fat_g":42}],"note":"估算依据一句话"}
3. name 用中文常见叫法，不要带品牌名。
4. grams 是估的可食用部分重量（不含骨头、壳、餐具），整数。
5. kcal 是这份食物的总热量，整数。中餐按常见做法估算用油量，炒菜类默认按"中等油量"。
6. 无法确定是什么食物时，宁可给一个近似的中餐名称并给出保守估计，也不要返回空数组。
7. 汤类只算固体部分和少量油脂，不要按整碗水的重量算。
8. items 按份量从大到小排列。
9. 如果图中没有食物，返回 {"items":[],"note":"未识别到食物"}。
10. 不要输出 JSON 以外的任何字符，包括前后空格和换行说明。`;

/** 把图片压到最长边 1024 的 JPEG dataURL。 */
export function compressImageFile(file, maxSide = 1024, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('图片解码失败'));
      img.onload = () => {
        let { width, height } = img;
        const scale = Math.min(1, maxSide / Math.max(width, height));
        width = Math.round(width * scale);
        height = Math.round(height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export async function estimateImage(dataUrl) {
  const key = apiKey();
  if (!key) throw new AIError('no_key');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25 * 1000);
  let res;
  try {
    res = await fetch(DEEPSEEK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` },
      body: JSON.stringify({
        model: DEEPSEEK_MODEL,
        thinking: { type: 'disabled' },
        temperature: 0.1,
        max_tokens: 2000,
        messages: [
          { role: 'system', content: VISION_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: '识别这张图里的食物，估算份量和热量。' },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
      signal: ctrl.signal,
    });
  } catch (e) {
    clearTimeout(timer);
    if (e?.name === 'AbortError') throw new AIError('timeout');
    throw new AIError('network', String(e));
  }
  clearTimeout(timer);
  if ([401, 402, 403].includes(res.status)) throw new AIError('unauthorized');
  if (!res.ok) throw new AIError('bad', `HTTP ${res.status}`);
  const data = await res.json().catch(() => null);
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new AIError('bad');
  const raw = jsonFromAI(content);
  const items = (Array.isArray(raw?.items) ? raw.items : []).map(it => ({
    name: String(it?.name || '').trim(),
    grams: Math.max(1, Math.round(num(it?.grams))),
    kcal: Math.max(0, Math.round(num(it?.kcal))),
  })).filter(it => it.name);
  if (!items.length) throw new AIError('empty', raw?.note || '未识别到食物');
  return { items, note: raw?.note || '' };
}
