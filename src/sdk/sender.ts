import type { AnyObj } from './types'

export interface SendResult {
  success: boolean
  sendType: 'beacon' | 'fetch' | 'xhr' | 'frozen'
}

const CONTENT_TYPE = 'text/plain;charset=UTF-8'

/**
 * 优先用 beacon：不阻塞页面卸载，且 text/plain 属于简单请求，跨域不需要预检
 */
function sendByBeacon(dsn: string, body: string): SendResult | null {
  try {
    const sendBeacon = (navigator as any)?.sendBeacon
    const BlobCtor = (globalThis as any).Blob
    if (typeof sendBeacon !== 'function' || typeof BlobCtor !== 'function')
      return null
    const blob = new BlobCtor([body], { type: CONTENT_TYPE })
    return sendBeacon.call(navigator, dsn, blob)
      ? { success: true, sendType: 'beacon' }
      : null
  }
  catch {
    return null
  }
}

/** fetch 能拿到真实状态码，用来判断是否需要进入失败重试 */
function sendByFetch(dsn: string, body: string, timeout: number): Promise<SendResult> {
  const controller = typeof AbortController !== 'undefined'
    ? new AbortController()
    : null
  const timer = controller
    ? setTimeout(() => controller.abort(), timeout)
    : undefined
  return fetch(dsn, {
    method: 'POST',
    headers: { 'Content-Type': CONTENT_TYPE },
    body,
    keepalive: true,
    mode: 'cors',
    signal: controller ? controller.signal : undefined,
  })
    .then(response => ({ success: response.status >= 200 && response.status < 400, sendType: 'fetch' as const }))
    .catch(() => ({ success: false, sendType: 'fetch' as const }))
    .finally(() => {
      if (timer)
        clearTimeout(timer)
    })
}

function sendByXhr(dsn: string, body: string, timeout: number): Promise<SendResult> {
  return new Promise((resolve) => {
    try {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', dsn, true)
      xhr.setRequestHeader('Content-Type', CONTENT_TYPE)
      xhr.timeout = timeout
      xhr.onreadystatechange = () => {
        if (xhr.readyState !== 4)
          return
        resolve({ success: xhr.status >= 200 && xhr.status < 400, sendType: 'xhr' })
      }
      xhr.ontimeout = xhr.onerror = () => resolve({ success: false, sendType: 'xhr' })
      xhr.send(body)
    }
    catch {
      resolve({ success: false, sendType: 'xhr' })
    }
  })
}

/**
 * 发送一批数据：beacon → fetch → xhr 兜底
 * 全链路使用 text/plain，服务端按 JSON 解析 body
 */
export async function send(dsn: string, payload: AnyObj, timeout: number): Promise<SendResult> {
  if (!dsn)
    return { success: false, sendType: 'frozen' }

  const body = JSON.stringify(payload)

  if (typeof navigator !== 'undefined') {
    const beacon = sendByBeacon(dsn, body)
    if (beacon)
      return beacon
  }

  if (typeof fetch === 'function') {
    try {
      return await sendByFetch(dsn, body, timeout)
    }
    catch {
      // 落到 xhr
    }
  }

  return sendByXhr(dsn, body, timeout)
}
