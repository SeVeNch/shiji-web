# 日食记 · 网页版（0.9.4-web.1）

和 iOS 版共用同一个 Supabase 账号与数据。纯静态站点：原生 ES Module、无构建步骤、无第三方依赖，放到任意静态托管就能用。

## 本地运行

```bash
cd shijiweb
python3 -m http.server 8000
# 打开 http://localhost:8000
```

用手机测的话：电脑和手机连同一个 Wi-Fi，手机访问 `http://<电脑局域网 IP>:8000`。
语音识别（`SpeechRecognition`）和剪贴板等功能要求 `localhost` 或 HTTPS。

## 上线前的一次性准备

1. **建表**：在 Supabase 项目的 SQL Editor 里执行 `../cloud/schema.sql` 第 6 段（`daily_energy` 表）。
   已有的老项目只跑这一段就够了；全新项目直接整份执行。
2. **配置**：`js/config.js` 里的 `SUPABASE_URL` / `SUPABASE_KEY` 是 publishable key，可公开，数据隔离靠 RLS；换项目时改这里。
3. 不需要配置 DeepSeek 的 Key——Key 由每个用户在「我的 → 识别服务」里自己填，只存在浏览器 `localStorage`，不会上传到 Supabase。

## 部署

整个 `shijiweb/` 目录原样上传即可（不需要打包），例如 Gitee Pages / Cloudflare Pages / Vercel / Netlify，必须走 HTTPS（PWA 安装 + 语音识别需要）。

## 和 iOS 版的数据关系

- 网页读写：`profiles`、`intake_records`、`activity_records`、`water_records`、`body_records`。
- 网页**只读** `daily_energy`（按天的手表活动能量）：由 iOS 0.9.4+ 从 HealthKit 统计后上传。iOS 还没更新到 0.9.4 时，网页只是少了「手表活动消耗」这一项，其余都能正常用。
- 网页本身拿不到 HealthKit，这是浏览器限制；所以健康数据由 iOS 端做桥。

## 目录结构

```
index.html          入口
manifest.json       PWA 清单
icons/              图标（svg + 180 png）
css/style.css       设计 token（与 iOS DS 对齐）+ 全部样式，支持浅色/深色
js/
  config.js         Supabase / DeepSeek / 版本号
  util.js           日期、dayKey 切分点、格式化
  supabase.js       session、自动刷新、REST 封装
  store.js          全局 store、日聚合（摄入/消耗/喝水/BMR/连续天数……）、读写方法
  ai.js             DeepSeek 对话/识图、提示词（与 iOS 版一致）
  ui.js             icon / toast / sheet / confirm
  bus.js            rerender 总线
  app.js            启动、主题、tab 切换
  views/            auth onboarding chat confirm water record health me shell
```

## 已知限制

- 浏览器读不到 HealthKit；手表活动能量要靠 iOS 端同步。
- 语音输入依赖 Web Speech API：Chrome / Edge / Safari 支持程度不一，不支持时会提示并留在键盘输入。
- 清空云端（我的 → 清空云端全部记录）会同时清掉 iOS 端同步前的数据，下一步同步后 iOS 端也会变空。
