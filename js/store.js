// 日食记网页版 · 本地状态 + 云端读写（数据与 iOS 版共用同一个 Supabase 库）

import {
  getRows, upsertRows, patchRows, fetchAllForUser, currentUid,
} from './supabase.js';
import {
  uid, naturalDayKey, dayKeyOf, noonOfDayKey, sum, clamp,
  elapsedSecondsOfPeriod, streakFromDayKeys, isTodayKey,
} from './util.js';

// MARK: - 餐次定义（与 iOS Models.swift 对齐）

export const MEAL_TYPES = [
  { value: 'breakfast', label: '早餐', slot: 'breakfast' },
  { value: 'lunch', label: '午餐', slot: 'lunch' },
  { value: 'dinner', label: '晚餐', slot: 'dinner' },
  { value: 'latenight', label: '宵夜', slot: 'snack' },
  { value: 'alcohol', label: '酒水', slot: 'snack' },
  { value: 'beverage', label: '饮料', slot: 'snack' },
  { value: 'nosh', label: '零食', slot: 'snack' },
];
const MEAL_MAP = Object.fromEntries(MEAL_TYPES.map(m => [m.value, m]));

/** 餐卡槽位（首页四张卡）。 */
export const SLOTS = [
  { value: 'breakfast', label: '早餐', icon: 'sunrise' },
  { value: 'lunch', label: '午餐', icon: 'sun' },
  { value: 'dinner', label: '晚餐', icon: 'moon' },
  { value: 'snack', label: '其他', icon: 'bag' },
];

/** mealType 的显示名（内置走 label，历史 snack 显示「加餐」，未知/自建原样返回）。 */
export function mealLabel(value) {
  if (value === 'snack') return '加餐';
  return MEAL_MAP[value]?.label ?? value ?? '';
}

/** mealType 归到哪张餐卡。自建分类、历史 snack 都归「其他」。 */
export function slotOfMeal(mealType) {
  const m = MEAL_MAP[mealType];
  if (m) return m.slot;
  if (mealType === 'snack') return 'snack';
  return 'snack';
}

/** 「其他」卡末位补「加餐」历史值是否有用：不进选择器。 */

/** 推断默认餐次（按小时）。 */
export function guessMeal(date = new Date()) {
  const h = date.getHours();
  if (h >= 5 && h < 10) return 'breakfast';
  if (h >= 10 && h < 15) return 'lunch';
  if (h >= 15 && h < 21) return 'dinner';
  if (h >= 21 && h < 22) return 'nosh';
  return 'latenight';
}

/** 点某张卡「+」的默认餐次。 */
export function defaultMealForSlot(slot) {
  if (slot === 'snack') {
    const g = guessMeal();
    return (g === 'latenight' || g === 'nosh') ? g : 'nosh';
  }
  return slot;
}

// MARK: - 本地设置（API key、消耗开关）

const SETTINGS_KEY = 'shiji.settings';
const DEFAULT_SETTINGS = { apiKey: '', basalProrated: false, countActivity: true };

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return { ...DEFAULT_SETTINGS, ...(raw ? JSON.parse(raw) : {}) };
  } catch { return { ...DEFAULT_SETTINGS }; }
}

// MARK: - 全局状态

export const store = {
  profile: null,
  intake: [],
  activity: [],
  water: [],
  body: [],
  energy: {},        // dayKey -> active_kcal（iOS 每晚推上来）
  health: {},        // dayKey -> daily_health 行（心率/睡眠，快捷指令上传）
  chat: [],          // [{id, role, kind, text, createdAt}]
  loaded: false,
  syncError: '',
  settings: loadSettings(),
  ui: {
    tab: 'chat',               // chat | record | health | me
    selectedDayKey: null,
    calMonth: null,            // Date（当月 1 号）
    calCollapsed: false,
    chatDraft: '',
    generatingAdvice: false,
    uploadToken: null,          // 快捷指令上传令牌（「我的」页首次进入时向云端取）
    uploadTokenLoading: false,
  },
};

export function saveSettings(patch) {
  store.settings = { ...store.settings, ...patch };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(store.settings));
}

// MARK: - 聊天消息（只存本机，按 uid 分开）

function chatKey() { return `shiji.chat.${currentUid()}`; }

function loadChat() {
  try {
    const raw = localStorage.getItem(chatKey());
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

export function saveChat() {
  try { localStorage.setItem(chatKey(), JSON.stringify(store.chat)); } catch { /* 满了就算了 */ }
}

export function pushChat({ role, kind = 'chat', text }) {
  store.chat.push({ id: uid(), role, kind, text, createdAt: new Date().toISOString() });
  saveChat();
}

export function clearChat() {
  store.chat = [];
  saveChat();
}

// MARK: - 加载全部数据

export async function loadAll() {
  const uid0 = currentUid();
  if (!uid0) return;
  store.syncError = '';
  try {
    const [profileRows, intake, activity, water, body] = await Promise.all([
      getRows('profiles', { id: `eq.${uid0}`, limit: 1 }),
      fetchAllForUser('intake_records', uid0),
      fetchAllForUser('activity_records', uid0),
      fetchAllForUser('water_records', uid0),
      fetchAllForUser('body_records', uid0),
    ]);
    // daily_energy 是 v0.9.4 新表，可能还没建；失败就当空
    let energyRows = [];
    try {
      energyRows = await fetchAllForUser('daily_energy', uid0);
    } catch (e) {
      console.warn('daily_energy 读取失败（可能表未建）', e);
    }
    store.profile = profileRows[0] || null;
    store.intake = intake;
    store.activity = activity;
    store.water = water;
    store.body = body;
    store.energy = {};
    for (const r of energyRows) {
      if (r?.day_key) store.energy[r.day_key] = Number(r.active_kcal) || 0;
    }
    // daily_health 是 v0.9.4-web.3 新表，可能还没建；失败就当空
    let healthRows = [];
    try {
      healthRows = await fetchAllForUser('daily_health', uid0);
    } catch (e) {
      console.warn('daily_health 读取失败（可能表未建）', e);
    }
    store.health = {};
    for (const r of healthRows) {
      if (r?.day_key) store.health[r.day_key] = r;
    }
    store.chat = loadChat();
    store.ui.selectedDayKey = dayKeyOf(new Date(), store.profile);
    const now = new Date();
    store.ui.calMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    store.loaded = true;
  } catch (e) {
    store.syncError = String(e?.message || e);
    throw e;
  }
}

export function hasProfile() {
  return store.profile?.onboarded === true;
}

// MARK: - 基础代谢（Mifflin-St Jeor，与 iOS UserProfile 一致）

export function fullAge(birthDate, on = new Date()) {
  const b = birthDate instanceof Date ? birthDate : new Date(birthDate);
  let age = on.getFullYear() - b.getFullYear();
  const bm = b.getMonth(), bd = b.getDate();
  const nm = on.getMonth(), nd = on.getDate();
  if (nm < bm || (nm === bm && nd < bd)) age -= 1;
  return age;
}

export function computeBasal(sex, birthDate, heightCm, weightKg) {
  const age = fullAge(birthDate);
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  return Math.round(sex === 'female' ? base - 161 : base + 5);
}

// MARK: - 派生计算

export function todayKey() {
  return dayKeyOf(new Date(), store.profile);
}

export function intakeOfDay(dayKey) {
  return store.intake.filter(r => r.day_key === dayKey && !r.deleted_at);
}

export function activityOfDay(dayKey) {
  return store.activity.filter(r => r.day_key === dayKey && !r.deleted_at);
}

export function waterOfDay(dayKey) {
  return store.water.filter(r => r.day_key === dayKey && !r.deleted_at);
}

export function waterTotalOfDay(dayKey) {
  return sum(waterOfDay(dayKey), r => r.ml);
}

export function intakeTotalOfDay(dayKey) {
  return sum(intakeOfDay(dayKey), r => r.kcal);
}

/** iOS 推上来的 HealthKit 活动能量（没有就是 0）。 */
export function activeKcalOfDay(dayKey) {
  return Number(store.energy[dayKey]) || 0;
}

/** 手动运动合计（activity_records）。 */
export function manualKcalOfDay(dayKey) {
  return sum(activityOfDay(dayKey), r => r.kcal);
}

export function basalKcal() {
  return Number(store.profile?.basal_kcal) || 0;
}

/**
 * 当天消耗（唯一算法，与 iOS DailySummary.burnKcal 对齐）。
 * 基础代谢（可开关按小时折算）+ 运动（活动能量 + 手动运动，可关闭计入）。
 */
export function burnKcal(dayKey, { partial } = {}) {
  const isToday = isTodayKey(dayKey, store.profile);
  const usePartial = partial ?? isToday;
  let basal = basalKcal();
  if (usePartial && store.settings.basalProrated) {
    basal = basal * elapsedSecondsOfPeriod(new Date(), store.profile) / 86400;
  }
  if (!store.settings.countActivity) return basal;
  return basal + activeKcalOfDay(dayKey) + manualKcalOfDay(dayKey);
}

/** 最新体重（body_records 未删、按 measured_at 最大）。 */
export function latestWeight() {
  const list = store.body.filter(r => !r.deleted_at);
  if (!list.length) return null;
  list.sort((a, b) => new Date(b.measured_at) - new Date(a.measured_at));
  return Number(list[0].weight_kg) || null;
}

/** 近 7 天体重平均。 */
export function avgWeightRecent7() {
  const cutoff = Date.now() - 7 * 86400000;
  const list = store.body.filter(r => !r.deleted_at && new Date(r.measured_at).getTime() >= cutoff);
  if (!list.length) return null;
  return sum(list, r => r.weight_kg) / list.length;
}

/** 推荐喝水目标：体重 × 35 ml，取整到 100，夹在 1500–4000。没体重用 2000。 */
export function recommendedWater(weightKg) {
  if (!weightKg || weightKg <= 0) return 2000;
  const raw = Math.round((weightKg * 35) / 100) * 100;
  return clamp(raw, 1500, 4000);
}

export function waterTarget() {
  const over = Number(store.profile?.water_target_ml);
  if (over > 0) return over;
  return recommendedWater(latestWeight());
}

/** 连续记录天数（按 IntakeRecord 的 dayKey，与 iOS 聊天页口径一致）。 */
export function streakInfo() {
  const keys = store.intake.filter(r => !r.deleted_at).map(r => r.day_key);
  return streakFromDayKeys(keys, todayKey());
}

/** 某天三餐打卡是否完成（只认内置早/午/晚，和 iOS 清单一致）。 */
export function mealDone(dayKey, slot) {
  return intakeOfDay(dayKey).some(r => {
    const m = MEAL_MAP[r.meal_type];
    return m && m.slot === slot;
  });
}

/** 下午 15 点后的默认。留空给 view 用。 */

// MARK: - 档案（首次引导 / 设置）

export async function saveOnboarding({ sex, birthDate, heightCm, weightKg }) {
  const uid0 = currentUid();
  const now = new Date().toISOString();
  const basal = computeBasal(sex, birthDate, heightCm, weightKg);
  const profileRow = {
    id: uid0,
    sex,
    birth_date: naturalDayKey(birthDate),
    height_cm: heightCm,
    basal_kcal: basal,
    basal_computed_at: now,
    day_start_minutes: 0,
    water_target_ml: null,
    onboarded: true,
    created_at: now,
    updated_at: now,
  };
  await upsertRows('profiles', [profileRow]);
  const bodyRow = {
    id: uid(), user_id: uid0, weight_kg: weightKg,
    measured_at: now, source: 'manual', health_uuid: null,
    deleted_at: null, created_at: now, updated_at: now,
  };
  await upsertRows('body_records', [bodyRow]);
  store.profile = profileRow;
  store.body.push(bodyRow);
}

export async function updateProfile(patch) {
  const uid0 = currentUid();
  const body = { ...patch, updated_at: new Date().toISOString() };
  await patchRows('profiles', { id: `eq.${uid0}` }, body);
  store.profile = { ...(store.profile || {}), ...body };
}

export async function setWaterTarget(ml) {
  await updateProfile({ water_target_ml: ml > 0 ? ml : null });
}

/** 用近 7 天平均体重重算基础消耗。 */
export async function recalcBasalFromRecentAverage() {
  const avg = avgWeightRecent7() ?? latestWeight();
  if (!avg) throw new Error('还没有体重记录');
  const p = store.profile || {};
  if (!p.height_cm || !p.birth_date) throw new Error('档案还缺身高、生日');
  const basal = computeBasal(p.sex || 'male', new Date(p.birth_date), Number(p.height_cm), avg);
  await updateProfile({ basal_kcal: basal, basal_computed_at: new Date().toISOString() });
  return basal;
}

// MARK: - 进食记录

export async function addIntake({ foodName, grams, kcal, mealType, eatenAt, source = 'manual' }) {
  const uid0 = currentUid();
  const at = eatenAt instanceof Date ? eatenAt : new Date(eatenAt);
  const now = new Date().toISOString();
  const row = {
    id: uid(), user_id: uid0,
    food_name: String(foodName || '').trim() || '食物',
    kcal: Math.max(0, Number(kcal) || 0),
    grams: grams == null ? 100 : Math.max(1, Number(grams) || 100),
    meal_type: mealType || guessMeal(at),
    eaten_at: at.toISOString(),
    day_key: dayKeyOf(at, store.profile),
    source,
    deleted_at: null,
    created_at: now, updated_at: now,
  };
  await upsertRows('intake_records', [row]);
  store.intake.push(row);
  return row;
}

export async function updateIntake(id, patch) {
  const rec = store.intake.find(r => r.id === id);
  if (!rec) return;
  const now = new Date().toISOString();
  const body = { ...patch, updated_at: now };
  if (patch.eaten_at) {
    body.day_key = dayKeyOf(new Date(patch.eaten_at), store.profile);
  }
  await patchRows('intake_records', { id: `eq.${id}` }, body);
  Object.assign(rec, body);
}

export async function deleteIntake(id) {
  const rec = store.intake.find(r => r.id === id);
  if (!rec) return null;
  const now = new Date().toISOString();
  await patchRows('intake_records', { id: `eq.${id}` }, { deleted_at: now, updated_at: now });
  rec.deleted_at = now; rec.updated_at = now;
  return rec; // 给撤销用
}

export async function restoreIntake(id) {
  const rec = store.intake.find(r => r.id === id);
  if (!rec) return;
  const now = new Date().toISOString();
  await patchRows('intake_records', { id: `eq.${id}` }, { deleted_at: null, updated_at: now });
  rec.deleted_at = null; rec.updated_at = now;
}

// MARK: - 手动运动

export async function addActivity({ name, kcal, occurredAt, source = 'manual' }) {
  const uid0 = currentUid();
  const at = occurredAt instanceof Date ? occurredAt : new Date(occurredAt);
  const now = new Date().toISOString();
  const row = {
    id: uid(), user_id: uid0,
    name: String(name || '').trim() || '运动',
    kcal: Math.max(0, Number(kcal) || 0),
    occurred_at: at.toISOString(),
    day_key: dayKeyOf(at, store.profile),
    source, deleted_at: null, created_at: now, updated_at: now,
  };
  await upsertRows('activity_records', [row]);
  store.activity.push(row);
  return row;
}

export async function updateActivity(id, patch) {
  const rec = store.activity.find(r => r.id === id);
  if (!rec) return;
  const now = new Date().toISOString();
  const body = { ...patch, updated_at: now };
  if (patch.occurred_at) {
    body.day_key = dayKeyOf(new Date(patch.occurred_at), store.profile);
  }
  await patchRows('activity_records', { id: `eq.${id}` }, body);
  Object.assign(rec, body);
}

export async function deleteActivity(id) {
  const rec = store.activity.find(r => r.id === id);
  if (!rec) return null;
  const now = new Date().toISOString();
  await patchRows('activity_records', { id: `eq.${id}` }, { deleted_at: now, updated_at: now });
  rec.deleted_at = now; rec.updated_at = now;
  return rec;
}

export async function restoreActivity(id) {
  const rec = store.activity.find(r => r.id === id);
  if (!rec) return;
  const now = new Date().toISOString();
  await patchRows('activity_records', { id: `eq.${id}` }, { deleted_at: null, updated_at: now });
  rec.deleted_at = null; rec.updated_at = now;
}

// MARK: - 喝水

export async function addWater({ ml, drunkAt }) {
  const uid0 = currentUid();
  const at = drunkAt instanceof Date ? drunkAt : new Date(drunkAt);
  const now = new Date().toISOString();
  const row = {
    id: uid(), user_id: uid0,
    ml: clamp(Math.round(Number(ml) || 0), 1, 5000),
    drunk_at: at.toISOString(),
    day_key: dayKeyOf(at, store.profile),
    health_uuid: null,
    deleted_at: null, created_at: now, updated_at: now,
  };
  await upsertRows('water_records', [row]);
  store.water.push(row);
  return row;
}

export async function updateWater(id, patch) {
  const rec = store.water.find(r => r.id === id);
  if (!rec) return;
  const now = new Date().toISOString();
  const body = { ...patch, updated_at: now };
  if (patch.drunk_at) {
    body.day_key = dayKeyOf(new Date(patch.drunk_at), store.profile);
  }
  await patchRows('water_records', { id: `eq.${id}` }, body);
  Object.assign(rec, body);
}

export async function deleteWater(id) {
  const rec = store.water.find(r => r.id === id);
  if (!rec) return null;
  const now = new Date().toISOString();
  await patchRows('water_records', { id: `eq.${id}` }, { deleted_at: now, updated_at: now });
  rec.deleted_at = now; rec.updated_at = now;
  return rec;
}

export async function restoreWater(id) {
  const rec = store.water.find(r => r.id === id);
  if (!rec) return;
  const now = new Date().toISOString();
  await patchRows('water_records', { id: `eq.${id}` }, { deleted_at: null, updated_at: now });
  rec.deleted_at = null; rec.updated_at = now;
}

// MARK: - 体重

export async function addBody(weightKg, measuredAt = new Date()) {
  const uid0 = currentUid();
  const at = measuredAt instanceof Date ? measuredAt : new Date(measuredAt);
  const now = new Date().toISOString();
  const row = {
    id: uid(), user_id: uid0,
    weight_kg: Number(weightKg),
    measured_at: at.toISOString(),
    source: 'manual', health_uuid: null,
    deleted_at: null, created_at: now, updated_at: now,
  };
  await upsertRows('body_records', [row]);
  store.body.push(row);
  return row;
}

export async function deleteBody(id) {
  const rec = store.body.find(r => r.id === id);
  if (!rec) return null;
  const now = new Date().toISOString();
  await patchRows('body_records', { id: `eq.${id}` }, { deleted_at: now, updated_at: now });
  rec.deleted_at = now; rec.updated_at = now;
  return rec;
}

export async function restoreBody(id) {
  const rec = store.body.find(r => r.id === id);
  if (!rec) return;
  const now = new Date().toISOString();
  await patchRows('body_records', { id: `eq.${id}` }, { deleted_at: null, updated_at: now });
  rec.deleted_at = null; rec.updated_at = now;
}

// MARK: - 月历环（与 CalendarView.ringColor / ringProgress 一致）

export function ringInfo(dayKey) {
  const intakeCount = intakeOfDay(dayKey).length;
  if (intakeCount === 0) {
    return { hasData: false, color: 'ink3', progress: 0 };
  }
  const intakeK = intakeTotalOfDay(dayKey);
  const burn = burnKcal(dayKey, { partial: false }); // 全天口径
  const d = intakeK - burn;
  let color;
  if (d <= 0) color = 'deficit';
  else if (burn <= 0) color = 'surplusMax';
  else {
    const over = d / burn;
    color = over <= 0.2 ? 'surplus' : (over <= 0.5 ? 'surplusDeep' : 'surplusMax');
  }
  const progress = burn > 0 ? clamp(intakeK / burn, 0, 1) : 0;
  return { hasData: true, color, progress };
}

/** 有进食但没有活动数据 → 月历格子下面的小点。 */
export function noActivity(dayKey) {
  const hasIntake = intakeOfDay(dayKey).length > 0;
  return hasIntake && activeKcalOfDay(dayKey) <= 0 && manualKcalOfDay(dayKey) <= 0;
}
