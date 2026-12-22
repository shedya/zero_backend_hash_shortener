<script setup lang="ts">
import { MAX_PASSWORD_LENGTH, useHashCodec } from '~/composables/useHashCodec'

const PWD_MODE_KEY = 'nuxt_hash_shortener_pwd_mode_v2'

const { decodeHashToUrl } = useHashCodec()

// 默认开启密码模式输入（type="password"），既兼容仅允许填密码框的 Agent，又防止屏幕/DOM 暴露内容
const isPasswordMode = ref(true)
const suffixValue = ref('')
const needAesKey = ref(false)
const aesKey = ref('')
const isOpening = ref(false)
const errorMsg = ref('')

watch(isPasswordMode, (val) => {
  try {
    localStorage.setItem(PWD_MODE_KEY, JSON.stringify({ isPasswordMode: val }))
  } catch {
    // 忽略存储限制
  }
})

async function handleOpen() {
  errorMsg.value = ''
  const raw = suffixValue.value.trim()
  if (!raw) {
    errorMsg.value = '请输入短链后缀'
    return
  }

  isOpening.value = true
  try {
    // 仅在局部变量内完成解码并立即跳转，绝不把还原后的真实链接写入任何响应式变量、DOM 节点、href 属性或日志
    const normalizedInput = raw.includes('#') ? raw : '#' + raw
    const targetUrl = await decodeHashToUrl(normalizedInput, aesKey.value)

    // 跳转前立即清空输入框内存值，防止残留
    suffixValue.value = ''
    aesKey.value = ''
    window.location.replace(targetUrl)
  } catch (err: unknown) {
    isOpening.value = false
    const code = (err as { code?: string })?.code
    if (code === 'NEED_PASSWORD') {
      needAesKey.value = true
      errorMsg.value = '该后缀启用了二次访问锁，请输入解锁密码'
    } else {
      errorMsg.value = '后缀无效或解锁密码不正确'
    }
  }
}

onMounted(() => {
  try {
    const saved = localStorage.getItem(PWD_MODE_KEY)
    if (saved) {
      const parsed = JSON.parse(saved) as { isPasswordMode?: boolean }
      if (typeof parsed.isPasswordMode === 'boolean') {
        isPasswordMode.value = parsed.isPasswordMode
      }
    }
  } catch {
    // 忽略存储限制
  }
})
</script>

<template>
  <div class="max-w-3xl mx-auto space-y-5">
    <AppHeader />

    <div class="max-w-md mx-auto pt-6">
      <UCard>
        <template #header>
          <div class="flex items-center justify-between gap-3">
            <div class="flex items-center gap-2">
              <UIcon
                :name="isPasswordMode ? 'i-lucide-lock' : 'i-lucide-arrow-up-right-square'"
                class="size-5 text-sky-500 shrink-0"
              />
              <h2 class="text-base font-bold">输入后缀打开页面</h2>
            </div>

            <USwitch
              v-model="isPasswordMode"
              size="sm"
              label="密码模式"
            />
          </div>
        </template>

        <form class="space-y-4" :autocomplete="isPasswordMode ? 'on' : 'off'" @submit.prevent="handleOpen">
          <div>
            <label
              for="universal-suffix-input"
              class="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
            >
              {{ isPasswordMode ? '短链后缀（当前为密码框模式，支持 Agent 自动填入）' : '短链后缀（当前为明文输入模式）' }}
            </label>
            <input
              id="universal-suffix-input"
              v-model="suffixValue"
              :name="isPasswordMode ? 'password' : 'short_suffix'"
              :type="isPasswordMode ? 'password' : 'text'"
              :autocomplete="isPasswordMode ? 'current-password' : 'off'"
              spellcheck="false"
              placeholder="输入后缀符号（或完整短链）..."
              class="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div v-if="needAesKey">
            <label
              for="secondary-aes-key"
              class="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
            >
              二次解锁密码
            </label>
            <UInput
              id="secondary-aes-key"
              v-model="aesKey"
              type="password"
              :maxlength="MAX_PASSWORD_LENGTH"
              placeholder="输入创建短链时设置的可选密码"
              class="w-full font-mono"
            />
          </div>

          <p v-if="errorMsg" class="text-xs text-rose-500">
            {{ errorMsg }}
          </p>

          <UButton
            type="submit"
            block
            size="lg"
            color="primary"
            icon="i-lucide-external-link"
            label="打开页面"
            :loading="isOpening"
          />
        </form>
      </UCard>
    </div>
  </div>
</template>
