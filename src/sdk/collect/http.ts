import type { WebTracing } from '../core'
import type { AnyObj } from '../types'
import { getLocationHref, matchPattern, now, parseGetParams } from '../utils'

/**
 * 请求采集：fetch / XMLHttpRequest
 * 成功请求记为 performance 事件（eventId=server），失败记为 error 事件
 */
export function collectHttp(t: WebTracing): () => void {
  const { performance: perfOptions, error: errorOptions } = t.options
  if (!perfOptions.server && !errorOptions.server)
    return () => {}

  const cleanups: Array<() => void> = []

  const ignored = (url: string): boolean => {
    if (!url)
      return true
    if (t.options.dsn && url.includes(t.options.dsn))
      return true
    return matchPattern(t.options.ignoreRequest, url)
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
              requestUrl: url,
              requestMethod: method,
              requestType: 'fetch',
              responseStatus: response.status,
              duration: now() - start,
              params: method === 'post'
                ? init && init.body
                : parseGetParams(url),
            })
          }
        },
        (error: any) => {
          if (!ignored(url)) {
            report({
              requestUrl: url,
              requestMethod: method,
              requestType: 'fetch',
              responseStatus: 0,
              errMessage: (error && error.message) || 'fetch error',
            })
          }
        },
      )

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
        this.addEventListener('loadend', () => {
          report({
            requestUrl: meta.url,
            requestMethod: meta.method,
            requestType: 'xhr',
            responseStatus: this.status,
            duration: now() - start,
            params: meta.method === 'post'
              ? body
              : meta.params,
            errMessage: this.status === 0
              ? 'network error'
              : '',
          })
        })
      }
      return originSend.call(this, body)
    } as typeof XHR.prototype.send

    cleanups.push(() => {
      XHR.prototype.open = originOpen
      XHR.prototype.send = originSend
    })
  }

  return () => cleanups.forEach(fn => fn())
}
