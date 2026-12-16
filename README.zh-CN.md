<h1 align="center">vite-plugin-web-tracing</h1>

<p align="center">
一个给前端项目接入监控的 Vite 插件：填上平台生成的 <code>appId</code> 和上报地址 <code>dsn</code>，页面、路由、接口、错误就自动上报，同时提供钩子、本地化、批量合并、抽样与过滤，让你精确控制每一条数据的产生与发送。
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

## 它解决什么问题

业务项目接监控，最怕两件事：一是在每个页面里散落一堆 `init` 与埋点代码，二是上报量失控把带宽和配额吃光。

这个插件把第一件事收进构建配置——`appId` + `dsn` 两行就够；把第二件事收进一套 API——本地化、批量合并、抽样、过滤、钩子，都由业务按需开关。

- **零依赖**：SDK 从零实现，不依赖 `@web-tracing/core`，不会和业务已有依赖打架
- **自动注入**：开发环境走虚拟模块，构建时内联进产物，业务代码零改动
- **带宽可控**：默认 5 条一批、5 秒一次；需要更省可以开本地化、抽样、批量错误合并
- **数据可干预**：三个钩子覆盖“入队前 / 发送前 / 发送后”，可丢、可改、可加密、可转投

## 安装

```bash
pnpm add -D vite-plugin-web-tracing
```

## 快速开始

```ts
// vite.config.ts
import { defineConfig } from 'vite'
import webTracingPlugin from 'vite-plugin-web-tracing'

export default defineConfig({
  plugins: [
    webTracingPlugin({
      appId: 'pg-demo-0001', // 平台生成
      dsn: 'https://your-domain.com/api/track/web', // 平台提供，也可自建
    }),
  ],
})
```

就这样，不需要在 `main.ts` 里写任何代码：

- 页面加载与路由切换（`history.pushState` / `replaceState` / `popstate` / `hashchange`）自动上报 `pv`
- 首屏指标、静态资源加载耗时自动上报 `performance`
- `fetch` / `XMLHttpRequest` 的成功与失败自动上报
- 代码异常、Promise 异常、`console.error`、资源加载失败自动上报

`appName` / `appVersion` 默认读 `package.json`，Git 分支、commit、构建时间会自动合并进 `baseInfo.ext`，出问题时能直接定位到是哪个版本、哪次提交。

## 采集了什么

| eventType | eventId | 说明 |
| --- | --- | --- |
| `pv` | 页面 ID | 进入页面、路由切换，带 referer、title、action |
| `pv-duration` | 页面 ID | 离开页面的停留时长 |
| `performance` | `page` | 首屏：fmp、tti、ready、loadon、dns、tcp、ttfb、trans、dom、res 等 |
| `performance` | `resource` | 静态资源：`img` / `script` / `link` / `css` / `audio` / `video` |
| `performance` | `server` | 接口成功请求：耗时、请求参数 |
| `error` | `code` | 代码异常：message、stack、行列号 |
| `error` | `reject` | 未处理的 Promise |
| `error` | `console.error` | console.error 内容 |
| `error` | 资源标签名 | 资源加载失败 |
| `error` | `server` | 接口失败：状态码、请求地址、错误信息 |
| `click` | `data-warden-event-id` | 带埋点标记的点击（需开 `click`） |
| `custom` | `custom` | 业务手动上报 |
| `intersection` | 自定义 | 元素曝光 |

上报体长这样：

```json
{
  "baseInfo": {
    "appName": "监控插件演示",
    "appCode": "pg-demo-0001",
    "appVersion": "1.2.3",
    "deviceId": "t_xxx",
    "sessionId": "s_xxx",
    "pageId": "xxx",
    "userUuid": "",
    "ext": { "env": "production", "buildId": "3e85fdd-1797387236813", "gitHash": "3e85fdd" },
    "sendTime": 1797387236985
  },
  "eventInfo": [
    { "eventType": "error", "eventId": "server", "requestUrl": "/api/boom", "responseStatus": 404, "errMessage": "HTTP 404" }
  ]
}
```

## 配置项

| 选项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `appId` | `string` | 必填 | 平台生成的 appid，上报为 `baseInfo.appCode` |
| `dsn` | `string` | 必填 | 上报地址；不填只警告不报错 |
| `appName` | `string` | `package.json.name` | 应用名 |
| `appVersion` | `string` | `package.json.version` | 应用版本 |
| `debug` | `boolean` | `false` | 控制台打印 SDK 动作 |
| `pv` | `boolean \| object` | `true` | 路由采集，可细分 `{ core }` |
| `performance` | `boolean \| object` | `true` | 性能采集，可细分 `{ core, firstResource, server, maxResource }`，`maxResource` 默认 100（0 不限） |
| `error` | `boolean \| object` | `true` | 异常采集，可细分 `{ core, server }` |
| `click` | `boolean` | `false` | 点击采集，只采带 `data-warden-*` 的元素 |
| `ext` | `object` | `{}` | 附加到 `baseInfo.ext` 的业务字段 |
| `tracesSampleRate` | `number` | `1` | 抽样率 0–1，自动上报事件按概率丢弃 |
| `cacheMaxLength` | `number` | `5` | 一批最多几条事件 |
| `cacheWaitingTime` | `number` | `5000` | 攒批最长等待（毫秒） |
| `maxQueueLength` | `number` | `200` | 上报失败时队列上限 |
| `checkRecoverInterval` | `number` | `1` | 上报失败后探测恢复的间隔（分钟），`-1` 关闭 |
| `ignoreErrors` | `(string \| RegExp)[]` | `[]` | 错误信息命中即丢弃 |
| `ignoreRequest` | `(string \| RegExp)[]` | `[]` | 请求地址命中即不采集（上报接口本身始终跳过） |
| `scopeError` | `boolean` | `true` | 重复错误合并为一条，防无限报错刷爆 |
| `localization` | `boolean` | `false` | 本地化：不自动发送，改为存本地等业务手动发 |
| `timeout` | `number` | `5000` | 单次上报超时（毫秒） |
| `inject` | `boolean` | `true` | 插件专属：是否自动注入 SDK |
| `buildInfo` | `boolean` | `true` | 插件专属：是否把构建信息写进 `ext` |
| `git` | `boolean` | `true` | 插件专属：是否探测 Git 信息 |
| `packageJsonPath` | `string` | Vite root 下 | 插件专属：指定 package.json |

## 客户端 API

从虚拟模块导入，和注入的 SDK 是同一个实例：

```ts
import {
  addIgnoreError,
  addIgnoreRequest,
  afterSendData,
  beforePushEventList,
  beforeSendData,
  flush,
  getLocalCount,
  intersectionObserver,
  sendLocal,
  setLocalization,
  setSampling,
  setUserUuid,
  traceCustomEvent,
  traceError,
  tracePageView,
} from 'virtual:web-tracing'
```

### 钩子：精确把握数据

```ts
// 1. 入队前：可丢弃、可改写、可补字段
beforePushEventList((events) => {
  return events
    .filter(e => !e.requestUrl?.includes('/debug'))
    .map(e => ({ ...e, release: 'v1.2.3' }))
})

// 2. 发送前：可加密、可脱敏、可整体改报文
beforeSendData((payload) => {
  payload.baseInfo.userUuid = mask(payload.baseInfo.userUuid)
  return payload
})

// 3. 发送后：拿发送结果做补偿或统计
afterSendData(({ success, sendType, params }) => {
  if (!success)
    console.warn('上报失败', sendType, params)
})
```

任意钩子返回 `false` 即中止本次流程。

### 手动埋点

```ts
traceCustomEvent({ action: 'export-pdf', pageSize: 30 })
traceError({ errMessage: '导出失败', orderId: 'A1001' })
tracePageView({ title: '订单详情' })
setUserUuid('user-9')
```

### 本地化：省带宽

打开本地化后 SDK 不再自动发请求，事件只进 localStorage，什么时候发、发多少由业务决定：

```ts
setLocalization(true) // 也可以直接在插件配置里 localization: true

// 用户点“反馈”、或某条关键链路结束时再集中发送
sendLocal(20)

getLocalCount() // 还有多少条没发
```

本地缓存超过上限时会回调，业务可决定是否强制发送：

```ts
setLocalizationOverFlow((payload) => {
  navigator.sendBeacon('/api/track/web', JSON.stringify(payload))
})
```

### 批量错误：省带宽

开箱即用。`scopeError` 打开时，2 秒窗口内同一条错误（同 `eventId` + 同 `errMessage`）累计到 5 条就合并成一条：

```json
{
  "eventType": "error",
  "eventId": "console.error",
  "errMessage": "重复的错误",
  "batchError": true,
  "batchErrorLength": 30,
  "batchErrorLastHappenTime": 1797387456090
}
```

无限循环报错只会产生极少几条数据，不会把带宽打满。需要逐条看时把 `scopeError` 关掉即可。

### 抽样：省带宽

```ts
setSampling(0.1) // 只发 10%
```

自动上报的事件按概率丢弃，手动 `flush()` 的强制发送不受影响。

### 过滤：只留想要的

```ts
webTracingPlugin({
  appId,
  dsn,
  ignoreErrors: ['ResizeObserver loop', /Script error/],
  ignoreRequest: ['/health', /\/mock\//],
})
```

运行期也可以追加：

```ts
addIgnoreError(/chrome-extension/)
addIgnoreRequest('/api/polling')
```

## 点击埋点

开启 `click` 后，只采集带 `data-warden-*` 标记的元素，普通点击不会产生噪音：

```html
<button
  data-warden-title="立即购买"
  data-warden-event-id="buy"
  data-warden-price="99"
>
  立即购买
</button>
```

上报 `title`、`eventId`、`elementPath`、坐标，其余 `data-warden-*` 会收进 `params`。

## 曝光采集

```ts
import { intersectionObserver, intersectionUnobserve } from 'virtual:web-tracing'

intersectionObserver({
  targets: [
    document.querySelector('.banner')!
  ],
  threshold: 0.5
})
```

## 上报通道

按 `navigator.sendBeacon` → `fetch(keepalive)` → `XMLHttpRequest` 依次降级，全部使用 `text/plain` 提交 JSON body，跨域时不会触发预检。

服务端只需要：接受 `POST`，把 body 当 JSON 解析，返回 2xx。若跨域，记得返回 `Access-Control-Allow-Origin`。

## 工作原理

- `configResolved` 阶段读取 `package.json` 与 Git 信息
- `virtual:web-tracing` 虚拟模块把配置序列化成运行时代码（支持 `RegExp`，函数会被明确拒绝）
- 开发环境注入 `<script type="module" src="/@id/__x00__virtual:web-tracing">`
- 构建环境注入内联 `import "virtual:web-tracing"`，由打包器统一处理，不额外发请求

业务代码想用客户端 API 时，导入同一个虚拟模块即可，拿到的是同一个 SDK 实例。

## 本地开发

```bash
pnpm install
pnpm dev        # 起 playground，页面里有各类事件的触发按钮
pnpm test       # 单测
pnpm build      # 产出 dist/index.* 与 dist/client.*
```

playground 默认把数据发到演示域名，想本地看数据可以：

```bash
DEMO_DSN=http://localhost:5301/collect pnpm dev
```

## License

MIT
