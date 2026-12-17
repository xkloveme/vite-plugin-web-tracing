import type { WebTracing } from '../core'
import { getLocationHref, now, on } from '../utils'

const RESOURCE_TYPES = [
  'img',
  'script',
  'link',
  'css',
  'audio',
  'video',
]

function round(value: number): number {
  if (!Number.isFinite(value))
    return 0
  return Math.round(value * 100) / 100
}

function firstScreen(t: WebTracing): void {
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  if (!nav)
    return

  let fmp = 0
  try {
    const paint = performance.getEntriesByType('paint')
    const last = paint[paint.length - 1]
    if (last)
      fmp = last.startTime
  }
  catch {}

  t.emit({
    eventType: 'performance',
    eventId: 'page',
    fmp: round(fmp),
    tti: round(nav.domInteractive - nav.fetchStart),
    ready: round(nav.domContentLoadedEventEnd - nav.fetchStart),
    loadon: round(nav.loadEventStart - nav.fetchStart),
    firstbyte: round(nav.responseStart - nav.domainLookupStart),
    appcache: round(nav.domainLookupStart - nav.fetchStart),
    dns: round(nav.domainLookupEnd - nav.domainLookupStart),
    tcp: round(nav.connectEnd - nav.connectStart),
    ttfb: round(nav.responseStart - nav.requestStart),
    trans: round(nav.responseEnd - nav.responseStart),
    dom: round(nav.domInteractive - nav.responseEnd),
    res: round(nav.loadEventStart - nav.domContentLoadedEventEnd),
    ssllink: round(nav.connectEnd - nav.secureConnectionStart),
    redirect: round(nav.redirectEnd - nav.redirectStart),
    unloadTime: round(nav.unloadEventEnd - nav.unloadEventStart),
    triggerPageUrl: getLocationHref(),
    triggerTime: now(),
  } as any)
}

/**
 * 性能采集：首屏 + 资源加载
 */
export function collectPerformance(t: WebTracing): () => void {
  if (!t.options.performance.core)
    return () => {}

  const cleanups: Array<() => void> = []

  if (t.options.performance.firstResource) {
    if (document.readyState === 'complete')
      window.setTimeout(firstScreen, 0, t)
    else
      cleanups.push(on(window, 'load', () => firstScreen(t)))
  }

  if (typeof PerformanceObserver === 'undefined')
    return () => cleanups.forEach(fn => fn())

  const seen = new Set<string>()
  const maxResource = t.options.performance.maxResource
  let resourceCount = 0

  const reportEntries = (entries: PerformanceResourceTiming[]) => {
    entries.forEach((entry) => {
      if (maxResource > 0 && resourceCount >= maxResource)
        return
      const initiatorType = String(entry.initiatorType || '').toLowerCase()
      if (!RESOURCE_TYPES.includes(initiatorType))
        return
      if (t.options.dsn && entry.name.includes(t.options.dsn))
        return
      const key = `${entry.name}-${entry.startTime}`
      if (seen.has(key))
        return
      seen.add(key)
      resourceCount += 1

      t.emit({
        eventType: 'performance',
        eventId: 'resource',
        requestType: 'resource',
        requestUrl: entry.name,
        initiatorType,
        transferSize: entry.transferSize || 0,
        encodedBodySize: entry.encodedBodySize || 0,
        decodedBodySize: entry.decodedBodySize || 0,
        duration: round(entry.duration),
        redirectStart: round(entry.redirectStart),
        redirectEnd: round(entry.redirectEnd),
        startTime: round(entry.startTime),
        fetchStart: round(entry.fetchStart),
        domainLookupStart: round(entry.domainLookupStart),
        domainLookupEnd: round(entry.domainLookupEnd),
        connectStart: round(entry.connectStart),
        connectEnd: round(entry.connectEnd),
        requestStart: round(entry.requestStart),
        responseStart: round(entry.responseStart),
        responseEnd: round(entry.responseEnd),
        workerStart: round((entry as any).workerStart),
        triggerPageUrl: getLocationHref(),
        triggerTime: now(),
      } as any)
    })
  }

  try {
    const observer = new PerformanceObserver((list) => {
      reportEntries(list.getEntries() as PerformanceResourceTiming[])
    })
    observer.observe({ type: 'resource', buffered: true } as PerformanceObserverInit)
    cleanups.push(() => observer.disconnect())
  }
  catch {
    // 浏览器不支持时静默降级
  }

  return () => cleanups.forEach(fn => fn())
}
