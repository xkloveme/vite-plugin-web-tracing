import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { spawnSyncMock } = vi.hoisted(() => ({ spawnSyncMock: vi.fn() }))

vi.mock('node:child_process', () => ({ spawnSync: spawnSyncMock }))

import vitePluginWebTracing, { createTracingConfig } from '../src/index'
import type { WebTracingConfig } from '../src/index'

const NOW = new Date('2026-12-16T10:20:30+08:00')

interface EmittedFile {
  fileName: string
  source: string
  type: string
}

const FULL_HASH = '3e85fdd2e0aeac7685e3d20da16ff979440cbcb8'

const GIT_ANSWERS: Record<string, string> = {
  'rev-parse --abbrev-ref HEAD': 'main',
  'rev-parse HEAD': FULL_HASH,
  'log -1 --pretty=format:%cn': 'Alice',
  'log -1 --pretty=format:%ce': 'alice@example.com',
  'log -1 --pretty=format:%s': 'feat: 新增上报字段',
  'log -1 --pretty=format:%cI': '2026-12-16T09:00:00+08:00',
  'status --porcelain': '',
}

function mockGit(overrides: Record<string, string | null> = {}) {
  spawnSyncMock.mockImplementation((_command: string, args: string[]) => {
    const key = args.join(' ')
    if (key in overrides) {
      const value = overrides[key]
      return value === null
        ? { status: 1, error: new Error('git failed'), stdout: '' }
        : { status: 0, error: null, stdout: value }
    }
    const stdout = GIT_ANSWERS[key]
    return stdout === undefined
      ? { status: 128, error: null, stdout: '', stderr: 'fatal: not a git repository' }
      : { status: 0, error: null, stdout }
  })
}

describe('vite-plugin-web-tracing', () => {
  let dir: string
  let packageJsonPath: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'vite-plugin-web-tracing-'))
    packageJsonPath = join(dir, 'package.json')
    writeFileSync(packageJsonPath, JSON.stringify({ name: 'demo-app', version: '1.2.3' }))
    spawnSyncMock.mockReset()
    mockGit()
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
    vi.restoreAllMocks()
  })

  async function emit(options: Parameters<typeof vitePluginWebTracing>[0] = {}): Promise<WebTracingConfig> {
    const plugin = vitePluginWebTracing({ packageJsonPath, ...options })
    const files: EmittedFile[] = []
    const hook = plugin.buildStart as unknown as (this: {
      emitFile: (file: EmittedFile) => void
    }) => Promise<void>
    await hook.call({ emitFile: file => files.push(file) })

    expect(files).toHaveLength(1)
    return JSON.parse(files[0].source)
  }

  async function create(options: Parameters<typeof createTracingConfig>[0] = {}) {
    return createTracingConfig({ packageJsonPath, ...options }, { cwd: dir, mode: 'production', now: NOW })
  }

  it('产出 web-tracing.json，并带上应用与构建信息', async () => {
    const config = await emit()

    expect(config).toMatchObject({
      appName: 'demo-app',
      appCode: 'demo-app',
      appVersion: '1.2.3',
      env: 'production',
      sdkVersion: 'unknown',
    })
    expect(config.buildTime).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    expect(config.buildTimestamp).toBeGreaterThan(0)
    expect(config.git).toMatchObject({
      branch: 'main',
      hash: FULL_HASH,
      shortHash: FULL_HASH.slice(0, 7),
      commitUser: 'Alice (alice@example.com)',
      commitMessage: 'feat: 新增上报字段',
      commitTime: '2026-12-16T09:00:00+08:00',
      dirty: false,
    })
    expect(config.ext).toMatchObject({
      env: 'production',
      appVersion: '1.2.3',
      release: 'demo-app@1.2.3',
      buildId: `${FULL_HASH.slice(0, 7)}-${config.buildTimestamp}`,
      buildTime: config.buildTime,
      gitBranch: 'main',
      gitHash: FULL_HASH.slice(0, 7),
      gitCommitUser: 'Alice (alice@example.com)',
    })
  })

  it('SDK 的 baseInfo 不带上报版本号，插件通过 ext 补齐', async () => {
    const config = await create()
    const baseInfoNames = config.fields!.baseInfo.map(field => field.name)

    expect(baseInfoNames).not.toContain('appVersion')
    expect(config.ext.appVersion).toBe('1.2.3')
    expect(config.ext.env).toBe('production')
    expect(config.ext.buildId).toBeTruthy()
  })

  it('字段字典对齐 web-tracing 的 baseInfo / eventInfo', async () => {
    const config = await create()
    const { fields } = config

    expect(fields).toBeTruthy()
    expect(fields!.baseInfo.map(field => field.name)).toEqual(
      expect.arrayContaining(['appName', 'appCode', 'sdkVersion', 'pageId', 'sessionId']),
    )
    expect(fields!.baseInfo.map(field => field.name)).toContain('sdkUserUuid')
    expect(fields!.common.map(field => field.name)).toEqual(
      expect.arrayContaining(['eventType', 'eventId', 'triggerPageUrl', 'triggerTime', 'sendTime']),
    )
    expect(fields!.eventTypes.map(item => item.value)).toEqual([
      'pv',
      'pv-duration',
      'click',
      'error',
      'performance',
      'dwell',
      'custom',
      'intersection',
    ])

    const names = (key: string) => fields!.eventInfo[key].map(field => field.name)
    expect(names('pv')).toEqual(expect.arrayContaining(['referer', 'title', 'action']))
    expect(names('pv-duration')).toContain('durationTime')
    expect(names('click')).toEqual(expect.arrayContaining(['x', 'y', 'params', 'elementPath']))
    expect(names('error')).toEqual(expect.arrayContaining(['errMessage', 'errStack', 'line', 'col', 'recordscreen']))
    expect(names('http')).toEqual(
      expect.arrayContaining(['requestUrl', 'requestMethod', 'requestType', 'responseStatus', 'duration']),
    )
    expect(names('performance-page')).toEqual(expect.arrayContaining(['fmp', 'tti', 'ready', 'loadon', 'ttfb']))
    expect(names('performance-resource')).toEqual(
      expect.arrayContaining(['initiatorType', 'transferSize', 'duration', 'responseEnd']),
    )
    expect(names('intersection')).toEqual(
      expect.arrayContaining(['threshold', 'observeTime', 'showTime', 'showEndTime']),
    )
    expect(names('dwell')).toEqual(expect.arrayContaining(['entryTime', 'millisecond', 'operateAction']))
  })

  it('未安装 Git 时仍产出，git 字段降级为 unknown 且只 warn 一次', async () => {
    mockGit({
      'rev-parse --abbrev-ref HEAD': null,
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const config = await emit()

    expect(config.git).toEqual({
      branch: 'unknown',
      hash: 'unknown',
      shortHash: 'unknown',
      commitUser: 'unknown',
      commitMessage: 'unknown',
      commitTime: 'unknown',
      dirty: false,
    })
    expect(config.ext.gitHash).toBe('unknown')
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('工作区有改动时 dirty 为 true', async () => {
    mockGit({ 'status --porcelain': ' M src/index.ts' })

    const config = await create()

    expect(config.git.dirty).toBe(true)
  })

  it('git: false 时完全不调用 Git', async () => {
    const config = await emit({ git: false })

    expect(spawnSyncMock).not.toHaveBeenCalled()
    expect(config.git.branch).toBe('unknown')
  })

  it('自定义选项覆盖默认值，ext 自定义字段优先', async () => {
    const config = await emit({
      appName: '政务大厅',
      appCode: 'gov-hall',
      appVersion: '9.9.9',
      env: 'staging',
      ext: { release: 'custom-release', channel: 'edge' },
    })

    expect(config).toMatchObject({ appName: '政务大厅', appCode: 'gov-hall', appVersion: '9.9.9', env: 'staging' })
    expect(config.ext).toMatchObject({ release: 'custom-release', channel: 'edge', env: 'staging' })
  })

  it('withFields: false 时不输出字段字典', async () => {
    const config = await emit({ withFields: false })

    expect(config.fields).toBeUndefined()
  })

  it('fileName 可自定义', async () => {
    const plugin = vitePluginWebTracing({ packageJsonPath, fileName: 'tracing/fields.json' })
    const files: EmittedFile[] = []
    const hook = plugin.buildStart as unknown as (this: {
      emitFile: (file: EmittedFile) => void
    }) => Promise<void>
    await hook.call({ emitFile: file => files.push(file) })

    expect(files[0].fileName).toBe('tracing/fields.json')
  })

  it('从 node_modules 探测 SDK 版本，缺失时回退到依赖声明', async () => {
    const coreDir = join(dir, 'node_modules', '@web-tracing', 'core')
    mkdirSync(coreDir, { recursive: true })
    writeFileSync(join(coreDir, 'package.json'), JSON.stringify({ version: '2.1.2' }))

    expect((await create()).sdkVersion).toBe('2.1.2')

    rmSync(join(dir, 'node_modules'), { recursive: true, force: true })
    writeFileSync(
      packageJsonPath,
      JSON.stringify({ name: 'demo-app', version: '1.2.3', dependencies: { '@web-tracing/core': '^2.1.0' } }),
    )

    expect((await create()).sdkVersion).toBe('2.1.0')
  })

  it('package.json 缺失时降级为 unknown 且不中断', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const plugin = vitePluginWebTracing({ packageJsonPath: join(dir, 'missing', 'package.json') })
    const files: EmittedFile[] = []
    const hook = plugin.buildStart as unknown as (this: {
      emitFile: (file: EmittedFile) => void
    }) => Promise<void>
    await hook.call({ emitFile: file => files.push(file) })

    expect(files).toHaveLength(1)
    const config: WebTracingConfig = JSON.parse(files[0].source)
    expect(config.appName).toBe('unknown')
    expect(config.appVersion).toBe('unknown')
    expect(warn).toHaveBeenCalled()
  })
})
