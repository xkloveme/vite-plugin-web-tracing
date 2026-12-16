import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import webTracingPlugin, { VIRTUAL_ID } from '../src/index'

const { spawnSyncMock } = vi.hoisted(() => ({
  spawnSyncMock: vi.fn(),
}))

vi.mock('node:child_process', () => ({ spawnSync: spawnSyncMock }))

const RESOLVED_ID = `\0${VIRTUAL_ID}`
const FULL_HASH = '3e85fdd2e0aeac7685e3d20da16ff979440cbcb8'

const GIT_ANSWERS: Record<string, string> = {
  'rev-parse --abbrev-ref HEAD': 'main',
  'rev-parse HEAD': FULL_HASH,
  'log -1 --pretty=format:%cn': 'Alice',
  'log -1 --pretty=format:%ce': 'alice@example.com',
  'log -1 --pretty=format:%s': 'feat: 接入监控',
  'log -1 --pretty=format:%cI': '2026-12-16T09:00:00+08:00',
  'status --porcelain': '',
}

function mockGit(overrides: Record<string, string | null> = {}) {
  spawnSyncMock.mockImplementation((_command: string, args: string[]) => {
    const key = args.join(' ')
    if (key in overrides) {
      const value = overrides[key]
      return value === null
        ? {
            status: 1,
            error: new Error('git failed'),
            stdout: '',
          }
        : { status: 0, error: null, stdout: value }
    }
    const stdout = GIT_ANSWERS[key]
    return stdout === undefined
      ? {
          status: 128,
          error: null,
          stdout: '',
          stderr: 'fatal: not a git repository',
        }
      : { status: 0, error: null, stdout }
  })
}

describe('vite-plugin-web-tracing 插件', () => {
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

  function create(options: Record<string, any> = {}) {
    const plugin = webTracingPlugin({
      appId: 'app-001',
      dsn: 'https://collect.example.com/report',
      packageJsonPath,
      ...options,
    })
    const code = async () => (plugin.load as any).call({}, RESOLVED_ID) as Promise<string>
    const html = (ctx: any) => (plugin.transformIndexHtml as any).handler('<html></html>', ctx)
    return { plugin, code, html }
  }

  it('缺少 appId 时直接报错', () => {
    expect(() => webTracingPlugin({ appId: '', dsn: 'https://x.com' })).toThrow(/appId/)
  })

  it('注入的初始化代码带上 appid、dsn 与构建信息', async () => {
    const { code } = create()
    const source = await code()

    expect(source).toContain('import { initWebTracing }')
    expect(source).toContain('initWebTracing(')
    expect(source).toContain('"appId": "app-001"')
    expect(source).toContain('"dsn": "https://collect.example.com/report"')
    expect(source).toContain('"appName": "demo-app"')
    expect(source).toContain('"appVersion": "1.2.3"')
    expect(source).toContain('"env": "production"')
    expect(source).toContain(`"gitHash": "${FULL_HASH.slice(0, 7)}"`)
    expect(source).toContain('"gitBranch": "main"')
    expect(source).toContain('"gitCommitUser": "Alice (alice@example.com)"')
    expect(source).toMatch(/"buildId": "3e85fdd-\d+"/)
  })

  it('过滤规则里的正则被序列化成 RegExp', async () => {
    const { code } = create({
      ignoreRequest: ['/health', /^https:\/\/cdn/],
      ignoreErrors: [/ResizeObserver/],
    })
    const source = await code()

    expect(source).toContain('new RegExp("^https:\\\\/\\\\/cdn", "")')
    expect(source).toContain('new RegExp("ResizeObserver", "")')
    expect(source).toContain('"/health"')
  })

  it('配置里传函数会被明确拒绝', async () => {
    const { code } = create({
      ext: {
        cb: () => {},
      },
    })

    await expect(code()).rejects.toThrow(/不能传函数/)
  })

  it('没有 Git 时降级为 unknown，不中断注入', async () => {
    mockGit({ 'rev-parse --abbrev-ref HEAD': null })
    const { code } = create()
    const source = await code()

    expect(source).toContain('"gitHash": "unknown"')
    expect(source).toContain('"gitBranch": "unknown"')
    expect(source).toContain('initWebTracing(')
  })

  it('buildInfo: false 时 ext 只保留自定义字段', async () => {
    const { code } = create({
      buildInfo: false,
      ext: { channel: 'edge' },
    })
    const source = await code()

    expect(source).toContain('"ext": { "channel": "edge" }')
    expect(source).not.toContain('"buildId"')
  })

  it('开发环境注入 /@id 虚拟模块，构建环境注入内联 import', () => {
    const { html } = create()

    const devTags = html({ server: {} })
    expect(devTags[0].attrs.src).toBe(`/@id/__x00__${VIRTUAL_ID}`)

    const buildTags = html({})
    expect(buildTags[0].attrs.src).toBeUndefined()
    expect(buildTags[0].children).toContain(`import "${VIRTUAL_ID}"`)
    expect(buildTags[0].injectTo).toBe('head-prepend')
  })

  it('inject: false 时不注入任何脚本', () => {
    const { html } = create({ inject: false })

    expect(html({ server: {} })).toBe('<html></html>')
  })

  it('虚拟模块 id 正确解析', () => {
    const { plugin } = create()

    expect((plugin.resolveId as any).call({}, VIRTUAL_ID)).toBe(RESOLVED_ID)
    expect((plugin.resolveId as any).call({}, 'other')).toBeNull()
  })
})
