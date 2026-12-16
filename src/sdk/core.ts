import type {
  AnyObj,
  ErrorOptions,
  EventItem,
  Hook,
  InitOptions,
  PerformanceOptions,
  PvOptions,
  ReportPayload,
  ResolvedOptions,
} from './types'
import { getDeviceInfo, getSdkUserUuid, getSessionId } from './base'
import { collectDom } from './collect/dom'
import { collectError } from './collect/error'
import { collectHttp } from './collect/http'
import { collectPerformance } from './collect/perf'
import { collectRoute } from './collect/route'
import { send } from './sender'
import { clearLocal, countLocal, pushLocal, readLocal, shiftLocal } from './storage'
import { debugLog, now, uuid } from './utils'

export const SDK_VERSION = '2.0.0'

type HookName = 'beforePush' | 'beforeSend' | 'afterSend'

function normalize(options: InitOptions): ResolvedOptions {
  const pv: PvOptions = typeof options.pv === 'boolean'
    ? { core: options.pv }
    : (options.pv || {})
  const performance: PerformanceOptions
    = typeof options.performance === 'boolean'
      ? { core: options.performance, firstResource: options.performance, server: options.performance }
      : (options.performance || {})
  const error: ErrorOptions
    = typeof options.error === 'boolean'
      ? { core: options.error, server: options.error }
      : (options.error || {})

  return {
    appId: options.appId,
    dsn: options.dsn,
    appName: options.appName || options.appId,
    appVersion: options.appVersion || '',
    userUuid: options.userUuid || '',
    debug: options.debug ?? false,
    pv: { core: pv.core ?? true },
    performance: {
      core: performance.core ?? true,
      firstResource: performance.firstResource ?? true,
      server: performance.server ?? true,
    },
    error: { core: error.core ?? true, server: error.server ?? true },
    click: options.click ?? false,
    ext: options.ext || {},
    tracesSampleRate: options.tracesSampleRate ?? 1,
    cacheMaxLength: options.cacheMaxLength ?? 5,
    cacheWaitingTime: options.cacheWaitingTime ?? 5000,
    maxQueueLength: options.maxQueueLength ?? 200,
    checkRecoverInterval: options.checkRecoverInterval ?? 1,
    ignoreErrors: options.ignoreErrors || [],
    ignoreRequest: options.ignoreRequest || [],
    scopeError: options.scopeError ?? true,
    localization: options.localization ?? false,
    timeout: options.timeout ?? 5000,
  }
}

export class WebTracing {
  options: ResolvedOptions
  pageId = uuid()
  sessionId: string
  sdkUserUuid: string
  device: AnyObj
  hooks: Record<HookName, Hook[]> = { beforePush: [], beforeSend: [], afterSend: [] }
  localizationOverFlow: (payload: AnyObj) => void = () => {}

  private queue: EventItem[] = []
  private timer: ReturnType<typeof setTimeout> | undefined
  private retryTimer: ReturnType<typeof setTimeout> | undefined
  private paused = false
  private cleanups: Array<() => void> = []
  private started = false

  constructor(options: InitOptions) {
    this.options = normalize(options)
    this.sessionId = getSessionId()
    this.sdkUserUuid = getSdkUserUuid()
    this.device = getDeviceInfo()
  }

  get debug(): boolean {
    return this.options.debug
  }

  start(): void {
    if (this.started)
      return
    this.started = true
    const collectors = [
      collectRoute,
      collectError,
      collectPerformance,
      collectHttp,
      collectDom,
    ]
    collectors.forEach((collector) => {
      try {
        this.cleanups.push(collector(this))
      }
      catch (e) {
        debugLog(this.debug, 'collector init failed', e)
      }
    })
    debugLog(this.debug, 'started', this.options)
  }

  destroy(): void {
    this.cleanups.forEach(fn => fn())
    this.cleanups = []
    clearTimeout(this.timer)
    clearTimeout(this.retryTimer)
    this.timer = undefined
    this.retryTimer = undefined
    this.queue = []
    this.started = false
  }

  /** 当前基础信息，每批上报都会带上 */
  baseInfo(): AnyObj {
    return {
      ...this.device,
      appName: this.options.appName,
      appCode: this.options.appId,
      appVersion: this.options.appVersion,
      userUuid: this.options.userUuid,
      sdkUserUuid: this.sdkUserUuid,
      ext: this.options.ext,
      pageId: this.pageId,
      sessionId: this.sessionId,
      sdkVersion: SDK_VERSION,
    }
  }

  /** 抽样判断 */
  private sampled(): boolean {
    return Math.random() < this.options.tracesSampleRate
  }

  private executeHooks(name: HookName, data: any): any {
    return this.hooks[name].reduce((acc, fn) => {
      if (acc === false)
        return false
      try {
        const result = fn(acc)
        return result === undefined
          ? acc
          : result
      }
      catch (e) {
        debugLog(this.debug, `hook ${name} error`, e)
        return acc
      }
    }, data)
  }

  /**
   * 写入事件队列
   * @param event 事件或事件列表
   * @param flush 是否立即发送（不受抽样影响）
   */
  emit(event: EventItem | EventItem[], flush = false): void {
    const list = (Array.isArray(event)
      ? event
      : [event]).filter(Boolean) as EventItem[]
    if (!list.length)
      return

    const hooked = this.executeHooks('beforePush', list)
    if (hooked === false)
      return
    const items = (Array.isArray(hooked)
      ? hooked
      : [hooked]) as EventItem[]

    items.forEach((item) => {
      if (!flush && !this.sampled())
        return
      this.queue.push(item)
    })

    const max = this.options.maxQueueLength
    if (this.queue.length > max)
      this.queue.splice(0, this.queue.length - max)

    if (flush || this.queue.length >= this.options.cacheMaxLength)
      this.flush()
    else
      this.schedule()
  }

  private schedule(delay = this.options.cacheWaitingTime): void {
    if (this.timer)
      return
    this.timer = setTimeout(() => {
      this.timer = undefined
      this.flush()
    }, delay)
  }

  /** 把队列里的数据按批发送 */
  flush(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    if (!this.queue.length || this.paused)
      return

    const batch = this.queue.slice(0, this.options.cacheMaxLength)
    this.queue = this.queue.slice(batch.length)

    const sendTime = now()
    const payload: ReportPayload = {
      baseInfo: {
        ...this.baseInfo(),
        sendTime,
      },
      eventInfo: batch.map(item => ({ ...item, sendTime })),
    }
    this.dispatch(payload)

    if (this.queue.length)
      this.schedule(0)
  }

  private dispatch(payload: ReportPayload): void {
    const hooked = this.executeHooks('beforeSend', payload)
    if (hooked === false)
      return
    const finalPayload = (hooked && typeof hooked === 'object'
      ? hooked
      : payload) as ReportPayload

    if (this.options.localization) {
      const saved = pushLocal(finalPayload)
      if (!saved)
        this.localizationOverFlow(finalPayload)
      debugLog(this.debug, 'localization saved', finalPayload)
      return
    }

    send(this.options.dsn, finalPayload, this.options.timeout)
      .then((result) => {
        debugLog(this.debug, 'send result', result, finalPayload)
        if (!result.success) {
          this.paused = true
          this.retryLater()
          return
        }
        this.paused = false
        this.executeHooks('afterSend', { ...result, params: finalPayload })
      })
      .catch((error) => {
        debugLog(this.debug, 'send error', error)
        this.paused = true
        this.retryLater()
      })
  }

  /** 上报接口异常后，隔一段时间探测是否恢复 */
  private retryLater(): void {
    const interval = this.options.checkRecoverInterval
    if (interval < 0 || this.retryTimer)
      return
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined
      send(this.options.dsn, { ping: 1 }, this.options.timeout).then((result) => {
        if (result.success) {
          debugLog(this.debug, 'server recovered')
          this.paused = false
          this.flush()
        }
        else {
          this.retryLater()
        }
      })
    }, interval * 60 * 1000)
  }

  /** 本地化模式下手动发送本地缓存 */
  sendLocal(count = 5): number {
    if (!this.options.localization)
      return 0
    const list = shiftLocal(count)
    list.forEach((payload) => {
      send(this.options.dsn, payload, this.options.timeout)
    })
    debugLog(this.debug, 'sendLocal', list.length)
    return list.length
  }

  getLocalEvents(): AnyObj[] {
    return readLocal()
  }

  getLocalCount(): number {
    return countLocal()
  }

  clearLocalEvents(): void {
    clearLocal()
  }

  setLocalization(enabled: boolean): void {
    this.options.localization = enabled
  }

  setSampling(rate: number): void {
    this.options.tracesSampleRate = Math.min(1, Math.max(0, rate))
  }

  setUserUuid(id: string): void {
    this.options.userUuid = id
  }
}
