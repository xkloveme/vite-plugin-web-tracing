import type { WebTracing } from '../core'
import type { AnyObj } from '../types'
import { getElementPath, getLocationHref, now, on } from '../utils'

const PREFIX = 'data-warden-'
const RESERVED = ['data-warden-container', 'data-warden-title', 'data-warden-event-id']

function hasWardenAttr(el: Element): boolean {
  return Array.from(el.attributes || []).some(attr => attr.name.startsWith(PREFIX))
}

function collectParams(el: Element): AnyObj {
  const params: AnyObj = {}
  Array.from(el.attributes || []).forEach((attr) => {
    if (!attr.name.startsWith(PREFIX) || RESERVED.includes(attr.name))
      return
    params[attr.name.slice(PREFIX.length)] = attr.value
  })
  return params
}

/** 从触发元素往上找最近一个带埋点属性的元素 */
function findTargetElement(node: EventTarget | null): Element | null {
  let el = node as Element | null
  while (el && el.nodeType === 1 && el !== document.body) {
    if (hasWardenAttr(el))
      return el
    el = el.parentElement
  }
  return null
}

/**
 * 点击采集：只采集带 data-warden-* 标记的元素，避免全量点击噪音
 */
export function collectDom(t: WebTracing): () => void {
  if (!t.options.click)
    return () => {}

  return on(document, 'click', (event: MouseEvent) => {
    const element = findTargetElement(event.target)
    if (!element)
      return

    const rect = (event.target as HTMLElement).getBoundingClientRect?.()
    const title = element.getAttribute('data-warden-title')
      || (element as HTMLElement).title
      || element.tagName.toLowerCase()
    const eventId = element.getAttribute('data-warden-event-id')
      || element.getAttribute('data-warden-container')
      || title

    t.emit({
      eventType: 'click',
      eventId,
      title,
      triggerPageUrl: getLocationHref(),
      x: rect
        ? Math.round(rect.left + window.scrollX)
        : 0,
      y: rect
        ? Math.round(rect.top + window.scrollY)
        : 0,
      params: collectParams(element),
      elementPath: getElementPath(element),
      triggerTime: now(),
    } as any)
  }, true)
}
