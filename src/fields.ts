/**
 * web-tracing 上报字段字典
 *
 * 字段口径完全对齐 @web-tracing/core 2.1.x 源码与官方文档：
 * baseInfo（每批上报都会带）+ eventInfo（按事件类型区分）。
 * 这里只描述字段，不包含取值逻辑，取值由 SDK 运行时填充。
 */

export type FieldType = 'string' | 'number' | 'boolean' | 'object'

export interface FieldDef {
  /** 字段名 */
  name: string
  /** 字段类型 */
  type: FieldType
  /** 字段说明 */
  desc: string
  /** 是否可能缺省（未采集到 / 浏览器不支持） */
  optional?: boolean
}

export interface EnumDef {
  value: string
  desc: string
}

/** 事件类型枚举 - eventType */
export const EVENT_TYPES: EnumDef[] = [
  { value: 'pv', desc: '路由跳转' },
  { value: 'pv-duration', desc: '上一个页面停留时长' },
  { value: 'click', desc: '元素点击' },
  { value: 'error', desc: '异常（代码/资源/Promise/console.error/接口失败）' },
  { value: 'performance', desc: '性能（首屏/资源/接口成功）' },
  { value: 'dwell', desc: '页面卸载' },
  { value: 'custom', desc: '手动埋点' },
  { value: 'intersection', desc: '元素曝光' },
]

/** 事件ID枚举 - eventId */
export const EVENT_IDS: EnumDef[] = [
  { value: 'page', desc: '首屏性能事件' },
  { value: 'resource', desc: '资源加载事件' },
  { value: 'server', desc: '接口请求事件' },
  { value: 'code', desc: 'JS 代码异常' },
  { value: 'reject', desc: 'Promise 未捕获异常' },
  { value: 'console.error', desc: 'console.error 异常' },
  { value: '<pageId>', desc: 'pv / pv-duration 事件固定为 pageId' },
  { value: '<tagName>', desc: 'HTML 元素资源错误时取元素名，如 script、link' },
]

/** baseInfo 字段 */
export const BASE_INFO_FIELDS: FieldDef[] = [
  { name: 'clientHeight', type: 'number', desc: '网页可见区高度' },
  { name: 'clientWidth', type: 'number', desc: '网页可见区宽度' },
  { name: 'colorDepth', type: 'number', desc: '屏幕调色板比特深度' },
  { name: 'pixelDepth', type: 'number', desc: '屏幕颜色分辨率' },
  { name: 'deviceId', type: 'string', desc: '设备ID，SDK 写入 cookie 持久化' },
  { name: 'screenWidth', type: 'number', desc: '屏幕宽度' },
  { name: 'screenHeight', type: 'number', desc: '屏幕高度' },
  { name: 'vendor', type: 'string', desc: '浏览器厂商，如 Google Inc.' },
  { name: 'platform', type: 'string', desc: '浏览器平台，如 MacIntel' },
  { name: 'userUuid', type: 'string', desc: '业务用户ID，由 setUserUuid 写入' },
  { name: 'sdkUserUuid', type: 'string', desc: 'SDK 按浏览器指纹生成的用户ID' },
  { name: 'ext', type: 'object', desc: '自定义全局附加参数，本插件把构建信息写在这里' },
  { name: 'appName', type: 'string', desc: '应用名称' },
  { name: 'appCode', type: 'string', desc: '应用编码，用于平台侧区分应用' },
  { name: 'pageId', type: 'string', desc: '页面实例ID，SDK 加载时生成，整页生命周期不变' },
  { name: 'sessionId', type: 'string', desc: '会话ID，浏览器端的会话标识' },
  { name: 'sdkVersion', type: 'string', desc: 'SDK 版本号' },
  { name: 'ip', type: 'string', desc: '用户公网IP，异步获取，可能为空', optional: true },
  { name: 'sendTime', type: 'number', desc: '本批次上报的发送时间（毫秒时间戳）' },
]

/** eventInfo 公共字段，所有事件都会带 */
export const COMMON_EVENT_FIELDS: FieldDef[] = [
  { name: 'eventType', type: 'string', desc: '事件类型，取值见 eventTypes' },
  { name: 'eventId', type: 'string', desc: '事件ID，取值见 eventIds' },
  { name: 'triggerPageUrl', type: 'string', desc: '事件触发时的页面URL' },
  { name: 'triggerTime', type: 'number', desc: '事件发生时间（毫秒时间戳）' },
  { name: 'sendTime', type: 'number', desc: '事件发送时间（毫秒时间戳）' },
]

/** 按事件分类的 eventInfo 字段 */
export const EVENT_FIELDS: Record<string, FieldDef[]> = {
  pv: [
    { name: 'referer', type: 'string', desc: '上级页面URL' },
    { name: 'title', type: 'string', desc: '页面标题' },
    { name: 'action', type: 'string', desc: '页面加载来源：navigate / reload / back_forward / reserved' },
    { name: 'params', type: 'object', desc: 'tracePageView 手动传入的参数', optional: true },
  ],
  'pv-duration': [
    { name: 'durationTime', type: 'number', desc: '上一个页面的停留时长（毫秒）' },
    { name: 'referer', type: 'string', desc: '上级页面URL' },
    { name: 'title', type: 'string', desc: '页面标题' },
    { name: 'action', type: 'string', desc: '页面加载来源：navigate / reload / back_forward / reserved' },
  ],
  click: [
    { name: 'title', type: 'string', desc: '事件名，取 data-warden-title 或原生 title' },
    { name: 'x', type: 'number', desc: '被点击元素与屏幕左边的距离' },
    { name: 'y', type: 'number', desc: '被点击元素与屏幕上边的距离' },
    { name: 'params', type: 'object', desc: 'data-warden-* 属性收集到的参数' },
    { name: 'elementPath', type: 'string', desc: '被点击元素层级，如 div>div>button' },
  ],
  error: [
    { name: 'errMessage', type: 'string', desc: '错误信息' },
    { name: 'errStack', type: 'string', desc: '完整错误堆栈', optional: true },
    { name: 'line', type: 'number', desc: '错误发生行号', optional: true },
    { name: 'col', type: 'number', desc: '错误发生列号', optional: true },
    { name: 'recordscreen', type: 'string', desc: '错误发生前的录屏数据（压缩字符串）', optional: true },
    { name: 'params', type: 'object', desc: 'traceError 手动传入的参数', optional: true },
    { name: 'batchError', type: 'boolean', desc: '是否为批量错误（scopeError 开启时）', optional: true },
    { name: 'batchErrorLength', type: 'number', desc: '批量错误的个数', optional: true },
    { name: 'batchErrorLastHappenTime', type: 'number', desc: '批量错误中最后一次发生时间', optional: true },
  ],
  http: [
    { name: 'requestUrl', type: 'string', desc: '请求地址' },
    { name: 'requestMethod', type: 'string', desc: '请求方式，如 get、post' },
    { name: 'requestType', type: 'string', desc: '请求类型：xhr / fetch' },
    { name: 'responseStatus', type: 'number', desc: 'HTTP 状态码' },
    { name: 'duration', type: 'number', desc: '请求耗时（毫秒），成功时才有' },
    { name: 'params', type: 'object', desc: '请求参数（GET 取 query，POST 取 body）' },
    { name: 'errMessage', type: 'string', desc: '请求失败时的错误信息', optional: true },
    { name: 'recordscreen', type: 'string', desc: '请求失败时的录屏数据', optional: true },
  ],
  'performance-page': [
    { name: 'fmp', type: 'number', desc: '首屏时间' },
    { name: 'tti', type: 'number', desc: '首次可交互时间' },
    { name: 'ready', type: 'number', desc: 'HTML 加载完成时间' },
    { name: 'loadon', type: 'number', desc: '页面完全加载时间' },
    { name: 'firstbyte', type: 'number', desc: '首包时间' },
    { name: 'appcache', type: 'number', desc: 'DNS 缓存时间' },
    { name: 'dns', type: 'number', desc: 'DNS 查询耗时', optional: true },
    { name: 'tcp', type: 'number', desc: 'TCP 连接耗时' },
    { name: 'ttfb', type: 'number', desc: '请求响应耗时' },
    { name: 'trans', type: 'number', desc: '内容传输耗时' },
    { name: 'dom', type: 'number', desc: 'DOM 解析耗时' },
    { name: 'res', type: 'number', desc: '同步资源加载耗时' },
    { name: 'ssllink', type: 'number', desc: 'SSL 安全连接耗时' },
    { name: 'redirect', type: 'number', desc: '重定向时间', optional: true },
    { name: 'unloadTime', type: 'number', desc: '上一个页面的卸载耗时', optional: true },
  ],
  'performance-resource': [
    { name: 'requestUrl', type: 'string', desc: '资源地址' },
    { name: 'initiatorType', type: 'string', desc: '资源请求方式，如 script、link、img' },
    { name: 'transferSize', type: 'number', desc: '传输的数据包大小', optional: true },
    { name: 'encodedBodySize', type: 'number', desc: '压缩后大小', optional: true },
    { name: 'decodedBodySize', type: 'number', desc: '解压后大小', optional: true },
    { name: 'duration', type: 'number', desc: '加载耗时（毫秒）' },
    { name: 'redirectStart', type: 'number', desc: '重定向开始时间', optional: true },
    { name: 'redirectEnd', type: 'number', desc: '重定向结束时间', optional: true },
    { name: 'startTime', type: 'number', desc: '开始时间', optional: true },
    { name: 'fetchStart', type: 'number', desc: '开始发起请求时间', optional: true },
    { name: 'domainLookupStart', type: 'number', desc: 'DNS 开始解析时间', optional: true },
    { name: 'domainLookupEnd', type: 'number', desc: 'DNS 解析结束时间', optional: true },
    { name: 'connectStart', type: 'number', desc: '开始建立连接时间', optional: true },
    { name: 'connectEnd', type: 'number', desc: '连接建立完成时间', optional: true },
    { name: 'requestStart', type: 'number', desc: '开始发送数据包时间', optional: true },
    { name: 'responseStart', type: 'number', desc: '开始接收数据包时间', optional: true },
    { name: 'responseEnd', type: 'number', desc: '数据包接收完成时间', optional: true },
    { name: 'workerStart', type: 'number', desc: 'Service Worker 启动时间', optional: true },
    { name: 'responseStatus', type: 'string', desc: 'MutationObserver 降级采集且加载失败时为 error', optional: true },
  ],
  intersection: [
    { name: 'target', type: 'object', desc: '被监听元素（无效参数，仅占位）' },
    { name: 'threshold', type: 'number', desc: '曝光阈值，默认 0.5' },
    { name: 'observeTime', type: 'number', desc: '开始监听的时间' },
    { name: 'showTime', type: 'number', desc: '元素开始曝光的时间' },
    { name: 'showEndTime', type: 'number', desc: '元素结束曝光的时间' },
    { name: 'params', type: 'object', desc: '监听时传入的附加参数' },
  ],
  dwell: [
    { name: 'referer', type: 'string', desc: '上级页面URL' },
    { name: 'entryTime', type: 'number', desc: '页面加载完成时间' },
    { name: 'millisecond', type: 'number', desc: '页面停留时长（毫秒）' },
    { name: 'operateAction', type: 'string', desc: '页面加载来源：navigate / reload / back_forward / reserved' },
  ],
  custom: [
    { name: 'params', type: 'object', desc: 'traceCustomEvent 透传的自定义字段（原样上报）' },
  ],
}
