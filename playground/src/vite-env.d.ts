/// <reference types="vite/client" />

// 插件注入的虚拟模块，运行时导出 client 端全部 API
declare module 'virtual:web-tracing' {
  export * from '../src/client'
}
