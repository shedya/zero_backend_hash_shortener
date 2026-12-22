<script setup lang="ts">
const route = useRoute()
const colorMode = useColorMode()

function toggleColorMode() {
  colorMode.preference = colorMode.value === 'dark' ? 'light' : 'dark'
}
</script>

<template>
  <header class="flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-3">
      <div
        class="size-10 rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center text-slate-950 font-extrabold text-xl shadow-sm"
      >
        #
      </div>
      <div>
        <h1 class="text-xl font-bold tracking-tight">纯静态算法短链</h1>
        <p class="text-xs text-slate-500 dark:text-slate-400">
          Nuxt 5 · Nuxt UI · 纯主机名拼接 · 零后端零额度
        </p>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <UButton
        to="/"
        size="sm"
        :color="route.path === '/' ? 'primary' : 'neutral'"
        :variant="route.path === '/' ? 'solid' : 'soft'"
        icon="i-lucide-link"
        label="短链生成"
      />
      <UButton
        to="/pwd"
        size="sm"
        :color="route.path.startsWith('/pwd') ? 'primary' : 'neutral'"
        :variant="route.path.startsWith('/pwd') ? 'solid' : 'soft'"
        icon="i-lucide-key-round"
        label="输入后缀打开 (/pwd)"
      />
      <UButton
        color="neutral"
        variant="ghost"
        size="sm"
        :icon="colorMode.value === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon'"
        aria-label="切换明暗主题"
        @click="toggleColorMode"
      />
    </div>
  </header>
</template>
