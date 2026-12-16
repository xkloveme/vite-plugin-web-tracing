import type { ObserveOptions } from './intersection'
import type {
  AnyObj,
  EventItem,
  Hook,
  InitOptions,
  Pattern,
  ReportPayload,
  ResolvedOptions,
} from './types'
import { getPageLoadAction } from './collect/route'
import { WebTracing } from './core'
import {
  disconnectIntersection,
  observeIntersection,
  unobserveIntersection,
} from './intersection'
import { getLocationHref, now } from './utils'

export { SDK_VERSION } from './core'
export type { ObserveOptions } from './intersection'
export * from './types'

let instance: WebTracing | null = null

/** 运行中的配置，可在控制台或业务代码里读改 */
export const options: { value: ResolvedOptions | null } = { value: null }

/** 初始化监控 */
export function initWebTracing(config: InitOptions): WebTracing {
  if (instance)
    return instance
  instance = new WebTracing(config)
  options.value = instance.options
  instance.start()
  return instance
}

/** 销毁监控，移除所有监听并还原被劫持的原生方法 */
export function destroyWebTracing(): void {
  instance?.destroy()
  instance = null
  options.value = null
}

function getInstance(): WebTracing | null {
  return instance
}

/* ----------------------------- 主动上报 ----------------------------- */

/** 手动埋点 */
export function traceCustomEvent(params: AnyObj = {}, flush = false): void {
  instance?.emit({
    eventId: 'custom',
    ...params,
    eventType: 'custom',
    triggerPageUrl: getLocationHref(),
    triggerTime: now(),
  } as EventItem, flush)
}

/** 手动上报错误 */
export function traceError(params: AnyObj = {}, flush = false): void {
  instance?.emit({
    ...params,
    eventType: 'error',
    triggerPageUrl: getLocationHref(),
    triggerTime: now(),
  } as EventItem, flush)
}

/** 手动上报 pv */
export function tracePageView(params: AnyObj = {}, flush = false): void {
  if (!instance)
    return
  instance.emit({
    referer: typeof document === 'undefined'
      ? ''
      : document.referrer,
    title: typeof document === 'undefined'
      ? ''
      : document.title,
    ...params,
    eventType: 'pv',
    eventId: instance.pageId,
    action: getPageLoadAction(),
    triggerPageUrl: getLocationHref(),
    triggerTime: now(),
  } as EventItem, flush)
}

/* ----------------------------- 用户与信息 ----------------------------- */

export function setUserUuid(id: string): void {
  instance?.setUserUuid(id)
}

export function getUserUuid(): string {
  return instance ? instance.options.userUuid : ''
}

export function getBaseInfo(): AnyObj | null {
  if (!instance)
    return null
  return {
    ...instance.baseInfo(),
    userUuid: instance.options.userUuid,
  }
}

export function getOptions(): ResolvedOptions | null {
  return instance ? instance.options : null
}

/* ----------------------------- 钩子 ----------------------------- */

/** 事件入队前触发，返回 false 丢弃，返回新数据替换 */
export function beforePushEventList(fn: Hook): void {
  instance?.hooks.beforePush.push(fn)
}

/** 发送前触发，可加密或改写报文 */
export function beforeSendData(fn: Hook): void {
  instance?.hooks.beforeSend.push(fn)
}

/** 发送完成后触发 */
export function afterSendData(fn: Hook): void {
  instance?.hooks.afterSend.push(fn)
}

/* ----------------------------- 节省带宽 ----------------------------- */

/** 本地化开关：开启后不再自动发送，由业务调用 sendLocal */
export function setLocalization(enabled: boolean): void {
  instance?.setLocalization(enabled)
}

/** 发送本地缓存的数据，返回本次发送条数 */
export function sendLocal(count = 5): number {
  return instance
    ? instance.sendLocal(count)
    : 0
}

/** 本地存储溢出回调 */
export function setLocalizationOverFlow(fn: (payload: ReportPayload) => void): void {
  if (instance)
    instance.localizationOverFlow = fn as (payload: AnyObj) => void
}

/** 抽样率 0-1 */
export function setSampling(rate: number): void {
  instance?.setSampling(rate)
}

/** 追加错误过滤规则 */
export function addIgnoreError(pattern: Pattern): void {
  instance?.options.ignoreErrors.push(pattern)
}

/** 追加请求过滤规则 */
export function addIgnoreRequest(pattern: Pattern): void {
  instance?.options.ignoreRequest.push(pattern)
}

/** 立即发送队列中的数据 */
export function flush(): void {
  instance?.flush()
}

export function getLocalEvents(): AnyObj[] {
  return instance
    ? instance.getLocalEvents()
    : []
}

export function getLocalCount(): number {
  return instance
    ? instance.getLocalCount()
    : 0
}

export function clearLocalEvents(): void {
  instance?.clearLocalEvents()
}

/* ----------------------------- 曝光 ----------------------------- */

export function intersectionObserver(config: ObserveOptions): void {
  if (!instance)
    return
  observeIntersection(instance, config)
}

export function intersectionUnobserve(target: Element | Element[]): void {
  unobserveIntersection(target)
}

export function intersectionDisconnect(): void {
  disconnectIntersection()
}

export { getInstance }
