import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  beforePushEventList,
  beforeSendData,
  destroyWebTracing,
  flush,
  getBaseInfo,
  getOptions,
  initWebTracing,
  options,
  setLocalization,
  setLocalizationOverFlow,
  setSampling,
  setUserUuid,
  traceCustomEvent,
  traceError,
} from '../src/sdk/index'

const BASE_OPTIONS = {
  appId: 'app-001',
  dsn: 'https://collect.example.com/report',
  checkRecoverInterval: -1,
}

describe('内嵌监控 SDK', () => {
  afterEach(() => {
    destroyWebTracing()
    vi.restoreAllMocks()
  })

  it('默认开启路由、性能、异常，点击默认关闭', () => {
    initWebTracing({ ...BASE_OPTIONS })

    expect(options.value).toMatchObject({
      appId: 'app-001',
      pv: { core: true },
      performance: { core: true, firstResource: true, server: true },
      error: { core: true, server: true },
      click: false,
      tracesSampleRate: 1,
      scopeError: true,
      localization: false,
      cacheMaxLength: 5,
    })
  })

  it('布尔缩写会展开成细项配置', () => {
    initWebTracing({
      ...BASE_OPTIONS,
      pv: false,
      performance: false,
      error: false,
      click: true,
    })

    expect(options.value).toMatchObject({
      pv: { core: false },
      performance: { core: false, firstResource: false, server: false },
      error: { core: false, server: false },
      click: true,
    })
  })

  it('重复 init 返回同一实例', () => {
    const first = initWebTracing({ ...BASE_OPTIONS })
    const second = initWebTracing({ ...BASE_OPTIONS, appId: 'other' })

    expect(second).toBe(first)
    expect(getOptions()?.appId).toBe('app-001')
  })

  it('baseInfo 用 appid 作为 appCode，并带上版本信息', () => {
    initWebTracing({ ...BASE_OPTIONS, appName: '政务大厅', appVersion: '2.0.0' })
    setUserUuid('user-9')

    expect(getBaseInfo()).toMatchObject({
      appName: '政务大厅',
      appCode: 'app-001',
      appVersion: '2.0.0',
      userUuid: 'user-9',
      sdkVersion: '2.0.0',
    })
  })

  it('抽样率为 0 时事件不进入发送流程', () => {
    initWebTracing({ ...BASE_OPTIONS })
    const beforeSend = vi.fn()
    beforeSendData(beforeSend)
    setSampling(0)

    traceCustomEvent({ action: 'buy' })
    flush()

    expect(beforeSend).not.toHaveBeenCalled()
  })

  it('抽样率为 1 时事件会走到发送钩子', () => {
    initWebTracing({ ...BASE_OPTIONS })
    const beforeSend = vi.fn()
    beforeSendData(beforeSend)

    traceCustomEvent({ action: 'buy' })
    flush()

    expect(beforeSend).toHaveBeenCalledTimes(1)
    const payload = beforeSend.mock.calls[0][0]
    expect(payload.eventInfo[0]).toMatchObject({ eventType: 'custom', action: 'buy' })
    expect(payload.baseInfo.appCode).toBe('app-001')
  })

  it('beforePushEventList 可拦截事件', () => {
    initWebTracing({ ...BASE_OPTIONS })
    const beforeSend = vi.fn()
    beforePushEventList(() => false)
    beforeSendData(beforeSend)

    traceError({ errMessage: 'boom' })
    flush()

    expect(beforeSend).not.toHaveBeenCalled()
  })

  it('本地化模式下不直接发送，而是交给本地存储/溢出回调', () => {
    initWebTracing({ ...BASE_OPTIONS, localization: true })
    const beforeSend = vi.fn()
    const overflow = vi.fn()
    beforeSendData(beforeSend)
    setLocalization(true)
    setLocalizationOverFlow(overflow)

    traceCustomEvent({ action: 'pay' }, true)

    expect(beforeSend).toHaveBeenCalledTimes(1)
    // node 环境没有 localStorage，走溢出回调
    expect(overflow).toHaveBeenCalledTimes(1)
    expect(overflow.mock.calls[0][0].eventInfo[0]).toMatchObject({ eventType: 'custom' })
  })

  it('抽样率会被裁剪到 0-1', () => {
    initWebTracing({ ...BASE_OPTIONS })

    setSampling(3)
    expect(getOptions()?.tracesSampleRate).toBe(1)

    setSampling(-1)
    expect(getOptions()?.tracesSampleRate).toBe(0)
  })

  it('非法数值配置会被纠偏，不会造成死循环或全量丢数', () => {
    initWebTracing({
      ...BASE_OPTIONS,
      cacheMaxLength: 0,
      cacheWaitingTime: -100,
      maxQueueLength: 0,
      timeout: 0,
      tracesSampleRate: Number.NaN,
    })

    expect(getOptions()).toMatchObject({
      cacheMaxLength: 1,
      cacheWaitingTime: 0,
      maxQueueLength: 1,
      timeout: 500,
      tracesSampleRate: 1,
    })
  })

  it('setSampling 传入非法值不会污染抽样率', () => {
    initWebTracing({ ...BASE_OPTIONS })
    setSampling(0.5)
    setSampling(Number.NaN)

    expect(getOptions()?.tracesSampleRate).toBe(0.5)
  })

  it('钩子改写 ext 不会污染全局配置', () => {
    initWebTracing({
      ...BASE_OPTIONS,
      ext: { channel: 'h5' },
    })
    let mutated = false
    beforeSendData((payload) => {
      payload.baseInfo.ext.channel = 'changed'
      mutated = true
      return payload
    })

    traceCustomEvent({ action: 'x' }, true)

    expect(mutated).toBe(true)
    expect(getOptions()?.ext).toEqual({ channel: 'h5' })
  })

  it('destroy 之后配置清空', () => {
    initWebTracing({ ...BASE_OPTIONS })
    destroyWebTracing()

    expect(options.value).toBeNull()
    expect(getOptions()).toBeNull()
    expect(getBaseInfo()).toBeNull()
  })
})

describe('工具函数', () => {
  it('畸形 URL 编码不会抛错', async () => {
    const { parseGetParams } = await import('../src/sdk/utils')
    expect(parseGetParams('/api?a=%E4&b=1')).toEqual({ a: '%E4', b: '1' })
  })
})
