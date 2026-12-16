export type AnyObj = Record<string, any>
export type Pattern = string | RegExp

export interface PvOptions {
  /** 是否采集路由跳转，默认 true */
  core?: boolean
}

export interface PerformanceOptions {
  /** 是否采集性能数据，默认 true */
  core?: boolean
  /** 是否采集首屏数据，默认 true */
  firstResource?: boolean
  /** 是否采集接口成功请求，默认 true */
  server?: boolean
  /** 资源性能事件最多采集多少条，默认 100，0 表示不限 */
  maxResource?: number
}

export interface ErrorOptions {
  /** 是否采集异常，默认 true */
  core?: boolean
  /** 是否采集失败请求，默认 true */
  server?: boolean
}

export interface InitOptions {
  /** 平台生成的 appid，用于标识项目（上报为 appCode） */
  appId: string
  /** 上报地址 */
  dsn: string
  /** 应用名称，默认取 appId */
  appName?: string
  /** 应用版本 */
  appVersion?: string
  /** 业务用户ID */
  userUuid?: string
  /** 调试模式，控制台打印 SDK 动作 */
  debug?: boolean
  /** 路由采集，默认 true */
  pv?: boolean | PvOptions
  /** 性能采集，默认 true */
  performance?: boolean | PerformanceOptions
  /** 异常采集，默认 true */
  error?: boolean | ErrorOptions
  /** 点击采集，默认 false（需要在元素上标记 data-warden-*） */
  click?: boolean
  /** 自定义全局附加参数，放在 baseInfo.ext 中 */
  ext?: AnyObj
  /** 抽样率 0-1，默认 1 */
  tracesSampleRate?: number
  /** 一批最多几条事件，默认 5 */
  cacheMaxLength?: number
  /** 攒批最长等待时间（毫秒），默认 5000 */
  cacheWaitingTime?: number
  /** 接口异常时队列最大缓存数，默认 200 */
  maxQueueLength?: number
  /** 上报接口恢复探测间隔（分钟），-1 表示不探测，默认 1 */
  checkRecoverInterval?: number
  /** 错误过滤 */
  ignoreErrors?: Pattern[]
  /** 请求过滤 */
  ignoreRequest?: Pattern[]
  /** 批量错误合并，默认 true */
  scopeError?: boolean
  /** 本地化：不自动发送，事件存本地由业务手动 sendLocal，默认 false */
  localization?: boolean
  /** 上报超时（毫秒），默认 5000 */
  timeout?: number
}

export interface ResolvedOptions extends Required<Omit<InitOptions, 'pv' | 'performance' | 'error' | 'click'>> {
  pv: Required<PvOptions>
  performance: Required<PerformanceOptions>
  error: Required<ErrorOptions>
  click: boolean
}

export type EventType
  = | 'pv'
    | 'pv-duration'
    | 'click'
    | 'error'
    | 'performance'
    | 'dwell'
    | 'custom'
    | 'intersection'

export interface EventItem extends AnyObj {
  eventType: EventType
  eventId?: string
  triggerPageUrl?: string
  triggerTime?: number
  sendTime?: number
}

export interface ReportPayload {
  baseInfo: AnyObj
  eventInfo: EventItem[]
}

export type Hook = (data: any) => any
