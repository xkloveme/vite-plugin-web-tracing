import { spawnSync } from 'node:child_process'
import { existsSync, promises as fs, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Plugin } from 'vite'
import {
  BASE_INFO_FIELDS,
  COMMON_EVENT_FIELDS,
  EVENT_FIELDS,
  EVENT_IDS,
  EVENT_TYPES,
} from './fields'
import type { EnumDef, FieldDef } from './fields'

export type {
  EnumDef,
  FieldDef,
  FieldType,
} from './fields'

export interface Options {
  /** package.json 路径，默认取 Vite root 下的 package.json */
  packageJsonPath?: string
  /** 产物文件名，默认 web-tracing.json */
  fileName?: string
  /** 应用名称，默认取 package.json 的 name */
  appName?: string
  /** 应用编码，默认取 package.json 的 name */
  appCode?: string
  /** 应用版本，默认取 package.json 的 version */
  appVersion?: string
  /** 环境标识，默认取 Vite 的 mode，如 production / staging */
  env?: string
  /** SDK 版本，默认自动探测 node_modules/@web-tracing/core */
  sdkVersion?: string
  /** 追加到 ext 的自定义字段，会覆盖同名内置字段 */
  ext?: Record<string, unknown>
  /** 关闭 Git 探测，默认 true */
  git?: boolean
  /** 采集最近几笔 commit 标题，默认 1 */
  commitMessageCount?: number
  /** 是否输出字段字典，默认 true */
  withFields?: boolean
}

export interface GitInfo {
  branch: string
  hash: string
  shortHash: string
  commitUser: string
  commitMessage: string
  commitTime: string
  dirty: boolean
}

export interface TracingFields {
  eventTypes: EnumDef[]
  eventIds: EnumDef[]
  baseInfo: FieldDef[]
  common: FieldDef[]
  eventInfo: Record<string, FieldDef[]>
}

export interface WebTracingConfig {
  appName: string
  appCode: string
  appVersion: string
  sdkVersion: string
  env: string
  buildTime: string
  buildTimestamp: number
  git: GitInfo
  ext: Record<string, unknown>
  fields?: TracingFields
}

const UNKNOWN = 'unknown'

const DEFAULT_GIT_INFO: GitInfo = {
  branch: UNKNOWN,
  hash: UNKNOWN,
  shortHash: UNKNOWN,
  commitUser: UNKNOWN,
  commitMessage: UNKNOWN,
  commitTime: UNKNOWN,
  dirty: false,
}

/** 执行 Git 命令，任何失败都返回 null（未装 Git、非仓库、无 commit 等） */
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

function getGitInfo(cwd: string, commitMessageCount: number): GitInfo | null {
  const branch = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd)
  if (branch === null)
    return null

  const hash = runGit(['rev-parse', 'HEAD'], cwd) ?? UNKNOWN
  const author = runGit(['log', '-1', '--pretty=format:%cn'], cwd) ?? UNKNOWN
  const email = runGit(['log', '-1', '--pretty=format:%ce'], cwd) ?? UNKNOWN
  const commitMessage = runGit(['log', `-${commitMessageCount}`, '--pretty=format:%s'], cwd)
  const commitTime = runGit(['log', '-1', '--pretty=format:%cI'], cwd) ?? UNKNOWN
  const status = runGit(['status', '--porcelain'], cwd)

  return {
    branch: branch || UNKNOWN,
    hash,
    shortHash: hash === UNKNOWN ? UNKNOWN : hash.slice(0, 7),
    commitUser: author === UNKNOWN && email === UNKNOWN ? UNKNOWN : `${author} (${email})`,
    commitMessage: commitMessage || UNKNOWN,
    commitTime,
    dirty: status !== null && status.length > 0,
  }
}

/** 往上逐层找 node_modules/@web-tracing/core，兼容 monorepo 提升依赖 */
function detectSdkVersion(from: string, pkg: Record<string, any>): string {
  let dir = from
  for (let i = 0; i < 6; i++) {
    const pkgPath = join(dir, 'node_modules', '@web-tracing', 'core', 'package.json')
    if (existsSync(pkgPath)) {
      try {
        const { version } = JSON.parse(readFileSync(pkgPath, 'utf-8'))
        if (version)
          return version
      }
      catch {}
    }
    const parent = dirname(dir)
    if (parent === dir)
      break
    dir = parent
  }

  const declared = {
    ...pkg.dependencies,
    ...pkg.devDependencies,
    ...pkg.peerDependencies,
  }['@web-tracing/core'] as string | undefined

  return declared ? declared.replace(/^[\^~>=<\s]+/, '') : UNKNOWN
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function formatDateTime(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function buildFields(): TracingFields {
  return {
    eventTypes: EVENT_TYPES,
    eventIds: EVENT_IDS,
    baseInfo: BASE_INFO_FIELDS,
    common: COMMON_EVENT_FIELDS,
    eventInfo: EVENT_FIELDS,
  }
}

export interface CreateContext {
  /** Vite root，默认 process.cwd() */
  cwd?: string
  /** Vite mode，作为 env 默认值 */
  mode?: string
  /** 构建时间，默认当前时间，便于测试注入 */
  now?: Date
}

/**
 * 生成 web-tracing 字段配置对象（构建信息 + 上报字段字典）
 */
export async function createTracingConfig(
  options: Options = {},
  context: CreateContext = {},
): Promise<WebTracingConfig> {
  const {
    packageJsonPath,
    appName: appNameOption,
    appCode: appCodeOption,
    appVersion: appVersionOption,
    env: envOption,
    sdkVersion: sdkVersionOption,
    ext: extOption = {},
    git: useGit = true,
    commitMessageCount = 1,
    withFields = true,
  } = options

  const cwd = context.cwd ?? process.cwd()
  const pkgPath = packageJsonPath ?? join(cwd, 'package.json')
  const projectDir = dirname(pkgPath)

  let pkg: Record<string, any> = {}
  if (!existsSync(pkgPath)) {
    console.warn(`[vite-plugin-web-tracing] 未找到 package.json：${pkgPath}，name / version 使用 ${UNKNOWN}`)
  }
  else {
    try {
      pkg = JSON.parse(await fs.readFile(pkgPath, 'utf-8'))
    }
    catch {
      console.warn(`[vite-plugin-web-tracing] package.json 解析失败：${pkgPath}，name / version 使用 ${UNKNOWN}`)
    }
  }

  const appName = appNameOption ?? pkg.name ?? UNKNOWN
  const appCode = appCodeOption ?? pkg.name ?? UNKNOWN
  const appVersion = appVersionOption ?? pkg.version ?? UNKNOWN
  const sdkVersion = sdkVersionOption ?? detectSdkVersion(projectDir, pkg)

  const now = context.now ?? new Date()
  const buildTime = formatDateTime(now)
  const buildTimestamp = now.getTime()

  let git = DEFAULT_GIT_INFO
  if (useGit) {
    const info = getGitInfo(projectDir, Math.max(1, commitMessageCount))
    if (info)
      git = info
    else
      console.warn('[vite-plugin-web-tracing] 未获取到 Git 信息（未安装 Git、非 Git 仓库或无 commit），git 字段全部使用 unknown')
  }

  const ext: Record<string, unknown> = {
    env: envOption ?? context.mode ?? 'production',
    appVersion,
    release: `${appName}@${appVersion}`,
    buildId: `${git.shortHash}-${buildTimestamp}`,
    buildTime,
    gitBranch: git.branch,
    gitHash: git.shortHash,
    gitCommitUser: git.commitUser,
    ...extOption,
  }

  const config: WebTracingConfig = {
    appName,
    appCode,
    appVersion,
    sdkVersion,
    env: String(ext.env),
    buildTime,
    buildTimestamp,
    git,
    ext,
  }

  if (withFields)
    config.fields = buildFields()

  return config
}

function vitePluginWebTracing(options: Options = {}): Plugin {
  const { fileName = 'web-tracing.json' } = options
  let cwd = process.cwd()
  let mode = 'production'

  return {
    name: 'vite-plugin-web-tracing',
    apply: 'build',
    configResolved(config) {
      cwd = config.root
      mode = config.mode
    },
    async buildStart() {
      const config = await createTracingConfig(options, { cwd, mode })
      this.emitFile({
        type: 'asset',
        fileName,
        source: JSON.stringify(config, null, 2),
      })
    },
  }
}

export default vitePluginWebTracing
