<h1 align="center">vite-plugin-web-tracing</h1>

<p align="center">
为 <a href="https://github.com/M-cheng-web/web-tracing">web-tracing</a> 产出上报字段配置的 Vite 插件。
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/vite-plugin-web-tracing">
    <img src="https://img.shields.io/npm/v/vite-plugin-web-tracing?color=orange&label=" alt="版本" />
  </a>
  <a href="./LICENSE">
    <img src="https://img.shields.io/npm/l/vite-plugin-web-tracing" alt="许可证" />
  </a>
</p>

**中文** | [English](./README.md)

## 这个插件做什么

打包时在 `dist` 目录产出一份 `web-tracing.json`，里面包含两部分：

1. **构建信息**：应用名、应用编码、版本、环境、构建时间、Git 分支 / commit / 提交人 / 工作区是否脏，以及可直接塞进 SDK `ext` 的字段。
2. **上报字段字典**：严格对齐 `@web-tracing/core` 2.1.x 的 `baseInfo` 与 `eventInfo`（按事件类型分组），供平台侧建表、对照和排查使用。

插件不注入 SDK、不改业务代码，只产出配置文件；SDK 的初始化仍由业务自己调用。

```json
// dist/web-tracing.json（节选）
{
  "appName": "gov-hall-web",
  "appCode": "gov-hall-web",
  "appVersion": "1.4.2",
  "sdkVersion": "2.1.2",
  "env": "production",
  "buildTime": "2026-12-16 10:20:30",
  "buildTimestamp": 1765851630000,
  "git": {
    "branch": "main",
    "hash": "3e85fdd2e0aeac7685e3d20da16ff979440cbcb8",
    "shortHash": "3e85fdd",
    "commitUser": "xkloveme (xkloveme@gmail.com)",
    "commitMessage": "feat: 新增上报字段",
    "commitTime": "2026-12-16T09:00:00+08:00",
    "dirty": false
  },
  "ext": {
    "env": "production",
    "appVersion": "1.4.2",
    "release": "gov-hall-web@1.4.2",
    "buildId": "3e85fdd-1765851630000",
    "buildTime": "2026-12-16 10:20:30",
    "gitBranch": "main",
    "gitHash": "3e85fdd",
    "gitCommitUser": "xkloveme (xkloveme@gmail.com)"
  },
  "fields": {
    "eventTypes": [{ "value": "pv", "desc": "路由跳转" }],
    "eventIds": [{ "value": "page", "desc": "首屏性能事件" }],
    "baseInfo": [{ "name": "appName", "type": "string", "desc": "应用名称" }],
    "common": [{ "name": "eventType", "type": "string", "desc": "事件类型，取值见 eventTypes" }],
    "eventInfo": {
      "pv": [{ "name": "action", "type": "string", "desc": "页面加载来源：navigate / reload / back_forward / reserved" }]
    }
  }
}
```

## 安装

```bash
npm i vite-plugin-web-tracing -D
# 或 pnpm add vite-plugin-web-tracing -D
```

接入 `vite.config.ts`：

```ts
import { defineConfig } from 'vite'
import webTracingPlugin from 'vite-plugin-web-tracing'

export default defineConfig({
  plugins: [
    webTracingPlugin({
      appCode: 'gov-hall-web',
    }),
  ],
})
```

## 运行时接入 SDK

配置文件只在 `build` 时产出，业务侧按需读取后传给 `init`：

```ts
import { init } from '@web-tracing/core'

const config = await fetch('/web-tracing.json').then(res => res.json())

init({
  dsn: 'https://your-collector.example.com/collect',
  appName: config.appName,
  appCode: config.appCode,
  appVersion: config.appVersion,
  ext: config.ext,
})
```

::: tip
`@web-tracing/core` 的 `baseInfo` 里并没有 `appVersion`（只有 `appName` / `appCode`），版本号不会随事件上报。插件把 `appVersion`、`release`、`buildId`、`gitHash` 等写进 `ext`，由 SDK 原样放进 `baseInfo.ext` 上报，这样每条事件都能关联到具体构建。
:::

## 配置项

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `packageJsonPath` | `string` | `<root>/package.json` | 读取 `name` / `version` / 依赖声明的路径 |
| `fileName` | `string` | `web-tracing.json` | 产物文件名，可带目录如 `tracing/fields.json` |
| `appName` | `string` | `package.json` 的 `name` | 应用名称 |
| `appCode` | `string` | `package.json` 的 `name` | 应用编码 |
| `appVersion` | `string` | `package.json` 的 `version` | 应用版本 |
| `env` | `string` | Vite 的 `mode` | 环境标识，如 `production` / `staging` |
| `sdkVersion` | `string` | 自动探测 | 读 `node_modules/@web-tracing/core` 的版本，找不到再取依赖声明 |
| `ext` | `object` | `{}` | 追加到 `ext`，同名时覆盖内置字段 |
| `git` | `boolean` | `true` | `false` 时完全跳过 Git 命令 |
| `commitMessageCount` | `number` | `1` | 采集最近几笔 commit 标题 |
| `withFields` | `boolean` | `true` | `false` 时不输出 `fields` 字段字典 |

## 上报字段口径

字段全部来自 `@web-tracing/core` 2.1.x 源码与官方文档：

- `baseInfo`（19 个字段，每批上报都带）：`clientWidth` / `clientHeight` / `colorDepth` / `pixelDepth` / `deviceId` / `screenWidth` / `screenHeight` / `vendor` / `platform` / `userUuid` / `sdkUserUuid` / `ext` / `appName` / `appCode` / `pageId` / `sessionId` / `sdkVersion` / `ip` / `sendTime`。
- `common`（所有事件都带）：`eventType` / `eventId` / `triggerPageUrl` / `triggerTime` / `sendTime`。
- `eventInfo` 按事件分组：`pv`、`pv-duration`、`click`、`error`、`http`、`performance-page`、`performance-resource`、`intersection`、`dwell`、`custom`。

几个容易踩的点：

- 接口请求成功时 `eventType=performance`、失败时 `eventType=error`，两者的 `eventId` 都是 `server`，字段统一放在 `http` 分组。
- `pv-duration` 是上一个页面的停留事件，额外带 `durationTime`。
- 批量错误（`scopeError: true`）会多出 `batchError` / `batchErrorLength` / `batchErrorLastHappenTime`。
- 资源加载失败会同时产生 `performance`（资源本身）和 `error`（报错）两条事件。

## 无 Git 环境

未安装 Git、目录不是仓库或没有 commit 时，插件不会中断构建：`git` 下的字段全部为 `unknown`，只打印一次警告。CI 镜像里可以显式关闭：

```ts
webTracingPlugin({ git: false })
```

## License

[MIT](./LICENSE) License © 2024 [xkloveme](https://github.com/xkloveme)
