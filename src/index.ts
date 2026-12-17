import type { Plugin, ResolvedConfig } from 'vite'
import type { AnyObj, InitOptions } from './sdk/types'
import { spawnSync } from 'node:child_process'
import { existsSync, promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

export interface Options extends Omit<InitOptions, 'dsn' | 'appName' | 'appVersion' | 'ext'> {
  /** 上报地址，平台提供 */
  dsn: string
  /** 应用名称，默认取 package.json 的 name */
  appName?: string
  /** 应用版本，默认取 package.json 的 version */
  appVersion?: string
  /** 自定义附加参数，会合并构建信息后写入 baseInfo.ext */
  ext?: AnyObj
  /** package.json 路径，默认 Vite root 下的 package.json */
  packageJsonPath?: string
  /** 是否自动注入 SDK，默认 true；false 时需要业务手动 initWebTracing */
  inject?: boolean
  /** 是否把构建信息写入 ext，默认 true */
  buildInfo?: boolean
  /** 关闭 Git 探测，默认 true */
  git?: boolean
}

export interface BuildInfo {
  appName: string
  appVersion: string
  env: string
  buildTime: string
  buildTimestamp: number
  git: {
    branch: string
    hash: string
    shortHash: string
    commitUser: string
    commitMessage: string
    commitTime: string
    dirty: boolean
  }
}

const VIRTUAL_ID = 'virtual:web-tracing'
const RESOLVED_ID = `\0${VIRTUAL_ID}`
const UNKNOWN = 'unknown'

/** 将配置序列化成可注入浏览器的 JS 字面量，支持 RegExp */
function toCode(value: unknown, seen = new Set<unknown>()): string {
  if (value instanceof RegExp)
    return `new RegExp(${JSON.stringify(value.source)}, ${JSON.stringify(value.flags)})`
  if (value === null)
    return 'null'
  if (value === undefined)
    return 'undefined'
  if (typeof value === 'number' || typeof value === 'boolean')
    return String(value)
  if (typeof value === 'string')
    return JSON.stringify(value)
  if (typeof value === 'function')
    throw new TypeError('[vite-plugin-web-tracing] 配置里不能传函数，钩子请在业务代码里通过 client 端 API 注册')
  if (Array.isArray(value))
    return `[${value.map(item => toCode(item, seen)).join(', ')}]`
  if (typeof value === 'object') {
    if (seen.has(value))
      throw new Error('[vite-plugin-web-tracing] 配置存在循环引用')
    seen.add(value)
    const entries = Object.entries(value as AnyObj)
      .filter(([, item]) => item !== undefined)
      .map(([key, item]) => `${JSON.stringify(key)}: ${toCode(item, seen)}`)
    seen.delete(value)
    return `{ ${entries.join(', ')} }`
  }
  return 'undefined'
}

function runGit(args: string[], cwd: string): string | null {
  try {
    const result = spawnSync('git', args, { cwd, encoding: 'utf-8' })
    if (result.error || result.status !== 0)
      return null
    return (result.stdout ?? '').trim()
  }
  catch {
    return null
  }
}

function getGitInfo(cwd: string) {
  const branch = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd)
  if (branch === null)
    return null

  const hash = runGit(['rev-parse', 'HEAD'], cwd) ?? UNKNOWN
  const author = runGit(['log', '-1', '--pretty=format:%cn'], cwd) ?? UNKNOWN
  const email = runGit(['log', '-1', '--pretty=format:%ce'], cwd) ?? UNKNOWN
  const message = runGit(['log', '-1', '--pretty=format:%s'], cwd) ?? UNKNOWN
  const commitTime = runGit(['log', '-1', '--pretty=format:%cI'], cwd) ?? UNKNOWN
  const status = runGit(['status', '--porcelain'], cwd)

  return {
    branch: branch || UNKNOWN,
    hash,
    shortHash: hash === UNKNOWN
      ? UNKNOWN
      : hash.slice(0, 7),
    commitUser: author === UNKNOWN && email === UNKNOWN
      ? UNKNOWN
      : `${author} (${email})`,
    commitMessage: message,
    commitTime,
    dirty: status !== null && status.length > 0,
  }
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function formatDateTime(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/** Windows 下路径带反斜杠，写进 import 语句前统一成 posix 分隔符 */
function toPosixPath(file: string): string {
  return file
    ? file.replace(/\\/g, '/')
    : file
}

/**
 * 找到注入代码要引用的 client 入口（本地开发是 src，发布后是 dist）
 *
 * 注意：这里不能用 `createRequire().resolve()` 解析包名。
 * require 的条件会命中 exports 里的 `require` 分支，拿到 dist/client.cjs；
 * 而浏览器拿到的是 ESM，从 CJS 产物里取不到 `initWebTracing` 这类命名导出，
 * 页面会直接报 "does not provide an export named 'initWebTracing'" 白屏。
 * 因此优先返回与当前文件同目录的 ESM 产物，必要时才回退到 require 条件。
 */
function resolveClientEntry(): string {
  // 发布产物：index.mjs / index.cjs 与 client.mjs 同目录，固定取 ESM 版本。
  // 放在源码判断之前，业务项目通过 link: 装本地仓库时也走构建产物，行为与发布版一致。
  const esmSibling = fileURLToPath(new URL('./client.mjs', import.meta.url))
  if (existsSync(esmSibling))
    return esmSibling
  // 仓库内开发时（尚未 build）回退到 TS 源码，改完立即生效
  const localSource = fileURLToPath(new URL('../src/client.ts', import.meta.url))
  if (existsSync(localSource))
    return localSource
  // 极端情况（例如只打包了 CJS）：仍然返回它，由 load 阶段给出明确报错
  const cjsSibling = fileURLToPath(new URL('./client.cjs', import.meta.url))
  if (existsSync(cjsSibling))
    return cjsSibling
  return ''
}

function vitePluginWebTracing(options: Options): Plugin {
  if (!options || !options.appId)
    throw new Error('[vite-plugin-web-tracing] 缺少 appId，请在平台生成 appid 后传入')
  if (!options.dsn)
    console.warn('[vite-plugin-web-tracing] 未配置 dsn，监控数据无法上报')

  const { inject = true, buildInfo = true, git = true, packageJsonPath, ext = {} } = options
  const clientEntry = toPosixPath(resolveClientEntry())

  let root = process.cwd()
  let mode = 'production'
  let build: BuildInfo | null = null

  async function readPackageJson(): Promise<AnyObj> {
    const pkgPath = packageJsonPath ?? join(root, 'package.json')
    if (!existsSync(pkgPath))
      return {}
    try {
      return JSON.parse(await fs.readFile(pkgPath, 'utf-8'))
    }
    catch {
      console.warn(`[vite-plugin-web-tracing] package.json 解析失败：${pkgPath}`)
      return {}
    }
  }

  async function getBuildInfo(): Promise<BuildInfo> {
    if (build)
      return build
    const pkg = await readPackageJson()
    const appName = options.appName ?? pkg.name ?? options.appId
    const appVersion = options.appVersion ?? pkg.version ?? ''
    const now = new Date()
    const gitInfo = git
      ? getGitInfo(dirname(packageJsonPath ?? join(root, 'package.json')))
      : null

    build = {
      appName,
      appVersion,
      env: mode,
      buildTime: formatDateTime(now),
      buildTimestamp: now.getTime(),
      git: gitInfo || {
        branch: UNKNOWN,
        hash: UNKNOWN,
        shortHash: UNKNOWN,
        commitUser: UNKNOWN,
        commitMessage: UNKNOWN,
        commitTime: UNKNOWN,
        dirty: false,
      },
    }
    return build
  }

  async function generateRuntimeConfig(): Promise<string> {
    const info = await getBuildInfo()
    const finalExt: AnyObj = buildInfo
      ? {
          ...ext,
          env: ext.env ?? info.env,
          buildTime: info.buildTime,
          buildId: `${info.git.shortHash}-${info.buildTimestamp}`,
          gitBranch: info.git.branch,
          gitHash: info.git.shortHash,
          gitCommitUser: info.git.commitUser,
        }
      : { ...ext }

    return toCode({
      ...options,
      appName: options.appName ?? info.appName,
      appVersion: options.appVersion ?? info.appVersion,
      ext: finalExt,
    })
  }

  return {
    name: 'vite-plugin-web-tracing',

    config(userConfig): Partial<import('vite').UserConfig> {
      if (!clientEntry)
        return {}
      // config 阶段还拿不到 configResolved 的 root，用用户配置或 cwd 兜底
      const projectRoot = !userConfig.root
        ? process.cwd()
        : (userConfig.root.startsWith('/')
            ? userConfig.root
            : join(process.cwd(), userConfig.root))
      return {
        server: {
          fs: {
            allow: [
              projectRoot,
              dirname(clientEntry),
            ],
          },
        },
      }
    },

    configResolved(config: ResolvedConfig) {
      root = config.root
      mode = config.mode
    },

    resolveId(id: string) {
      if (id === VIRTUAL_ID)
        return RESOLVED_ID
      return null
    },

    async load(id: string) {
      if (id !== RESOLVED_ID)
        return null
      if (!clientEntry)
        throw new Error('[vite-plugin-web-tracing] 未找到 client 入口，请重新安装插件')
      const code = await generateRuntimeConfig()
      return `export * from ${JSON.stringify(clientEntry)};\nimport { initWebTracing } from ${JSON.stringify(clientEntry)};\ninitWebTracing(${code});\n`
    },

    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        if (!inject)
          return html
        const isDev = Boolean(ctx.server)
        return [
          {
            tag: 'script',
            attrs: isDev
              ? { type: 'module', src: `/@id/__x00__${VIRTUAL_ID}` }
              : { type: 'module' },
            children: isDev
              ? ''
              : `import "${VIRTUAL_ID}";`,
            injectTo: 'head-prepend',
          },
        ]
      },
    },
  }
}

export default vitePluginWebTracing
export { VIRTUAL_ID }
