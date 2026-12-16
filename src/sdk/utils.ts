import type { AnyObj, Pattern } from './types'

let seed = 0

/** 简单 uuid，够用且不依赖 crypto */
export function uuid(): string {
  seed += 1
  return `${Date.now().toString(36)}-${seed.toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function now(): number {
  return Date.now()
}

export function getLocationHref(): string {
  return typeof location === 'undefined'
    ? ''
    : location.href
}

type AnyHandler = (event: any) => void

/** 绑定事件，返回解绑函数 */
export function on(
  target: any,
  event: string,
  handler: AnyHandler,
  capture = false,
): () => void {
  if (!target || !target.addEventListener)
    return () => {}
  target.addEventListener(event, handler, capture)
  return () => target.removeEventListener(event, handler, capture)
}

export function matchPattern(patterns: Pattern[] | undefined, text: string): boolean {
  if (!patterns || !patterns.length || !text)
    return false
  return patterns.some((pattern) => {
    if (pattern instanceof RegExp)
      return pattern.test(text)
    return text.includes(pattern)
  })
}

export function isObject(value: unknown): value is AnyObj {
  return typeof value === 'object' && value !== null
}

/** 元素层级，如 div>div>button */
export function getElementPath(element: Element | null): string {
  if (!element)
    return ''
  const path: string[] = []
  let node: Element | null = element
  while (node && node.nodeType === 1 && path.length < 6) {
    const tag = node.tagName.toLowerCase()
    const id = node.id
      ? `#${node.id}`
      : ''
    path.unshift(`${tag}${id}`)
    node = node.parentElement
  }
  return path.join('>')
}

export function parseGetParams(url: string): AnyObj {
  const result: AnyObj = {}
  const index = url.indexOf('?')
  if (index < 0)
    return result
  const search = url.slice(index + 1).split('#')[0]
  search.split('&').forEach((pair) => {
    if (!pair)
      return
    const [key, value = ''] = pair.split('=')
    try {
      result[decodeURIComponent(key)] = decodeURIComponent(value)
    }
    catch {
      // 非法编码（如 %、%E4）不能影响业务请求
      result[key] = value
    }
  })
  return result
}

export function truncate(text: string, max = 2000): string {
  return text.length > max
    ? `${text.slice(0, max)}...(truncated)`
    : text
}

export function debugLog(enabled: boolean, ...args: any[]): void {
  if (enabled && typeof console !== 'undefined')
    // eslint-disable-next-line no-console
    console.log('[web-tracing]', ...args)
}
