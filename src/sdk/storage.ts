import type { AnyObj } from './types'

const LOCAL_KEY = 'WEB_TRACING_LOCAL_EVENTS'
const DEFAULT_LIMIT = 200

function getStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined')
      return null
    // 隐私模式下写入可能抛错，先探测
    localStorage.setItem('__wt_probe__', '1')
    localStorage.removeItem('__wt_probe__')
    return localStorage
  }
  catch {
    return null
  }
}

const storage = getStorage()

function read(): AnyObj[] {
  if (!storage)
    return []
  try {
    const raw = storage.getItem(LOCAL_KEY)
    const list = raw
      ? JSON.parse(raw)
      : []
    return Array.isArray(list)
      ? list
      : []
  }
  catch {
    return []
  }
}

function write(list: AnyObj[]): boolean {
  if (!storage)
    return false
  try {
    storage.setItem(LOCAL_KEY, JSON.stringify(list))
    return true
  }
  catch {
    return false
  }
}

/** 本地化模式下把一批数据存进 localStorage */
export function pushLocal(payload: AnyObj, limit = DEFAULT_LIMIT): boolean {
  const list = read()
  list.push(payload)
  if (list.length > limit)
    list.splice(0, list.length - limit)
  return write(list)
}

export function readLocal(): AnyObj[] {
  return read()
}

export function countLocal(): number {
  return read().length
}

export function clearLocal(): void {
  if (storage)
    storage.removeItem(LOCAL_KEY)
}

/** 取出并移除前 n 条 */
export function shiftLocal(count: number): AnyObj[] {
  const list = read()
  const taken = list.slice(0, count)
  write(list.slice(count))
  return taken
}
