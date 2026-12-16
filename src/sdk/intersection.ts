import type { WebTracing } from './core'
import type { AnyObj } from './types'
import { getLocationHref, now } from './utils'

export interface ObserveOptions {
  target: Element | Element[]
  /** 曝光阈值，默认 0.5 */
  threshold?: number
  /** 附加参数 */
  params?: AnyObj
}

interface TargetInfo {
  threshold: number
  params: AnyObj
  observeTime: number
  showTime?: number
  showEndTime?: number
}

const observers = new Map<number, IntersectionObserver>()
const targets = new Map<Element, TargetInfo>()

function getObserver(t: WebTracing, threshold: number): IntersectionObserver {
  const key = Math.round(threshold * 100)
  const existed = observers.get(key)
  if (existed)
    return existed

  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      const info = targets.get(entry.target)
      if (!info)
        return

      if (entry.isIntersecting) {
        info.showTime = now()
        return
      }

      if (!info.showTime)
        return

      info.showEndTime = now()
      t.emit({
        eventType: 'intersection',
        triggerPageUrl: getLocationHref(),
        threshold: info.threshold,
        observeTime: info.observeTime,
        showTime: info.showTime,
        showEndTime: info.showEndTime,
        params: info.params,
        triggerTime: now(),
      } as any)

      targets.delete(entry.target)
      observer.unobserve(entry.target)
    })
  }, { threshold })

  observers.set(key, observer)
  return observer
}

/** 对目标元素开始曝光监听 */
export function observeIntersection(t: WebTracing, options: ObserveOptions): void {
  const list = Array.isArray(options.target)
    ? options.target
    : [options.target]
  const threshold = options.threshold ?? 0.5
  const observer = getObserver(t, threshold)

  list.forEach((target) => {
    targets.set(target, {
      threshold,
      params: options.params || {},
      observeTime: now(),
    })
    observer.observe(target)
  })
}

export function unobserveIntersection(target: Element | Element[]): void {
  const list = Array.isArray(target)
    ? target
    : [target]
  list.forEach((item) => {
    observers.forEach(observer => observer.unobserve(item))
    targets.delete(item)
  })
}

export function disconnectIntersection(): void {
  observers.forEach(observer => observer.disconnect())
  observers.clear()
  targets.clear()
}
