# 日食记 · 网页版（0.9.4-web.3）

在线地址（Cloudflare Pages）：**https://shiji-web-ebx.pages.dev/**

源码仓库：https://github.com/SeVeNch/shiji-web （另有一个 GitHub Pages 镜像 https://sevench.github.io/shiji-web/ ，以 Cloudflare 为准）

和 iOS 版共用同一个 Supabase 账号与数据。纯静态站点：原生 ES Module、无构建步骤、无第三方依赖，放到任意静态托管就能用。

## 本地运行

```bash
cd shijiweb
python3 -m http.server 8000
# 打开 http://localhost:8000
```

用手机测的话：电脑和手机连同一个 Wi-Fi，手机访问 `http://<电脑局域网 IP>:8000`。
语音识别（`SpeechRecognition`）和剪贴板等功能要求 `localhost` 或 HTTPS。

## 上线（Cloudflare Pages）

- 线上地址：https://shiji-web-ebx.pages.dev/ （Cloudflare Pages 项目 `shiji-web`，账号 5083d0bcb8e0f2bfda7e73f3c2b064b6，生产分支 `main`）。
- 更新部署（本机已登录 wrangler OAuth，凭据在 `~/Library/Preferences/.wrangler/config/default.toml`）：

```bash
cd shijiweb
rsync -a --exclude .git --exclude .gitignore --exclude .DS_Store ./ /tmp/shiji_deploy/
npx --yes wrangler@latest pages deploy /tmp/shiji_deploy --project-name shiji-web --branch main --commit-dirty=true
```

- 源码同步到 GitHub（`SeVeNch/shiji-web`，`main`）后，GitHub Pages 镜像也会自动重建：https://sevench.github.io/shiji-web/ 。
- `js/config.js` 里的 `SUPABASE_URL` / `SUPABASE_KEY` 是 publishable key，可公开，数据隔离靠 Supabase RLS；换项目时改这里。
- 不需要配置 DeepSeek 的 Key——Key 由每个用户在「我的 → 识别服务」里自己填，只存在浏览器 `localStorage`，不会上传到 Supabase。

> 注：不要用 Supabase Storage 托管这个站点。Storage 的公共桶会把 `.html` 以 `text/plain` 返回（防钓鱼策略），浏览器只会显示源码；Supabase 本身也不提供静态网站托管。网页托管走 Cloudflare Pages，Supabase 只当数据库 / 登录 / 上传接口。

## 和 iOS 版的数据关系

- 网页读写：`profiles`、`intake_records`、`activity_records`、`water_records`、`body_records`、`daily_health`。
- 网页**只读** `daily_energy`（按天的手表活动能量），写入有两个来源：
  1. iOS 0.9.4+ 从 HealthKit 统计后同步上传；
  2. iPhone「快捷指令」每天调 `ingest_daily_energy` RPC（凭网页「我的 → 快捷指令上传」里显示的令牌），不登录也能写入。
- `daily_health`（按天，`day_key` 主键）：`resting_hr` 静息心率、`hr_avg / hr_min / hr_max` 全天平均/最低/最高、`sleep_minutes` 睡眠总分钟、`sleep_start / sleep_end` 入睡起床时间。由快捷指令调 `ingest_daily_health` 写入；字段传空字符串就当没这项，已存的值不会被空值覆盖。
- 快捷指令上传的体重也进 `body_records`（`source='shortcut'`）：同一天已有记录就覆盖数值，没有就新建一条（网页的体重卡、趋势、基础代谢重算直接可用）。
- 网页本身拿不到 HealthKit，这是浏览器限制；所以健康数据由 iOS / 快捷指令做桥。
- 云端 RPC（`js/views/me.js` 用到 `get_health_upload_token` / `rotate_health_upload_token`）：
  - `ingest_daily_energy(p_token, p_day, p_kcal)`：`SECURITY DEFINER`，校验令牌后 upsert `daily_energy(user_id, day_key)`；
  - `ingest_body_weight(p_token, p_weight_kg, p_measured_at)`：体重单独上传，带样本自己的测量时间；同一天（上海时区）只留一条，已有就改，其余同日重复软删；返回 `{ok, action, day, weight_kg, measured_at, deduped}`；
  - `ingest_daily_health(p_token, p_day, p_weight_kg, p_resting_hr, p_hr_avg, p_hr_min, p_hr_max, p_sleep_start, p_sleep_end, p_sleep_minutes)`：全部按文本收，空串当没传；睡眠时长不传时用起止时间算；返回 `{ok, saved:[...], ...}`，失败给 `bad_token / bad_day / bad_value / bad_time / bad_weight / bad_hr / bad_sleep / no_data`；
  - `get_health_upload_token()`：登录态读取/首次生成自己的 64 位令牌；
  - `rotate_health_upload_token()`：重新生成，旧令牌立即失效。
- SQL 全部在 `../cloud/schema.sql`（第 6~8 段）。
- 快捷指令搭建步骤见本地 `design/日食记-快捷指令上传健康数据-教程.md`。

## 目录结构

```
index.html          入口
manifest.json       PWA 清单
icons/              图标（svg + 180 png）
css/style.css       设计 token（与 iOS DS 对齐）+ 全部样式，支持浅色/深色
js/
  config.js         Supabase / DeepSeek / 版本号
  util.js           日期、dayKey 切分点、格式化
  supabase.js       session、自动刷新、REST 封装（含 callRpc）
  store.js          全局 store、日聚合（摄入/消耗/喝水/BMR/连续天数……）、读写方法
  ai.js             DeepSeek 对话/识图、提示词（与 iOS 版一致）
  ui.js             icon / toast / sheet / confirm
  bus.js            rerender 总线
  app.js            启动、主题、tab 切换
  views/            auth onboarding chat confirm water record health me shell
```

## 已知限制

- 浏览器读不到 HealthKit；手表活动能量、心率、睡眠、快捷指令体重都要靠 iOS 同步或快捷指令上传（心率和睡眠需要 Apple Watch）。
- 语音输入依赖 Web Speech API：Chrome / Edge / Safari 支持程度不一，不支持时会提示并留在键盘输入。
- 清空云端（我的 → 清空云端全部记录）会同时清掉 iOS 端同步前的数据，下一步同步后 iOS 端也会变空。
