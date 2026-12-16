import process from 'node:process'
import { defineConfig } from 'vite'
import webTracingPlugin from '../src/index'

export default defineConfig({
  plugins: [
    webTracingPlugin({
      // 平台生成的 appid，决定数据归属哪个项目
      appId: 'pg-demo-0001',
      // 上报地址，平台有默认值，这里显式写便于本地观察请求
      dsn: process.env.DEMO_DSN ?? 'https://example.com/api/track/web',
      appName: '监控插件演示',
      // 本地化：打开后可手动 sendLocal 才发送，省带宽
      localization: false,
      // 抽样率
      tracesSampleRate: 1,
      // 采集带 data-warden-* 标记的点击
      click: true,
      // 过滤：错误与请求
      ignoreErrors: ['ResizeObserver loop', /Script error/],
      ignoreRequest: ['/health', /\/mock\/ignore/],
      debug: true,
    }),
  ],
})
