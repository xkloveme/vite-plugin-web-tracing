import type { WebTracing } from '../core'
import type { AnyObj } from '../types'
import { getLocationHref, now, on, uuid } from '../utils'

const WEBPAGELOAD: Record<number, string> = {
  0: 'navigate',
  1: 'reload',
  2: 'back_forward',
  255: 'reserved',
}

export function getPageLoadAction(): string {
  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    if (nav && nav.type) {
      const map: Record<string, string> = {
        navigate: 'navigate',
        reload: 'reload',
        back_forward: 'back_forward',
        prerender: 'reserved',
      }
      return map[nav.type] || 'reserved'
    }
    const legacy = (performance as any).navigation?.type
    return WEBPAGELOAD[legacy] ?? 'reserved'
  }
  catch {
    return 'reserved'
  }
}

/**
 * 路由采集：pv / pv-duration / dwell
 */
export function collectRoute(t: WebTracing): () => void {
  if (!t.options.pv.core)
    return () => {}

  const cleanups: Array<() => void> = []
  let lastUrl = getLocationHref()
  let durationStart = now()
  let lastEvent: AnyObj | null = null
  let fired = false

  const sendPv = (action?: string, referer?: string) => {
    if (fired)
      return
    fired = true
    window.setTimeout(() => {
      fired = false
      const event: AnyObj = {
        eventType: 'pv',
        eventId: t.pageId,
        triggerPageUrl: getLocationHref(),
        referer: referer ?? lastUrl,
        title: document.title,
        action: action || getPageLoadAction(),
        triggerTime: now(),
      }
      t.emit(event as any)

      const duration = now() - durationStart
      durationStart = now()
      if (lastEvent && duration > 100)
        t.emit({ ...lastEvent, eventType: 'pv-duration', durationTime: duration } as any)

      lastEvent = { ...event }
      lastUrl = getLocationHref()
    }, 17)
  }

  // 首次进入
  sendPv(undefined, document.referrer)

  const { history } = window
  const originPush = history.pushState
  const originReplace = history.replaceState

  history.pushState = function (this: History, ...args: any[]) {
    const result = originPush.apply(this, args as any)
    sendPv('navigate')
    return result
  } as typeof history.pushState

  history.replaceState = function (this: History, ...args: any[]) {
    const result = originReplace.apply(this, args as any)
    sendPv('navigate')
    return result
  } as typeof history.replaceState

  cleanups.push(() => {
    history.pushState = originPush
    history.replaceState = originReplace
  })

  cleanups.push(on(window, 'popstate', () => sendPv()))
  cleanups.push(on(window, 'hashchange', () => sendPv()))

  // 页面卸载：上报停留事件
  cleanups.push(on(window, 'beforeunload', () => {
    const triggerTime = now()
    t.emit({
      eventType: 'dwell',
      eventId: uuid(),
      triggerPageUrl: getLocationHref(),
      referer: (lastEvent && lastEvent.referer) || document.referrer,
      entryTime: durationStart,
      triggerTime,
      millisecond: triggerTime - durationStart,
      operateAction: getPageLoadAction(),
    } as any, true)
  }))

  return () => cleanups.forEach(fn => fn())
}
