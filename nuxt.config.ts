// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  // 纯前端静态站点（# 锚点仅在客户端浏览器解析，无需 SSR）
  ssr: false,

  modules: ['@nuxt/ui'],

  css: ['~/assets/css/main.css'],

  // 关闭 @nuxt/fonts 远程字体拉取，保持 100% 零第三方请求与离线构建兼容
  ui: {
    fonts: false
  },

  // 将用到的 Lucide 图标直接打包进前端静态产物，运行时不请求外部图标 API
  icon: {
    clientBundle: {
      scan: true
    }
  },

  colorMode: {
    preference: 'dark',
    fallback: 'dark'
  },

  app: {
    head: {
      title: '纯静态算法短链 · Zero-Backend Hash Shortener',
      htmlAttrs: { lang: 'zh-CN' },
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        {
          name: 'description',
          content: '基于 Nuxt 5 + Nuxt UI + Cloudflare Workers Static Assets 的零后端高密度符号短链工具'
        }
      ],
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }]
    }
  },

  // 关键：禁止 Nitro 在 Cloudflare CI 中自动生成带 main: "index.mjs" 的 wrangler.json
  // 确保完全走根目录 wrangler.jsonc 的纯静态 Workers Static Assets（0 额度消耗）
  nitro: {
    cloudflare: {
      deployConfig: false
    }
  },

  compatibilityDate: '2026-12-22'
})
