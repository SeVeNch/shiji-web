// 日食记网页版 · 工具函数（时间 / dayKey / 格式化 / 转义）

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export function uid() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  // 兜底：老浏览器
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

export function pad2(n) { return String(n).padStart(2, '0'); }

/** 本地自然日 "yyyy-MM-dd"（不看切点）。 */
export function naturalDayKey(d) {
  const x = d instanceof Date ? d : new Date(d);
  return `${x.getFullYear()}-${pad2(x.getMonth() + 1)}-${pad2(x.getDate())}`;
}

/**
 * 按切点算「这一天」的 dayKey。
 * 切点变更历史（day_start_changes）按生效自然日逐条套用，和历史数据保持一致。
 */
export function cutMinutesFor(date, profile) {
  let m = Number(profile?.day_start_minutes) || 0;
  const key = naturalDayKey(date);
  const changes = Array.isArray(profile?.day_start_changes) ? profile.day_start_changes : [];
  for (const ch of changes) {
    if (ch && ch.dayKey && typeof ch.minutes === 'number' && key >= ch.dayKey) m = ch.minutes;
  }
  return m;
}

/** 某时刻所属「周期」的 dayKey。 */
export function dayKeyOf(date, profile) {
  const d = date instanceof Date ? date : new Date(date);
  const mins = cutMinutesFor(d, profile);
  const shifted = new Date(d.getTime() - mins * 60000);
  return naturalDayKey(shifted);
}

/** 该 dayKey 那天中午 12:00（本地）。用于把 dayKey 变回日期做格式化。 */
export function noonOfDayKey(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
  if (!m) return new Date();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
}

/** 「12月19日」。传入 dayKey 或 Date。 */
export function fmtMonthDay(v) {
  const d = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? noonOfDayKey(v) : new Date(v);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

/** 「14:05」。 */
export function fmtTime(v) {
  const d = v instanceof Date ? v : new Date(v);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 「2026-12-19 08:30」→ 表单用 datetime-local 的格式 "2026-12-19T08:30"。 */
export function toLocalInputValue(v) {
  const d = v instanceof Date ? v : new Date(v);
  return `${naturalDayKey(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** datetime-local 的值 → Date（按本地时区）。 */
export function fromLocalInputValue(s) {
  if (!s) return new Date();
  const d = new Date(s);
  return isNaN(d.getTime()) ? new Date() : d;
}

/** 该时刻所属周期的开始时刻（Date）。 */
export function startOfPeriod(date, profile) {
  const d = date instanceof Date ? date : new Date(date);
  const mins = cutMinutesFor(d, profile);
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  start.setMinutes(start.getMinutes() + mins);
  if (d < start) start.setDate(start.getDate() - 1);
  return start;
}

/** 周期开始到现在的已过秒数（夹在 0~86400）。 */
export function elapsedSecondsOfPeriod(date, profile) {
  const d = date instanceof Date ? date : new Date(date);
  const start = startOfPeriod(d, profile);
  const secs = (d.getTime() - start.getTime()) / 1000;
  return Math.min(Math.max(secs, 0), 86400);
}

/** 时间排序用（升序）。 */
export function byTime(dateField) {
  return (a, b) => new Date(a[dateField]).getTime() - new Date(b[dateField]).getTime();
}

export function sum(list, f = x => x) {
  return list.reduce((acc, x) => acc + (Number(f(x)) || 0), 0);
}

export function clamp(v, lo, hi) { return Math.min(Math.max(v, lo), hi); }

/** 四舍五入取整（显示用）。 */
export function round0(v) { return Math.round(Number(v) || 0); }

/** 今日 yyyy年M月。 */
export function monthTitle(d) {
  const x = d instanceof Date ? d : new Date(d);
  return `${x.getFullYear()} 年 ${x.getMonth() + 1} 月`;
}

/** 连续天数：从今天（或昨天）往前数，dayKey 集合里连续有记录的天数。 */
export function streakFromDayKeys(dayKeys, todayKey) {
  const keys = new Set(dayKeys);
  if (keys.size === 0) return { days: 0, longest: 0 };
  // 最长
  const sorted = [...keys].sort();
  let longest = 1, run = 1;
  for (let i = 1; i < sorted.length; i++) {
    const prev = noonOfDayKey(sorted[i - 1]);
    const cur = noonOfDayKey(sorted[i]);
    const diffDays = Math.round((cur - prev) / 86400000);
    run = diffDays === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  // 当前连续
  let cursor = todayKey;
  if (!keys.has(cursor)) {
    const t = noonOfDayKey(todayKey);
    t.setDate(t.getDate() - 1);
    cursor = naturalDayKey(t);
    if (!keys.has(cursor)) return { days: 0, longest };
  }
  let days = 0;
  while (keys.has(cursor)) {
    days++;
    const t = noonOfDayKey(cursor);
    t.setDate(t.getDate() - 1);
    cursor = naturalDayKey(t);
  }
  return { days, longest };
}

/** 判断是不是今天（按切点）。 */
export function isTodayKey(key, profile) {
  return key === dayKeyOf(new Date(), profile);
}
