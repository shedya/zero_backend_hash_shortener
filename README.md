# Nuxt 5 + Nuxt UI 纯静态算法短链（Workers Static Assets 零额度版）

基于 **Nuxt 5 (`^5.0.0-alpha.0`)** + **Nuxt UI (`@nuxt/ui` v4)** 构建的 100% 纯前端无损算法短链项目，专为 **Cloudflare Workers Static Assets** 静态托管与泛解析路由（`*.yourdomain.com/*`）设计。

## 核心特性

- **0 额度消耗**：静态构建输出至 `.output/public`，`wrangler.jsonc` 仅启用 `assets` 而不挂载任何 Worker 入口脚本，请求在 Cloudflare 计费规则下完全免费且不限次数（不占用每日 100,000 次 Worker 执行额度）。
- **已规避 Nuxt 静态部署坑（Issue #34186）**：`nuxt.config.ts` 已设置 `nitro.cloudflare.deployConfig = false`，防止 CI 构建自动生成指向 `index.mjs` 的配置报错。
- **JS 自动识别当前域名 + 子域名前缀拼接**：自动通过 `window.location` 读取当前部署域名，输入前缀 `s` 即自动拼接为 `https://s.yourdomain.com/#...`（留空则直接使用当前域名）。
- **高密度符号无损缩短 + 可选 AES-256-GCM 本地密码锁**：内置协议头剥离、Radix-95 高熵位压缩与浏览器原生 `deflate-raw` 自动择优，210+ 位含密码链接可压至约 90 个符号，`#` 后内容永不发送至服务端。

## 本地开发与静态构建

```bash
# 1. 安装依赖（项目自带 .npmrc 已处理 Nuxt 5 alpha peer 依赖兼容）
pnpm install
# 或 npm install

# 2. 启动本地开发
pnpm dev

# 3. 纯静态构建（产物位于 .output/public）
pnpm generate
```

## 部署到 Cloudflare Workers Static Assets（支持泛解析 + 0 额度）

### 方式一：本地命令行一键部署
```bash
pnpm deploy
```

### 方式二：Cloudflare Git 自动构建部署
在 Cloudflare Dashboard 进入 **Workers & Pages → Create → Workers → Connect to Git**：
- **Build command**：`pnpm run generate`（或 `npm run build`，`package.json` 已将 `build` 指向 `nuxt generate`）
- **Deploy command**：`npx wrangler deploy --config wrangler.jsonc`

### 配置泛解析域名（`*.yourdomain.com`）
1. 在 Cloudflare **DNS** 中添加泛解析记录：名称填 `*`，类型 `AAAA`，内容填 `100::`，开启小黄云代理（Proxied）。
2. 进入该 Worker 的 **Settings → Domains & Routes → Add → Route**（注意选 **Route** 而非 Custom Domain）。
3. Route 填入 `*.yourdomain.com/*`（若根域名也一起使用可再加一条 `yourdomain.com/*` 或直接填 `*yourdomain.com/*`）。
