import { getLocalCount, getOptions, sendLocal, setLocalization, setSampling, traceCustomEvent } from 'virtual:web-tracing'
import './style.css'

const app = document.querySelector<HTMLDivElement>('#app')!

app.innerHTML = `
  <h1>vite-plugin-web-tracing 演示</h1>
  <p class="hint">打开控制台可以看到上报请求；点击按钮观察各类事件。</p>

  <section class="card">
    <h2>当前配置</h2>
    <pre id="config"></pre>
    <p>本地缓存事件数：<b id="local-count">0</b></p>
  </section>

  <section class="card">
    <h2>路由 / 页面</h2>
    <button id="push">history.pushState 切页</button>
    <button id="hash">修改 hash</button>
  </section>

  <section class="card">
    <h2>接口</h2>
    <button id="api-ok">正常请求 /api/ok</button>
    <button id="api-fail">异常请求 /api/boom</button>
    <button id="api-ignore">被过滤的请求 /mock/ignore</button>
  </section>

  <section class="card">
    <h2>错误</h2>
    <button id="err-sync">同步异常</button>
    <button id="err-reject">未处理的 Promise</button>
    <button id="err-console">console.error</button>
    <button id="err-img">资源加载失败</button>
    <button id="err-loop">连续错误（观察批量合并）</button>
  </section>

  <section class="card">
    <h2>点击埋点（data-warden-*）</h2>
    <button id="buy" data-warden-title="立即购买" data-warden-event-id="buy" data-warden-price="99">带埋点的按钮</button>
    <button id="plain">普通按钮（不采集点击）</button>
  </section>

  <section class="card">
    <h2>自定义事件 / 本地化 / 抽样</h2>
    <button id="custom">上报自定义事件</button>
    <button id="local-on">开启本地化</button>
    <button id="local-off">关闭本地化</button>
    <button id="local-send">sendLocal 手动发送</button>
    <button id="sample-0">抽样率设为 0</button>
    <button id="sample-1">抽样率设为 1</button>
  </section>
`

const configEl = document.querySelector<HTMLPreElement>('#config')!
const countEl = document.querySelector<HTMLElement>('#local-count')!

function refresh() {
  const current = getOptions()
  configEl.textContent = JSON.stringify(
    current
      ? {
          appId: current.appId,
          dsn: current.dsn,
          appName: current.appName,
          appVersion: current.appVersion,
          localization: current.localization,
          tracesSampleRate: current.tracesSampleRate,
          ext: current.ext,
        }
      : null,
    null,
    2,
  )
  countEl.textContent = String(getLocalCount())
}

refresh()

document.querySelector('#push')!.addEventListener('click', () => {
  history.pushState({}, '', `/detail/${Date.now()}`)
})

document.querySelector('#hash')!.addEventListener('click', () => {
  location.hash = `#section-${Date.now()}`
})

async function request(url: string, init?: RequestInit) {
  try {
    await fetch(url, init)
  }
  catch {}
  refresh()
}

document.querySelector('#api-ok')!.addEventListener('click', () => request('/api/ok', { method: 'GET' }))
document.querySelector('#api-fail')!.addEventListener('click', () => request('/api/boom', {
  method: 'POST',
  body: JSON.stringify({ id: 1 }),
}))
document.querySelector('#api-ignore')!.addEventListener('click', () => request('/mock/ignore'))

document.querySelector('#err-sync')!.addEventListener('click', () => {
  setTimeout(() => {
    throw new Error('演示：同步异常')
  })
})

document.querySelector('#err-reject')!.addEventListener('click', () => {
  Promise.reject(new Error('演示：未处理的 Promise'))
})

document.querySelector('#err-console')!.addEventListener('click', () => {
  console.error('演示：console.error 被采集')
})

document.querySelector('#err-img')!.addEventListener('click', () => {
  const img = new Image()
  img.src = `/not-exist-${Date.now()}.png`
})

document.querySelector('#err-loop')!.addEventListener('click', () => {
  const timer = setInterval(() => {
    console.error('演示：无限错误合并')
  }, 10)
  setTimeout(clearInterval, 300, timer)
  setTimeout(refresh, 2600)
})

document.querySelector('#buy')!.addEventListener('click', () => refresh())
document.querySelector('#plain')!.addEventListener('click', () => refresh())

document.querySelector('#custom')!.addEventListener('click', () => {
  traceCustomEvent({
    action: 'click-demo',
    from: 'playground',
    tabs: ['a', 'b'],
  })
})

document.querySelector('#local-on')!.addEventListener('click', () => {
  setLocalization(true)
  refresh()
})

document.querySelector('#local-off')!.addEventListener('click', () => {
  setLocalization(false)
  refresh()
})

document.querySelector('#local-send')!.addEventListener('click', () => {
  sendLocal()
  setTimeout(refresh, 300)
})

document.querySelector('#sample-0')!.addEventListener('click', () => {
  setSampling(0)
  refresh()
})

document.querySelector('#sample-1')!.addEventListener('click', () => {
  setSampling(1)
  refresh()
})
