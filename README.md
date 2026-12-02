# 智能客服（ai-support-kb）

一个 **AI 智能客服 + 知识库 RAG** 全栈项目：React 前端负责界面与文档解析，NestJS 后端负责认证、知识库存储检索与会话落库、大模型流式问答，数据存 PostgreSQL。

## 1. 技术栈与目录结构

| 层次 | 技术 |
| --- | --- |
| 前端 | React 18 + Vite 5 + TypeScript |
| 后端 | NestJS 10 + Prisma 5 |
| 数据库 | PostgreSQL（远程虚拟机 `192.168.100.101:5432`，库名 `ai_support_kb`） |
| 认证 | JWT（邮箱密码注册登录）+ 验证码（开发模式） |

```text
ai-support-kb/                 ← 项目根目录（VSCode 打开的目录）
├── src/                       # 前端源码：页面组件、HTTP 封装、文件解析
│   ├── components/            # 登录页 / 问答页 / 知识库页
│   └── lib/                   # http（网络）、api（接口）、kb（上传）、llm（问答）、provider（模型配置）
├── server/                    # 后端源码
│   ├── prisma/schema.prisma   # 数据库表模型
│   ├── src/                   # Controller / Service / DTO
│   ├── dist/                  # 后端编译产物（npm run build 生成）
│   └── uploads/               # 用户上传文件，按 userId 分目录
├── .env                       # 前端配置：VITE_API_BASE
├── package.json               # 前端依赖与脚本
├── vite.config.ts             # 前端配置，默认端口 5188
└── README.md                  # 本文档
```

### 职责划分（避免重复实现）

| 能力 | 由谁负责 |
| --- | --- |
| 系统提示词 | 后端（`server/src/chat/chat.controller.ts`），前端不再拼装 |
| 知识库检索与上下文注入 | 后端（`server/src/kb/kb.service.ts`），前端不再重复请求 `/kb/search` |
| 会话与消息落库 | 后端，前端只渲染界面；一次提问只产生一个会话、一对消息 |
| 文档文本解析 | 前端解析 PDF / DOCX，连同原文件一起提交；后端负责切块入库 |

## 2. 环境要求

- **Node.js 20+**与 npm
- 可访问的 PostgreSQL 数据库
- 推荐 VSCode；前端装 ESLint / Prettier 插件即可，后端建议装 Prisma 插件

## 3. 首次启动（只做一次）

在 VSCode 里打开项目根目录 `ai-support-kb`，打开集成终端（`Ctrl + \``）。

```bash
# ① 安装前端依赖（在项目根目录执行）
npm install

# ② 安装后端依赖
cd server
npm install

# ③ 准备后端配置
# CMD:      copy .env.example .env
# PowerShell: Copy-Item .env.example .env
# 然后按需编辑 server/.env（数据库地址、JWT 密钥等）

# ④ 生成 Prisma Client（移动项目目录后也必须重新执行）
npm run prisma:generate

# ⑤ 仅在数据库表结构有变更时执行（会同步表结构，谨慎用于已有数据）
# npm run prisma:push

# ⑥ 回到项目根目录
cd ..
```

## 4. 日常启动（每次开发）

需要 **两个终端同时运行**，先在终端 A 启动后端，再在终端 B 启动前端。

**终端 A —— 后端（运行在 3001）**

```bash
cd server
npm run dev      # nest start --watch：改代码自动重编译并重启
```

> 不想用 watch 模式时：`npm run build` 后再 `npm run start`。

**终端 B —— 前端（运行在 5188）**

```bash
# 保持在项目根目录 ai-support-kb/
npm run dev
```

看到 `Local: http://127.0.0.1:5188/` 后，浏览器打开：

- 前端页面：<http://127.0.0.1:5188/>
- 后端 API：<http://127.0.0.1:3001/api>

停止服务：在对应终端按 `Ctrl + C`。

## 5. 配置说明

### 前端 `.env`

```env
VITE_API_BASE=http://127.0.0.1:3001/api
```

### 后端 `server/.env`

| 变量 | 用途 |
| --- | --- |
| `DATABASE_URL` | PostgreSQL 连接串，当前库名 `ai_support_kb` |
| `JWT_SECRET` | 登录令牌签名密钥；生产环境至少 16 位，否则启动即报错 |
| `PORT` | 后端端口，默认 3001 |
| `HOST` | 监听地址，默认 `127.0.0.1`（仅本机）；局域网访问改为 `0.0.0.0` |
| `NODE_ENV` | `production` 时关闭验证码明文回传并强制校验 `JWT_SECRET` |
| `CORS_ORIGIN` | 逗号分隔的跨域白名单；留空时默认放行本机任意端口 |
| `UPLOAD_DIR` | 上传文件目录，默认 `./uploads`（相对后端目录） |
| `DEV_OTP` | `true` 时验证码不发邮件/短信，直接回显在页面上 |
| `SMTP_*` | 接真实邮件发送时填写 |
| `WECHAT_*` / `WORKBUDDY_*` | 扫码 / OAuth 登录凭证，当前为预留接口 |
| `BUILTIN_LLM_*` | 内置大模型地址、密钥、模型名 |
| `HTTPS_PROXY` | 需要代理才能访问模型服务时填写；Node 内置 fetch 默认不读代理变量，后端已显式支持 |

**验证码**：开发模式（`DEV_OTP=true`）下后端不真的发邮件或短信，验证码会打印在后端日志并回传给前端，页面会自动填入并用橙色提示块显示。接好 SMTP 或短信服务后把 `DEV_OTP` 设为 `false`。验证码在数据库里只存 SHA-256 摘要；同一接收方 1 分钟内最多请求 5 次。

**大模型**：可在 `server/.env` 配内置模型，也可以在页面「模型设置」里填任意 OpenAI 兼容的第三方 API。

> **注意**：`server/.env` 由后端启动时显式加载（`server/src/env.ts`）。修改后需重启后端进程才会生效。
>
> **填地址的要点**：API 地址通常以 `/v1` 结尾，例如 `https://api.deepseek.com/v1`；后端会自动补全 `/chat/completions`。**密钥与地址必须属于同一家服务商** —— 用 A 家的密钥配 B 家的地址，最典型的表现是连接超时或 401，而不是明确的鉴权错误。
>
> 配好后在「模型设置」里点 **测试连接**，会立即校验地址可达性、密钥有效性和模型是否存在，并给出具体结论，不用再发一条消息去猜哪里配错了。

## 6. 修改端口

**后端**：改 `server/.env` 的 `PORT` 即可。

**前端**：改 `vite.config.ts` 第 4 行的默认值，或启动时加 `--port 6000`：

```bash
npm run dev -- --port 6000
```

跨域不用再手工改后端白名单 —— 后端默认放行 `127.0.0.1` / `localhost` 的任意端口；需要放行其他域名时在 `server/.env` 里设置 `CORS_ORIGIN`。

> 前端启用了 `strictPort`：端口被占用时会直接报错退出，而不是悄悄换一个端口导致浏览器还在访问旧地址。

## 7. 文档上传

支持 PDF、DOCX、TXT、MD、CSV，单个文件 ≤ 10 MB。

PDF 与 DOCX 由**浏览器内**解析成文本后，连同原文件一起提交给后端入库（后端不解析 PDF）。因此首次上传 PDF 时会有一段解析等待。

## 8. 常见问题

| 现象 | 处理 |
| --- | --- |
| 页面能打开，但接口报 CORS 错误 | 检查 `server/.env` 的 `CORS_ORIGIN`；本机端口默认已放行 |
| 提示 `Port 5188 is already in use` | 前端开启了 `strictPort`，先停掉占用进程：`Get-NetTCPConnection -LocalPort 5188 -State Listen` 找到 PID 后 `Stop-Process -Id <PID> -Force` |
| Prisma 报找不到 schema 或生成目录 | 在 `server/` 下执行 `npm run prisma:generate` |
| 后端改了代码没生效 | `npm run dev` 是 watch 模式会自动重编译；用 `build` + `start` 时需先重新编译 |
| 数据库连不上 | 检查 `server/.env` 的 `DATABASE_URL`，确认虚拟机 `192.168.100.101` 可访问、PostgreSQL 已启动，且库 `ai_support_kb` 已存在（建库：`CREATE DATABASE ai_support_kb;` 后执行 `npx prisma db push`） |
| 上传中文文件名后显示乱码 | 已修复（multer 按 latin1 解析 multipart 文件名，后端会还原为 UTF-8）；若仍是乱码，说明后端未重新编译 |

> 当前是本地开发版本，后端与数据库均未发布到线上；之前发布的链接属于早期云服务版。
