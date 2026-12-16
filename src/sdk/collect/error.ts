import type { WebTracing } from '../core'
import type { AnyObj } from '../types'
import { getLocationHref, matchPattern, now, on, truncate } from '../utils'

const BATCH_SIZE = 5
const BATCH_DELAY = 2000
const MAX_BUFFER = 50

function serializeArgs(args: any[]): string {
  return args
    .map((arg) => {
      if (arg instanceof Error)
        return `${arg.name}: ${arg.message}\n${arg.stack || ''}`
      if (typeof arg === 'string')
        return arg
      try {
        return JSON.stringify(arg)
      }
      catch {
        return String(arg)
      }
    })
    .join(' ')
}

/**
 * 异常采集：代码错误 / 资源错误 / Promise / console.error
 * scopeError 开启时对重复错误做合并，防止无限报错刷爆上报
 */
export function collectError(t: WebTracing): () => void {
  if (!t.options.error.core)
    return () => {}

  const cleanups: Array<() => void> = []
  const buffer: AnyObj[] = []
  let timer: ReturnType<typeof setTimeout> | undefined

  const flushBatch = () => {
    if (timer) {
      clearTimeout(timer)
      timer = undefined
    }
    const groups = new Map<string, AnyObj[]>()
    buffer.splice(0).forEach((item) => {
      const key = `${item.eventId}|${item.errMessage}`
      const list = groups.get(key) || []
      list.push(item)
      groups.set(key, list)
    })
    groups.forEach((list) => {
      if (list.length >= BATCH_SIZE) {
        const last = list[list.length - 1]
        t.emit({
          ...last,
          batchError: true,
          batchErrorLength: list.length,
          batchErrorLastHappenTime: last.triggerTime,
        } as any)
      }
      else {
        list.forEach(item => t.emit(item as any))
      }
    })
  }

  const push = (event: AnyObj) => {
    // 缓冲区满时先落盘再继续收，避免把当前这条丢掉
    if (buffer.length >= MAX_BUFFER)
      flushBatch()
    buffer.push(event)
    if (!timer)
      timer = setTimeout(flushBatch, BATCH_DELAY)
  }

  const report = (info: AnyObj) => {
    const message = truncate(String(info.errMessage || ''))
    if (!message)
      return
    if (matchPattern(t.options.ignoreErrors, message))
      return
    const event: AnyObj = {
      ...info,
      errMessage: message,
      eventType: 'error',
      triggerPageUrl: getLocationHref(),
      triggerTime: now(),
    }
    if (t.options.scopeError)
      push(event)
    else
      t.emit(event as any)
  }

  // 代码异常 / 资源加载异常（捕获阶段才能拿到资源错误）
  cleanups.push(on(window, 'error', (event: ErrorEvent) => {
    const target = event.target as any
    const isResource = target && target !== window && (target.src || target.href)
    if (isResource) {
      const url = target.src || target.href
      report({
        eventId: String(target.nodeName || 'resource').toLowerCase(),
        requestUrl: url,
        errMessage: `资源加载失败: ${url}`,
      })
      return
    }
    report({
      eventId: 'code',
      errMessage: event.message || 'unknown error',
      errStack: event.error && event.error.stack
        ? truncate(String(event.error.stack))
        : '',
      line: event.lineno || 0,
      col: event.colno || 0,
    })
  }, true))

  // Promise 未捕获异常
  cleanups.push(on(window, 'unhandledrejection', (event: PromiseRejectionEvent) => {
    const reason: any = event.reason
    report({
      eventId: 'reject',
      errMessage: typeof reason === 'string'
        ? reason
        : (reason && reason.message) || 'unhandledrejection',
      errStack: reason && reason.stack
        ? truncate(String(reason.stack))
        : '',
    })
  }))

  // console.error
  const originConsoleError = console.error
  console.error = function (this: Console, ...args: any[]) {
    originConsoleError.apply(this, args as any)
    report({
      eventId: 'console.error',
      errMessage: serializeArgs(args),
    })
  }
  cleanups.push(() => {
    console.error = originConsoleError
  })

  cleanups.push(() => {
    if (timer)
      clearTimeout(timer)
  })

  return () => cleanups.forEach(fn => fn())
}
