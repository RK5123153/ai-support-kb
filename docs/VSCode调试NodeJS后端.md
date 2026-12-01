# 在 VSCode 中调试 Node.js 后端

> 适用于使用 VSCode 开发 Node.js 服务端的场景，对 Express、Koa、NestJS 等框架同样适用。

## 1. 为什么需要 launch.json？

VSCode 的调试能力由扩展通过 **Debug Adapter Protocol（DAP）** 提供。扩展知道如何调试某种语言，但不知道你的程序具体怎么启动，因此需要一份配置告诉它：

- 用哪个调试器（`type`），比如 `node`；
- 是**启动**一个新进程还是**附加**到已有进程（`request`）；
- 入口文件在哪（`program`）、工作目录在哪（`cwd`）；
- 环境变量从哪来（`envFile`）；
- 启动前要不要先编译（`preLaunchTask`）；
- TypeScript 的源码映射怎么用（`sourceMaps` / `outFiles`）。

这份配置就是 `.vscode/launch.json`。配置一次，之后按 F5 就会按你的设定启动进程并挂上调试器。

## 2. 环境准备

1. **Node.js 20+**，命令行验证：
   ```bash
   node -v
   npm -v
   ```
2. **VSCode 内置 JavaScript Debugger**：Node.js 调试开箱即用，一般不需要额外装扩展。
3. **安装项目依赖**：
   ```bash
   npm install
   ```
4. **TypeScript 项目开启源码映射**，否则断点只能打在编译后的 `.js` 上：
   ```json
   // tsconfig.json
   {
     "compilerOptions": {
       "module": "commonjs",
       "rootDir": "src",
       "outDir": "dist",
       "sourceMap": true
     }
   }
   ```

下面用一个经典的 Express + TypeScript 小项目作为示例，结构是：

```text
my-node-api/
├── src/
│   └── index.ts          # 入口：创建 Express 应用并提供 GET /hello
├── package.json          # build / start 脚本
├── tsconfig.json
├── .env                  # PORT=3000
└── .vscode/
```

`package.json` 中的脚本：

```json
{
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "start": "node dist/index.js"
  }
}
```

`src/index.ts` 中提供一个最简单的路由，方便后面触发断点：

```ts
import express from 'express'

const app = express()

app.get('/hello', (_req, res) => {
  res.json({ message: 'hello' })   // 在这里打断点
})

const port = Number(process.env.PORT) || 3000
app.listen(port, () => console.log(`Server running on ${port}`))
```

## 3. 两种调试模式

| 模式 | `request` | 谁启动进程 | 典型场景 |
| --- | --- | --- | --- |
| Launch | `launch` | VSCode 启动 | 本地开发，最常见 |
| Attach | `attach` | 你/脚本/Docker 启动 | 进程已在跑、容器内、远程机器 |

## 4. launch.json 示例

针对上面的示例项目，`.vscode/launch.json` 可以这样写：

```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "type": "node",
      "request": "launch",
      "name": "调试 Node 服务",
      "program": "${workspaceFolder}/dist/index.js",
      "cwd": "${workspaceFolder}",
      "envFile": "${workspaceFolder}/.env",
      "console": "integratedTerminal",
      "sourceMaps": true,
      "outFiles": ["${workspaceFolder}/dist/**/*.js"],
      "preLaunchTask": "build",
      "skipFiles": ["<node_internals>/**"]
    }
  ]
}
```

字段含义：

| 字段 | 作用 |
| --- | --- |
| `type` | 调试器类型，`node` 指 Node.js |
| `request` | `launch` 表示由 VSCode 启动进程 |
| `name` | 在调试面板里显示的名字 |
| `program` | 入口文件，TypeScript 项目通常是编译后的 `dist/index.js` |
| `cwd` | 进程工作目录，影响相对路径的解析 |
| `envFile` | 从文件加载环境变量 |
| `console` | `integratedTerminal` 表示日志输出到 VSCode 终端 |
| `sourceMaps` | 让断点能打在 `.ts` 源码上 |
| `outFiles` | 告诉调试器编译产物在哪，用于反查源码 |
| `preLaunchTask` | 启动前先执行的任务，名字要与 tasks.json 里的 `label` 一致 |
| `skipFiles` | 跳过 Node 内部代码，避免单步跳进底层 |

配套的 `.vscode/tasks.json`：

```json
{
  "version": "2.0.0",
  "tasks": [
    {
      "label": "build",
      "type": "npm",
      "script": "build",
      "group": "build",
      "problemMatcher": ["$tsc"]
    }
  ]
}
```

## 5. 实操步骤

1. 确认 `PORT` 对应的端口（示例为 3000）没有被其它进程占用。
2. 打开 `src/index.ts`，在 `app.get('/hello', ...)` 的回调里打断点，行号左侧出现红点。
3. 按 `Ctrl + Shift + D` 打开「运行和调试」面板，选择 **调试 Node 服务**。
4. 按 `F5`。VSCode 会先执行 `build` 任务，再启动服务；终端出现 `Server running on 3000` 即成功。
5. 浏览器访问 `http://localhost:3000/hello`，或用命令触发：
   ```bash
   curl http://localhost:3000/hello
   ```
6. 命中断点后，在左侧查看「变量」「调用堆栈」「监视」，在底部「调试控制台」输入表达式求值。

> 断点打在 `src/*.ts` 源码上，不要打在 `dist/*.js` 编译产物上。

## 6. Attach 模式（进程已启动时）

如果你想先手动启动服务，再把调试器挂上去，可以这样运行：

```bash
npm run build
node --inspect=9229 dist/index.js
# 想启动就暂停等待调试器：
# node --inspect-brk=9229 dist/index.js
```

在 `.vscode/launch.json` 中增加一条配置：

```json
{
  "type": "node",
  "request": "attach",
  "name": "附加到 Node 进程",
  "port": 9229,
  "restart": true,
  "sourceMaps": true,
  "outFiles": ["${workspaceFolder}/dist/**/*.js"]
}
```

在调试面板选它并按 F5，即可连上已经运行的进程。

## 7. 常用快捷键

| 快捷键 | 作用 |
| --- | --- |
| `F5` | 启动调试 / 继续到下一个断点 |
| `F9` | 在当前行切换断点 |
| `F10` | 单步跳过（不进入函数） |
| `F11` | 单步进入（进入函数） |
| `Shift + F11` | 跳出当前函数 |
| `Ctrl + Shift + D` | 打开调试面板 |
| `Ctrl + Shift + Y` | 打开调试控制台 |

## 8. 常见问题

| 现象 | 原因与处理 |
| --- | --- |
| `EADDRINUSE: port 3000` | 端口已被占用，先停掉占用进程再 F5 |
| 断点是灰色“未绑定” | 没有先编译出 `dist`，或 `program` 路径不对；检查 `preLaunchTask` 是否成功 |
| 断点进不到 `.ts` | `sourceMap` 没开，或断点打在 `dist` 编译产物上 |
| 环境变量读不到 | 检查 `envFile` 路径，确认 `.env` 文件存在 |
| 改了代码没生效 | `preLaunchTask` 会重新 build；若用 attach 模式需手动重新编译并重启 |
| `preLaunchTask` 失败 | 在终端先手动执行一次 `npm run build` 看报错 |
