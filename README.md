<h1 align="center">vite-plugin-web-tracing</h1>

<p align="center">
A Vite plugin that generates the report field config for <a href="https://github.com/M-cheng-web/web-tracing">web-tracing</a>.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/vite-plugin-web-tracing">
    <img src="https://img.shields.io/npm/v/vite-plugin-web-tracing?color=orange&label=" alt="version" />
  </a>
  <a href="./LICENSE">
    <img src="https://img.shields.io/npm/l/vite-plugin-web-tracing" alt="license" />
  </a>
</p>

[中文](./README.zh-CN.md) | **English**

## What it does

On build it emits `web-tracing.json` into `dist`, with two parts:

1. **Build metadata** — app name, app code, version, env, build time, git branch / commit / author / dirty flag, plus an `ext` object ready to hand to the SDK.
2. **Report field dictionary** — mirrors `baseInfo` and `eventInfo` of `@web-tracing/core` 2.1.x, grouped by event type, so the platform side can align tables and debug.

The plugin does not inject the SDK and does not touch your code: it only produces the config file, and the app still calls `init` itself.

```json
// dist/web-tracing.json (excerpt)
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
    "commitMessage": "feat: add report fields",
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
    "gitHash": "3e85fdd"
  },
  "fields": {
    "eventTypes": [{ "value": "pv", "desc": "route change" }],
    "eventIds": [{ "value": "page", "desc": "first screen performance" }],
    "baseInfo": [{ "name": "appName", "type": "string", "desc": "app name" }],
    "common": [{ "name": "eventType", "type": "string", "desc": "event type" }],
    "eventInfo": {
      "pv": [{ "name": "action", "type": "string", "desc": "navigate / reload / back_forward / reserved" }]
    }
  }
}
```

## Install

```bash
npm i vite-plugin-web-tracing -D
```

```ts
// vite.config.ts
import { defineConfig } from 'vite'
import webTracingPlugin from 'vite-plugin-web-tracing'

export default defineConfig({
  plugins: [
    webTracingPlugin({ appCode: 'gov-hall-web' }),
  ],
})
```

## Use the config at runtime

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

`baseInfo` of `@web-tracing/core` has no `appVersion` field, so the version is not reported by default. The plugin writes `appVersion`, `release`, `buildId`, `gitHash` and friends into `ext`, which the SDK forwards as `baseInfo.ext` — every event can then be tied to a concrete build.

## Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `packageJsonPath` | `string` | `<root>/package.json` | Source of `name` / `version` / dependency ranges |
| `fileName` | `string` | `web-tracing.json` | Output file name, may contain a directory |
| `appName` | `string` | `package.json` name | App name |
| `appCode` | `string` | `package.json` name | App code |
| `appVersion` | `string` | `package.json` version | App version |
| `env` | `string` | Vite `mode` | Environment flag, e.g. `production` |
| `sdkVersion` | `string` | auto | Detected from `node_modules/@web-tracing/core`, falls back to the dependency range |
| `ext` | `object` | `{}` | Extra `ext` fields, overrides built-in ones |
| `git` | `boolean` | `true` | `false` skips all git commands |
| `commitMessageCount` | `number` | `1` | How many recent commit subjects to collect |
| `withFields` | `boolean` | `true` | `false` omits the `fields` dictionary |

## Field coverage

- `baseInfo` (19 fields, sent with every batch): device and screen info, `deviceId`, `userUuid`, `sdkUserUuid`, `ext`, `appName`, `appCode`, `pageId`, `sessionId`, `sdkVersion`, `ip`, `sendTime`.
- `common` (on every event): `eventType`, `eventId`, `triggerPageUrl`, `triggerTime`, `sendTime`.
- `eventInfo` groups: `pv`, `pv-duration`, `click`, `error`, `http`, `performance-page`, `performance-resource`, `intersection`, `dwell`, `custom`.

Notes:

- A successful request is `eventType=performance`, a failed one is `eventType=error`; both use `eventId=server` and live in the `http` group.
- `pv-duration` carries the previous page's `durationTime`.
- Batch errors (`scopeError: true`) add `batchError`, `batchErrorLength`, `batchErrorLastHappenTime`.
- A failed resource produces both a `performance` and an `error` event.

## Without Git

If Git is missing, the folder is not a repository, or there are no commits, the build still succeeds: git fields become `unknown` and a single warning is printed. In a Git-less CI image:

```ts
webTracingPlugin({ git: false })
```

## License

[MIT](./LICENSE) License © 2024 [xkloveme](https://github.com/xkloveme)
