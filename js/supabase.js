// 日食记网页版 · Supabase 客户端（Auth + REST，纯 fetch，无 SDK）
// 登录态存 localStorage；请求带 apikey + Bearer access_token。

import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const SESSION_KEY = 'shiji.session';

export class ApiError extends Error {
  constructor(status, message) {
    super(message || `请求失败(${status})`);
    this.status = status;
  }
}

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function saveSession(s) {
  if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  else localStorage.removeItem(SESSION_KEY);
}

let session = loadSession();
let refreshing = null;

export function getSession() { return session; }
export function currentUid() { return session?.user?.id || ''; }
export function currentEmail() { return session?.user?.email || ''; }
export function isSignedIn() { return !!session?.access_token; }

function toSession(data, fallbackEmail = '') {
  const expiresIn = Number(data.expires_in) || 3600;
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Date.now() + expiresIn * 1000 - 60_000, // 提前 60 秒当过期
    user: {
      id: data.user?.id || '',
      email: data.user?.email || fallbackEmail,
    },
  };
}

async function readError(res) {
  let msg = '';
  try {
    const data = await res.json();
    msg = data.error_description || data.msg || data.message || data.error || '';
  } catch { /* ignore */ }
  if (!msg) msg = `请求失败(${res.status})`;
  return new ApiError(res.status, msg);
}

/** 把 Supabase 的英文报错翻成能看懂的中文。 */
export function friendlyError(e) {
  const msg = String(e?.message || e || '');
  const low = msg.toLowerCase();
  if (low.includes('invalid login credentials')) return '邮箱或密码不对';
  if (low.includes('refresh token') || low.includes('jwt') || low.includes('登录已过期')) return '登录已过期，请重新登录';
  if (low.includes('email not confirmed')) return '邮箱还没点确认，去邮箱点一下链接';
  if (low.includes('already registered') || low.includes('already been registered')) return '这个邮箱已经注册过了，直接登录吧';
  if (low.includes('password')) return '密码至少 6 位';
  if (low.includes('rate limit') || low.includes('too many')) return '操作太频繁，等一分钟再试';
  if (low.includes('failed to fetch') || low.includes('network') || low.includes('load failed')) return '连不上网络，检查一下信号';
  if (e?.status === 429) return '操作太频繁，等一分钟再试';
  if (e?.status >= 500) return '云端服务器出错了，稍后再试';
  return msg || '操作失败';
}

// MARK: - Auth

async function authRequest(path, { method = 'POST', body, token } = {}) {
  const headers = {
    'apikey': SUPABASE_KEY,
    'Content-Type': 'application/json',
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}${path}`, {
      method, headers, body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new ApiError(0, 'network');
  }
  if (!res.ok) throw await readError(res);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

export async function signIn(email, password) {
  const data = await authRequest('/auth/v1/token?grant_type=password', {
    body: { email, password },
  });
  if (!data?.access_token) throw new ApiError(400, '没有拿到登录凭证');
  session = toSession(data, email);
  saveSession(session);
  return session;
}

export async function signUp(email, password) {
  const data = await authRequest('/auth/v1/signup', { body: { email, password } });
  // 开启了邮箱确认时 data 里不会有 access_token
  if (data?.access_token) {
    session = toSession(data, email);
    saveSession(session);
    return { signedIn: true };
  }
  return { signedIn: false };
}

export async function signOut() {
  const old = session;
  session = null;
  saveSession(null);
  if (old?.access_token) {
    try {
      await authRequest('/auth/v1/logout', {
        body: { refresh_token: old.refresh_token },
        token: old.access_token,
      });
    } catch { /* 即使服务端吊销失败，本地也退出了 */ }
  }
}

async function refreshSession() {
  if (!session?.refresh_token) throw new ApiError(401, '登录已过期，请重新登录');
  const data = await authRequest('/auth/v1/token?grant_type=refresh_token', {
    body: { refresh_token: session.refresh_token },
  });
  const fresh = toSession(data, session.user?.email || '');
  if (!fresh.user.id) fresh.user.id = session.user?.id || '';
  if (!fresh.user.email) fresh.user.email = session.user?.email || '';
  session = fresh;
  saveSession(session);
  return session;
}

/** 拿一个没过期的 access token。 */
export async function ensureToken() {
  if (!session?.access_token) throw new ApiError(401, '还没登录');
  if (Date.now() < session.expires_at) return session.access_token;
  if (!refreshing) {
    refreshing = refreshSession().finally(() => { refreshing = null; });
  }
  const fresh = await refreshing;
  return fresh.access_token;
}

// MARK: - REST

function qs(params) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null) sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export async function rest(path, { method = 'GET', query, body, prefer, headers: extra } = {}) {
  const token = await ensureToken();
  const headers = {
    'apikey': SUPABASE_KEY,
    'Authorization': `Bearer ${token}`,
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    ...(extra || {}),
  };
  if (prefer) headers['Prefer'] = prefer;
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}${path}${qs(query)}`, {
      method, headers, body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new ApiError(0, 'network');
  }
  if (!res.ok) throw await readError(res);
  if (res.status === 204) return null;
  const text = await res.text();
  if (!text) return null;
  try { return JSON.parse(text); } catch { return text; }
}

export function getRows(table, params) {
  return rest(`/rest/v1/${table}`, { query: { select: '*', ...params } });
}

export function upsertRows(table, rows) {
  return rest(`/rest/v1/${table}`, {
    method: 'POST', body: rows,
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
}

export function patchRows(table, params, body) {
  return rest(`/rest/v1/${table}`, {
    method: 'PATCH', query: params, body,
    prefer: 'return=minimal',
  });
}

export function deleteRows(table, params) {
  return rest(`/rest/v1/${table}`, {
    method: 'DELETE', query: params, prefer: 'return=minimal',
  });
}

/** 调用数据库 RPC 函数（POST /rest/v1/rpc/<name>）。 */
export function callRpc(fn, args = {}) {
  return rest(`/rest/v1/rpc/${fn}`, { method: 'POST', body: args });
}

/** 分页把某张表里自己账号的全部行拉回来。 */
export async function fetchAllForUser(table, uid, orderCol = 'updated_at.asc') {
  const out = [];
  const size = 1000;
  let offset = 0;
  while (true) {
    const rows = await getRows(table, {
      'user_id': `eq.${uid}`,
      order: orderCol,
      limit: size,
      offset,
    });
    out.push(...rows);
    if (rows.length < size) break;
    offset += size;
    if (out.length > 50000) break; // 安全阀
  }
  return out;
}
