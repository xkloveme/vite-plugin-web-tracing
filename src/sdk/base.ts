import type { AnyObj } from './types'
import { uuid } from './utils'

const DEVICE_KEY = 'WEB_TRACING_DEVICE_ID'
const USER_KEY = 'WEB_TRACING_USER_ID'
const SESSION_KEY = 'WEB_TRACING_SESSION_ID'

function getCookie(name: string): string {
  if (typeof document === 'undefined')
    return ''
  const matched = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))
  return matched
    ? decodeURIComponent(matched[1])
    : ''
}

function setCookie(name: string, value: string): void {
  if (typeof document === 'undefined')
    return
  document.cookie = `${name}=${encodeURIComponent(value)};path=/;max-age=31536000`
}

function readLocal(key: string): string {
  try {
    return typeof localStorage === 'undefined'
      ? ''
      : localStorage.getItem(key) || ''
  }
  catch {
    return ''
  }
}

function writeLocal(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined')
      localStorage.setItem(key, value)
  }
  catch {}
}

/** 设备ID，cookie 持久化，清缓存后重新生成 */
export function getDeviceId(): string {
  let deviceId = getCookie(DEVICE_KEY)
  if (!deviceId) {
    deviceId = `t_${uuid()}`
    setCookie(DEVICE_KEY, deviceId)
  }
  return deviceId
}

/** SDK 维度的用户ID，localStorage 持久化 */
export function getSdkUserUuid(): string {
  let userUuid = readLocal(USER_KEY)
  if (!userUuid) {
    userUuid = uuid()
    writeLocal(USER_KEY, userUuid)
  }
  return userUuid
}

/** 会话ID，sessionStorage 维度 */
export function getSessionId(): string {
  try {
    if (typeof sessionStorage === 'undefined')
      return `s_${uuid()}`
    let sessionId = sessionStorage.getItem(SESSION_KEY)
    if (!sessionId) {
      sessionId = `s_${uuid()}`
      sessionStorage.setItem(SESSION_KEY, sessionId)
    }
    return sessionId
  }
  catch {
    return `s_${uuid()}`
  }
}

export function getDeviceInfo(): AnyObj {
  if (typeof window === 'undefined')
    return {}
  const { screen, navigator: nav } = window as any
  const { clientWidth, clientHeight } = document.documentElement || {}
  return {
    clientWidth,
    clientHeight,
    colorDepth: screen ? screen.colorDepth : 0,
    pixelDepth: screen ? screen.pixelDepth : 0,
    screenWidth: screen ? screen.width : 0,
    screenHeight: screen ? screen.height : 0,
    vendor: nav ? nav.vendor : '',
    platform: nav ? nav.platform : '',
    deviceId: getDeviceId(),
  }
}
