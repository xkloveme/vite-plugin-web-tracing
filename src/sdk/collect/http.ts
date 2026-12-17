import type { WebTracing } from '../core'
import type { AnyObj } from '../types'
import { getLocationHref, matchPattern, now, parseGetParams, truncate } from '../utils'

const MAX_PARAM_LENGTH = 1000

/** 静态资源后缀：这类请求不是业务接口，不进接口性能 */
const STATIC_ASSET = /\.(?:[cm]?[jt]sx?|vue|css|scss|sass|less|styl|map|json|txt|html?|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|eot|mp4|webm)$/i

/** 构建/开发服务器专属路径：源码模块、虚拟模块、依赖预构建产物都不算接口 */
const DEV_ASSET_PATH = /^\/(?:@fs|@id|@vite|node_modules|packages|src|__vite|favicon)/

/** 只采集可读的请求参数，二进制和超长内容截断，避免上报体膨胀与敏感信息外泄 */
function serializeParams(value: any): any {
  if (value === undefined || value === null)
    return undefined
  if (typeof value === 'string')
    return truncate(value, MAX_PARAM_LENGTH)
  if (typeof FormData !== 'undefined' && value instanceof FormData) {
    const result: Record<string, string> = {}
    value.forEach((v, k) => {
      result[k] = typeof v === 'string'
        ? truncate(v, MAX_PARAM_LENGTH)
        : '[file]'
    })
    return result
  }
  if (typeof URLSearchParams !== 'undefined' && value instanceof URLSearchParams)
    return truncate(value.toString(), MAX_PARAM_LENGTH)
  if (typeof value === 'object') {
    try {
      return truncate(JSON.stringify(value), MAX_PARAM_LENGTH)
    }
    catch {
      return '[object]'
    }
  }
  return truncate(String(value), MAX_PARAM_LENGTH)
}

/** 相对地址转绝对，解析失败保留原值（业务请求本身不受影响） */
function toAbsoluteUrl(url: string): string {
  if (!url)
    return ''
  try {
    return new URL(url, location.href).href
  }
  catch {
    return url
  }
}

/**
 * 请求采集：fetch / XMLHttpRequest
 * 成功请求记为 performance 事件（eventId=server），失败记为 error 事件
 */
export function collectHttp(t: WebTracing): () => void {
  const { performance: perfOptions, error: errorOptions } = t.options
  if (!perfOptions.server && !errorOptions.server)
    return () => {}

  const cleanups: Array<() => void> = []

  /**
   * 上报地址的路径部分。
   * 业务里 dsn 可能写成完整域名（https://x.com/api/track/web），而请求 url 是相对路径，
   * 直接 includes 比不出来，会把上报请求自己也采集一遍，形成自采集循环。
   */
  let dsnPath = ''
  if (t.options.dsn) {
    try {
      dsnPath = new URL(t.options.dsn, location.href).pathname
    }
    catch {
      dsnPath = t.options.dsn
    }
  }

  const ignored = (rawUrl: string): boolean => {
    if (!rawUrl)
      return true
    const url = toAbsoluteUrl(rawUrl)
    try {
      const path = new URL(url).pathname
      if (STATIC_ASSET.test(path) || DEV_ASSET_PATH.test(path))
        return true
    }
    catch {}
    if (dsnPath && (url.includes(dsnPath) || rawUrl.includes(dsnPath)))
      return true
    return matchPattern(t.options.ignoreRequest, url) || matchPattern(t.options.ignoreRequest, rawUrl)
  }

  const report = (data: AnyObj): void => {
    const status = Number(data.responseStatus)
    const success = status >= 200 && status < 400
    if (success && !perfOptions.server)
      return
    if (!success && !errorOptions.server)
      return

    const base: AnyObj = {
      eventId: 'server',
      requestUrl: data.requestUrl,
      requestMethod: data.requestMethod,
      requestType: data.requestType,
      responseStatus: status,
      triggerPageUrl: getLocationHref(),
      triggerTime: now(),
    }

    if (success) {
      t.emit({
        ...base,
        duration: data.duration,
        params: data.params,
        eventType: 'performance',
      } as any)
      return
    }

    t.emit({
      ...base,
      errMessage: data.errMessage || `HTTP ${status}`,
      params: data.params,
      eventType: 'error',
    } as any)
  }

  // fetch
  const originFetch = window.fetch
  if (typeof originFetch === 'function') {
    window.fetch = function (this: any, input: any, init?: any) {
      const url = typeof input === 'string'
        ? input
        : (input && input.url) || ''
      const method = String((init && init.method) || (input && input.method) || 'get').toLowerCase()
      const start = now()
      const promise = originFetch.call(this, input, init)

      promise.then(
        (response: Response) => {
          if (!ignored(url)) {
            report({
              requestUrl: toAbsoluteUrl(url),
              requestMethod: method,
              requestType: 'fetch',
              responseStatus: response.status,
              duration: now() - start,
              params: method === 'post'
                ? serializeParams(init && init.body)
                : parseGetParams(url),
            })
          }
        },
        (error: any) => {
          if (!ignored(url)) {
            report({
              requestUrl: toAbsoluteUrl(url),
              requestMethod: method,
              requestType: 'fetch',
              responseStatus: 0,
              params: method === 'post'
                ? serializeParams(init && init.body)
                : parseGetParams(url),
              errMessage: (error && error.message) || 'fetch error',
            })
          }
        },
      ).catch(() => {
        // 采集逻辑自身异常不影响业务请求
      })

      return promise
    } as typeof window.fetch

    cleanups.push(() => {
      window.fetch = originFetch
    })
  }

  // XMLHttpRequest
  const XHR = window.XMLHttpRequest
  if (XHR && XHR.prototype) {
    const originOpen = XHR.prototype.open
    const originSend = XHR.prototype.send

    XHR.prototype.open = function (this: XMLHttpRequest, method: string, url: string, ...rest: any[]) {
      ;(this as any).__wt = {
        method: String(method).toLowerCase(),
        url: String(url),
        params: parseGetParams(String(url)),
      }
      return originOpen.call(this, method as any, url as any, ...(rest as [any]))
    } as typeof XHR.prototype.open

    XHR.prototype.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
      const meta = (this as any).__wt as AnyObj | undefined
      if (meta && !ignored(meta.url)) {
        const start = now()
        // 用 onloadend 而不是 addEventListener，避免同一个 XHR 复用后监听叠加
        const originLoadEnd = this.onloadend
        this.onloadend = function (this: XMLHttpRequest, event: ProgressEvent) {
          this.onloadend = originLoadEnd
          try {
            if (typeof originLoadEnd === 'function')
              originLoadEnd.call(this, event)
          }
          finally {
            report({
              requestUrl: toAbsoluteUrl(meta.url),
              requestMethod: meta.method,
              requestType: 'xhr',
              responseStatus: this.status,
              duration: now() - start,
              params: meta.method === 'post'
                ? serializeParams(body)
                : meta.params,
              errMessage: this.status === 0
                ? 'network error'
                : '',
            })
          }
        }
      }
      try {
        return originSend.call(this, body)
      }
      catch (error: any) {
        // 同步抛错（如同步请求跨域）也要记一笔，别让异常悄悄丢掉
        if (meta && !ignored(meta.url)) {
          report({
            requestUrl: toAbsoluteUrl(meta.url),
            requestMethod: meta.method,
            requestType: 'xhr',
            responseStatus: 0,
            params: meta.method === 'post'
              ? serializeParams(body)
              : meta.params,
            errMessage: (error && error.message) || 'xhr error',
          })
        }
        throw error
      }
    } as typeof XHR.prototype.send

    cleanups.push(() => {
      XHR.prototype.open = originOpen
      XHR.prototype.send = originSend
    })
  }

  return () => cleanups.forEach(fn => fn())
}
