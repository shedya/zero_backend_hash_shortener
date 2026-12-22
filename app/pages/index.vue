<script setup lang="ts">
import {
  DEMO_LONG_URL,
  MAX_LONG_URL_LENGTH,
  MAX_PASSWORD_LENGTH,
  buildShortOrigin,
  computeMaxPrefixLength,
  extractHostSlugFromUrl,
  getDetectedDomainInfo,
  normalizePrefixInput,
  resolveEffectiveSeparator,
  sanitizeSubdomainPrefix,
  useHashCodec,
  type CharsetMode,
  type PrefixSeparator
} from '~/composables/useHashCodec'

const STORAGE_KEY = 'nuxt_hash_shortener_state_v2'

interface PersistedState {
  rememberState: boolean
  activeTab: 'gen' | 'dec'
  longUrl: string
  subPrefix: string
  autoExtractHost: boolean
  autoDotToHyphen: boolean
  separatorMode: PrefixSeparator
  lockPassword: string
  charsetMode: CharsetMode
  decodeInput: string
  decodePassword: string
}

const toast = useToast()
const { encodeUrlToHash, decodeHashToUrl } = useHashCodec()

const activeTab = ref<'gen' | 'dec'>('gen')
const isRedirectMode = ref(false)
const isSimulationRedirect = ref(false)

// 用户填写与选择状态（均支持本地持久化记忆）
const rememberState = ref(true)
const longUrl = ref(DEMO_LONG_URL)
const subPrefix = ref('')
const autoExtractHost = ref(true)
const autoDotToHyphen = ref(true)
const separatorMode = ref<PrefixSeparator>('auto')
const lockPassword = ref('')
const charsetMode = ref<CharsetMode>('unicode')

// 反向解码面板状态
const decodeInput = ref('')
const decodePassword = ref('')
const decodedOutput = ref('')
const decodeError = ref('')

let isRestoring = true

const separatorOptions = [
  { label: '自动连接符（子域名用 _ / 根域名用 .）', value: 'auto' },
  { label: '下划线 _（同级泛解析，如 prefix_sub.btw.cx）', value: '_' },
  { label: '连字符 -（同级高兼容，如 prefix-sub.btw.cx）', value: '-' },
  { label: '点号 .（下级子域名，仅根域名可用）', value: '.' }
]

const autoConvertModeOptions = [
  { label: '自动提取原链接主机名并转 -（如 app-paseo-sh）', value: 'extract_and_hyphen' },
  { label: '仅在前缀框输入/粘贴域名时把 . 转成 -', value: 'hyphen_only' },
  { label: '关闭自动转换（手动填写固定前缀）', value: 'manual' }
]

const autoConvertMode = computed<'extract_and_hyphen' | 'hyphen_only' | 'manual'>({
  get() {
    if (autoExtractHost.value) return 'extract_and_hyphen'
    if (autoDotToHyphen.value) return 'hyphen_only'
    return 'manual'
  },
  set(val) {
    if (val === 'extract_and_hyphen') {
      autoExtractHost.value = true
      autoDotToHyphen.value = true
      syncPrefixFromLongUrl()
    } else if (val === 'hyphen_only') {
      autoExtractHost.value = false
      autoDotToHyphen.value = true
      subPrefix.value = normalizePrefixInput(subPrefix.value, maxPrefixLen.value, true)
    } else {
      autoExtractHost.value = false
      autoDotToHyphen.value = false
    }
  }
})

// 当前基础主机名检测（仅取 hostname，剥离已有前缀与页面路径）
const domainInfo = ref(getDetectedDomainInfo())

const effectiveSep = computed(() =>
  resolveEffectiveSeparator(domainInfo.value, separatorMode.value)
)

const maxPrefixLen = computed(() =>
  computeMaxPrefixLength(domainInfo.value, effectiveSep.value)
)

const cleanPrefix = computed(() =>
  sanitizeSubdomainPrefix(subPrefix.value, maxPrefixLen.value, autoDotToHyphen.value)
)

const longUrlInputLen = computed(() => Array.from(longUrl.value.trim()).length)

// 严格只使用 协议 + [前缀_基础主机名] + /#，绝不拼接当前路由路径或完整链接
const targetOrigin = computed(() =>
  buildShortOrigin(domainInfo.value, cleanPrefix.value, effectiveSep.value)
)

const assembledPrefix = computed(() => `${targetOrigin.value}/#`)

const agentPwdPageUrl = computed(() => `${targetOrigin.value}/pwd`)

const domainSuffixAddon = computed(() => {
  const info = domainInfo.value
  const hostWithPort = `${info.baseHostname}${info.portSuffix}`
  return cleanPrefix.value
    ? `${effectiveSep.value}${hostWithPort}/#`
    : `${hostWithPort}/#`
})

function cycleSeparator() {
  const order: PrefixSeparator[] = ['auto', '_', '-', '.']
  const idx = order.indexOf(separatorMode.value)
  separatorMode.value = order[(idx + 1) % order.length]!
}

function persistState() {
  if (isRestoring || isRedirectMode.value) return
  try {
    if (!rememberState.value) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ rememberState: false }))
      return
    }
    const payload: PersistedState = {
      rememberState: true,
      activeTab: activeTab.value,
      longUrl: longUrl.value,
      subPrefix: subPrefix.value,
      autoExtractHost: autoExtractHost.value,
      autoDotToHyphen: autoDotToHyphen.value,
      separatorMode: separatorMode.value,
      lockPassword: lockPassword.value,
      charsetMode: charsetMode.value,
      decodeInput: decodeInput.value,
      decodePassword: decodePassword.value
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // 忽略隐私模式限制
  }
}

function clearSavedMemory() {
  try {
    localStorage.removeItem(STORAGE_KEY)
    localStorage.removeItem('hash_shortener_sub_prefix')
  } catch {
    // 忽略存储限制
  }
  activeTab.value = 'gen'
  autoExtractHost.value = true
  autoDotToHyphen.value = true
  separatorMode.value = 'auto'
  charsetMode.value = 'unicode'
  lockPassword.value = ''
  decodeInput.value = ''
  decodePassword.value = ''
  decodedOutput.value = ''
  longUrl.value = DEMO_LONG_URL
  syncPrefixFromLongUrl()
  persistState()
  toast.add({ title: '已重置默认设置并清空本地记忆', color: 'neutral', icon: 'i-lucide-rotate-ccw' })
}

// 编码结果状态
const latestHash = ref('')
const algoBadgeText = ref('自动优选算法')
const origCharCount = ref(0)
const hashCharCount = ref(0)
const roundtripOk = ref(true)
const encodeError = ref('')
let encodeSeq = 0

const fullShortUrl = computed(() =>
  latestHash.value ? `${assembledPrefix.value}${latestHash.value}` : ''
)

const fullCharCount = computed(() => Array.from(fullShortUrl.value).length)

const savedPercent = computed(() => {
  if (!origCharCount.value || !hashCharCount.value) return 0
  return Number((((origCharCount.value - hashCharCount.value) / origCharCount.value) * 100).toFixed(1))
})

// 跳转 / 解锁视图状态
const redirectTitle = ref('正在本地解码跳转...')
const redirectDesc = ref('密钥与参数仅在当前浏览器内存解析，不会发送至任何服务器')
const needUnlockPassword = ref(false)
const unlockPassword = ref('')
const redirectTargetUrl = ref('')
const activeHashToResolve = ref('')

function syncPrefixFromLongUrl() {
  if (!autoExtractHost.value) return
  subPrefix.value = extractHostSlugFromUrl(
    longUrl.value,
    maxPrefixLen.value,
    autoDotToHyphen.value
  )
}

async function refreshEncode() {
  const seq = ++encodeSeq
  encodeError.value = ''
  const raw = longUrl.value.trim()
  if (!raw) {
    latestHash.value = ''
    origCharCount.value = 0
    hashCharCount.value = 0
    roundtripOk.value = false
    return
  }

  try {
    const res = await encodeUrlToHash(raw, lockPassword.value, charsetMode.value)
    if (seq !== encodeSeq || !res) return

    latestHash.value = res.hash
    origCharCount.value = Array.from(res.normalizedUrl).length
    hashCharCount.value = Array.from(res.hash).length
    algoBadgeText.value = `${res.codecName} · ${charsetMode.value === 'unicode' ? 'Base32768' : 'Base64URL'}`

    const check = await decodeHashToUrl(res.hash, lockPassword.value)
    if (seq !== encodeSeq) return
    roundtripOk.value = check === res.normalizedUrl
  } catch (err: unknown) {
    if (seq !== encodeSeq) return
    latestHash.value = ''
    roundtripOk.value = false
    encodeError.value = err instanceof Error ? err.message : '编码失败'
  }
}

watch(longUrl, () => {
  if (!isRestoring) {
    syncPrefixFromLongUrl()
  }
  refreshEncode()
  persistState()
})

watch([lockPassword, charsetMode], () => {
  refreshEncode()
  persistState()
})

watch([subPrefix, maxPrefixLen, autoDotToHyphen], ([val, limit, dotToDash]) => {
  const normalized = normalizePrefixInput(val, limit, dotToDash)
  if (val !== normalized) {
    subPrefix.value = normalized
    return
  }
  persistState()
})

watch(
  [rememberState, activeTab, autoExtractHost, separatorMode, decodeInput, decodePassword],
  () => {
    persistState()
  }
)

function onManualPrefixInput() {
  if (autoExtractHost.value) {
    autoExtractHost.value = false
  }
}

function handlePrefixBlur() {
  subPrefix.value = sanitizeSubdomainPrefix(
    subPrefix.value,
    maxPrefixLen.value,
    autoDotToHyphen.value
  )
}

async function copyToClipboard(text: string, label: string) {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title: label, color: 'success', icon: 'i-lucide-check' })
  } catch {
    toast.add({ title: '复制失败，请手动选中复制', color: 'warning', icon: 'i-lucide-alert-circle' })
  }
}

async function openRedirectFlow(hashStr: string, simulation: boolean) {
  activeHashToResolve.value = hashStr
  isSimulationRedirect.value = simulation
  isRedirectMode.value = true
  needUnlockPassword.value = false
  redirectTargetUrl.value = ''
  redirectTitle.value = '正在本地解码...'
  redirectDesc.value = '所有密码与参数均在浏览器本地还原，零服务器通信'

  try {
    const url = await decodeHashToUrl(hashStr, unlockPassword.value)

    if (simulation) {
      redirectTargetUrl.value = 'simulated'
      redirectTitle.value = '模拟访问解码成功（预览模式未自动跳出）'
      redirectDesc.value = '部署后打开此短链不会在页面 DOM 暴露目标链接，直接执行无痕跳转。'
    } else {
      redirectTitle.value = '正在跳转...'
      redirectDesc.value = ''
      window.location.replace(url)
    }
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code
    if (code === 'NEED_PASSWORD') {
      needUnlockPassword.value = true
      redirectTitle.value = '此短链受密码保护'
      redirectDesc.value = '请输入访问密码在浏览器本地完成 AES-256 解密并跳转'
    } else {
      redirectTitle.value = '无法还原该短链'
      redirectDesc.value = err instanceof Error ? err.message : '短链格式有误'
      if (unlockPassword.value) {
        needUnlockPassword.value = true
      }
    }
  }
}

function exitRedirectView() {
  if (typeof window !== 'undefined' && window.location.hash.length > 1) {
    try {
      history.replaceState(null, '', window.location.pathname + window.location.search)
    } catch {
      window.location.hash = ''
    }
  }
  unlockPassword.value = ''
  isRedirectMode.value = false
}

async function runReverseDecode() {
  decodeError.value = ''
  decodedOutput.value = ''
  try {
    decodedOutput.value = await decodeHashToUrl(decodeInput.value, decodePassword.value)
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code
    decodeError.value =
      code === 'NEED_PASSWORD'
        ? '该链接已加密，请在上方输入解密密码'
        : err instanceof Error
          ? err.message
          : '解码失败'
  }
}

onMounted(async () => {
  domainInfo.value = getDetectedDomainInfo()

  let hasRestoredRecord = false
  try {
    const rawSaved = localStorage.getItem(STORAGE_KEY)
    if (rawSaved) {
      const parsed = JSON.parse(rawSaved) as Partial<PersistedState>
      if (parsed.rememberState === false) {
        rememberState.value = false
      } else {
        hasRestoredRecord = true
        rememberState.value = true
        if (parsed.activeTab === 'gen' || parsed.activeTab === 'dec') {
          activeTab.value = parsed.activeTab
        }
        if (typeof parsed.autoExtractHost === 'boolean') {
          autoExtractHost.value = parsed.autoExtractHost
        }
        if (typeof parsed.autoDotToHyphen === 'boolean') {
          autoDotToHyphen.value = parsed.autoDotToHyphen
        }
        if (
          parsed.separatorMode === 'auto' ||
          parsed.separatorMode === '_' ||
          parsed.separatorMode === '-' ||
          parsed.separatorMode === '.'
        ) {
          separatorMode.value = parsed.separatorMode
        }
        if (parsed.charsetMode === 'unicode' || parsed.charsetMode === 'ascii') {
          charsetMode.value = parsed.charsetMode
        }
        if (typeof parsed.longUrl === 'string') {
          longUrl.value = parsed.longUrl
        }
        if (typeof parsed.subPrefix === 'string') {
          subPrefix.value = sanitizeSubdomainPrefix(
            parsed.subPrefix,
            maxPrefixLen.value,
            autoDotToHyphen.value
          )
        }
        if (typeof parsed.lockPassword === 'string') {
          lockPassword.value = parsed.lockPassword
        }
        if (typeof parsed.decodeInput === 'string') {
          decodeInput.value = parsed.decodeInput
        }
        if (typeof parsed.decodePassword === 'string') {
          decodePassword.value = parsed.decodePassword
        }
      }
    }
  } catch {
    // 忽略损坏的本地缓存
  }

  if (!hasRestoredRecord) {
    syncPrefixFromLongUrl()
  }

  await nextTick()
  isRestoring = false

  if (window.location.hash && window.location.hash.length > 1) {
    openRedirectFlow(window.location.hash.slice(1), false)
  } else {
    await refreshEncode()
    persistState()
  }

  window.addEventListener('hashchange', () => {
    if (window.location.hash && window.location.hash.length > 1) {
      unlockPassword.value = ''
      openRedirectFlow(window.location.hash.slice(1), false)
    }
  })
})
</script>

<template>
  <div>
    <!-- 访客打开带 #hash 短链时的跳转 / 解锁界面 -->
    <div v-if="isRedirectMode" class="max-w-lg mx-auto mt-10">
      <UCard>
        <template #header>
          <div class="flex items-center gap-2.5">
            <UIcon name="i-lucide-shield-check" class="size-5 text-sky-500 shrink-0" />
            <h1 class="text-lg font-bold">{{ redirectTitle }}</h1>
          </div>
        </template>

        <p class="text-sm text-slate-500 dark:text-slate-400 mb-4 break-all">
          {{ redirectDesc }}
        </p>

        <div v-if="needUnlockPassword" class="space-y-3 mb-4">
          <UFormField label="访问密码">
            <UInput
              v-model="unlockPassword"
              type="password"
              :maxlength="MAX_PASSWORD_LENGTH"
              placeholder="请输入创建短链时设置的密码"
              icon="i-lucide-lock"
              class="w-full"
              @keydown.enter="openRedirectFlow(activeHashToResolve, isSimulationRedirect)"
            />
          </UFormField>
          <UButton
            block
            color="primary"
            icon="i-lucide-unlock"
            label="本地解密并跳转"
            @click="openRedirectFlow(activeHashToResolve, isSimulationRedirect)"
          />
        </div>

        <div
          v-if="redirectTargetUrl && isSimulationRedirect"
          class="rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 mb-4"
        >
          <div class="text-xs text-slate-500">已通过本地解码校验（正式访问时不向页面暴露明文地址，直接跳转）</div>
        </div>

        <template #footer>
          <div class="flex flex-wrap items-center justify-end gap-2">

            <UButton
              color="neutral"
              variant="ghost"
              icon="i-lucide-arrow-left"
              label="返回生成器"
              @click="exitRedirectView"
            />
          </div>
        </template>
      </UCard>
    </div>

    <!-- 主界面：生成器 & 反向解码器 -->
    <div v-else class="max-w-3xl mx-auto space-y-5">
      <AppHeader />

      <div class="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <UButton
          :color="activeTab === 'gen' ? 'primary' : 'neutral'"
          :variant="activeTab === 'gen' ? 'solid' : 'ghost'"
          icon="i-lucide-sparkles"
          label="生成 # 短链"
          class="justify-center"
          @click="activeTab = 'gen'"
        />
        <UButton
          :color="activeTab === 'dec' ? 'primary' : 'neutral'"
          :variant="activeTab === 'dec' ? 'solid' : 'ghost'"
          icon="i-lucide-search-code"
          label="反向解码校验"
          class="justify-center"
          @click="activeTab = 'dec'"
        />
      </div>

      <!-- 面板 1：生成短链 -->
      <template v-if="activeTab === 'gen'">
        <UCard>
          <div class="space-y-4">
            <UFormField label="待缩短长链接（含密码 / Token 也不会上传服务器）">
              <template #hint>
                <div class="flex items-center gap-2.5">
                  <span class="text-xs text-slate-500 font-mono">
                    {{ longUrlInputLen }} / {{ MAX_LONG_URL_LENGTH }}
                  </span>
                  <UButton
                    size="xs"
                    color="primary"
                    variant="link"
                    label="填入含密码示例"
                    @click="longUrl = DEMO_LONG_URL"
                  />
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="link"
                    label="清空"
                    @click="longUrl = ''; lockPassword = ''"
                  />
                </div>
              </template>
              <UTextarea
                v-model="longUrl"
                :rows="3"
                :maxlength="MAX_LONG_URL_LENGTH"
                placeholder="粘贴 http:// 或 https:// 开头的带密码长链接..."
                class="w-full font-mono text-sm"
              />
            </UFormField>

            <!-- 选择器：是否自动提取主机名并转 -、以及连接符模式 -->
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <UFormField
                label="主机名前缀自动转换"
                help="仅提取纯 hostname（不含路径与账号密码），把 . 转为 -"
              >
                <USelect
                  v-model="autoConvertMode"
                  :items="autoConvertModeOptions"
                  value-key="value"
                  class="w-full"
                />
              </UFormField>

              <UFormField
                label="前缀与基础主机名连接符"
                :help="`检测基础主机名: ${domainInfo.baseHostname}`"
              >
                <USelect
                  v-model="separatorMode"
                  :items="separatorOptions"
                  value-key="value"
                  class="w-full"
                />
              </UFormField>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <UFormField
                label="域名前缀（纯主机名拼接）"
                :help="`长度 ${cleanPrefix.length}/${maxPrefixLen} 字符（符合 DNS 单级 63 字符上限）`"
              >
                <UFieldGroup class="w-full">
                  <UBadge color="neutral" variant="subtle" size="lg" class="font-mono shrink-0">
                    {{ domainInfo.protocol }}//
                  </UBadge>
                  <UInput
                    v-model="subPrefix"
                    :maxlength="maxPrefixLen"
                    placeholder="如 app-paseo-sh（可留空）"
                    class="flex-1 min-w-[68px] font-mono"
                    @input="onManualPrefixInput"
                    @blur="handlePrefixBlur"
                  />
                  <UButton
                    color="neutral"
                    variant="subtle"
                    size="md"
                    class="font-mono max-w-[50%] truncate shrink-0"
                    :title="`点击快速切换连接符（当前: ${effectiveSep}）\n完整前缀: ${assembledPrefix}`"
                    @click="cycleSeparator"
                  >
                    {{ domainSuffixAddon }}
                  </UButton>
                </UFieldGroup>
              </UFormField>

              <UFormField
                label="可选访问密码（本地 AES-256-GCM）"
                :help="`上限 ${MAX_PASSWORD_LENGTH} 字符，留空则无需二次输密码`"
              >
                <UInput
                  v-model="lockPassword"
                  type="password"
                  :maxlength="MAX_PASSWORD_LENGTH"
                  icon="i-lucide-key-round"
                  placeholder="留空则不额外加锁"
                  class="w-full font-mono"
                />
              </UFormField>
            </div>

            <UFormField label="编码字符集模式">
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  class="text-left rounded-xl border p-3 transition"
                  :class="
                    charsetMode === 'unicode'
                      ? 'border-sky-500 bg-sky-500/10'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-400'
                  "
                  @click="charsetMode = 'unicode'"
                >
                  <div class="text-sm font-semibold">高密度符号 (Base32768)</div>
                  <div class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    15 bit/字符，200+ 位带密码链接可压至约 85~95 个符号
                  </div>
                </button>

                <button
                  type="button"
                  class="text-left rounded-xl border p-3 transition"
                  :class="
                    charsetMode === 'ascii'
                      ? 'border-sky-500 bg-sky-500/10'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-400'
                  "
                  @click="charsetMode = 'ascii'"
                >
                  <div class="text-sm font-semibold">纯 ASCII 安全码 (Base64URL)</div>
                  <div class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    纯英文数字与 -_，适合不支持 Unicode 字符的密码框
                  </div>
                </button>
              </div>
            </UFormField>

            <div class="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <USwitch
                v-model="rememberState"
                label="记住上次填写的内容和选择的选项"
                description="保存在当前浏览器 localStorage，刷新或下次打开自动恢复"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="soft"
                icon="i-lucide-rotate-ccw"
                label="重置并清空记忆"
                @click="clearSavedMemory"
              />
            </div>
          </div>
        </UCard>

        <UCard>
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-sm font-semibold">生成结果</span>
              <UBadge color="primary" variant="soft" size="sm">{{ algoBadgeText }}</UBadge>
            </div>
          </template>

          <div class="rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
            <div class="font-mono text-sm text-sky-600 dark:text-sky-400 break-all select-all min-h-[24px]">
              {{ encodeError || fullShortUrl || '请在上方输入长链接...' }}
            </div>

            <div
              v-if="latestHash"
              class="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400"
            >
              <span>
                原链接 {{ origCharCount }} 字符 → # 后缀 {{ hashCharCount }} 符号（含主机名共 {{ fullCharCount }} 字符）
              </span>
              <span
                class="font-bold"
                :class="savedPercent > 0 ? 'text-emerald-500' : 'text-amber-500'"
              >
                {{ savedPercent > 0 ? `后缀缩短 ${savedPercent}%` : `长度 +${Math.abs(savedPercent)}%` }}
              </span>
            </div>
          </div>

          <div class="flex flex-wrap gap-2.5 mt-4">
            <UButton
              color="primary"
              icon="i-lucide-copy"
              label="复制完整短链"
              :disabled="!fullShortUrl"
              @click="copyToClipboard(fullShortUrl, '完整短链已复制（可直接存为 Agent 密码）')"
            />
            <UButton
              color="neutral"
              variant="soft"
              icon="i-lucide-key-round"
              label="复制纯后缀（供 /pwd 填入）"
              :disabled="!latestHash"
              @click="copyToClipboard(latestHash, '纯后缀已复制（可直接填到 /pwd 密码框）')"
            />
            <UButton
              color="neutral"
              variant="soft"
              icon="i-lucide-link-2"
              label="复制该主机名的 /pwd 页地址"
              @click="copyToClipboard(agentPwdPageUrl, '对应主机名的 /pwd 页面地址已复制')"
            />
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-play"
              label="模拟打开跳转页"
              :disabled="!latestHash"
              @click="unlockPassword = ''; openRedirectFlow(latestHash, true)"
            />
          </div>



          <UAlert
            v-if="latestHash && roundtripOk"
            class="mt-4"
            color="success"
            variant="subtle"
            icon="i-lucide-check-circle-2"
            :title="`本地无损回环解码校验通过（与原链接 ${origCharCount} 字符 100% 字节一致）`"
          />
          <UAlert
            v-else-if="encodeError"
            class="mt-4"
            color="error"
            variant="subtle"
            icon="i-lucide-octagon-alert"
            :title="encodeError"
          />
        </UCard>
      </template>

      <!-- 面板 2：反向解码校验 -->
      <template v-else>
        <UCard>
          <div class="space-y-4">
            <UFormField label="粘贴带 # 的短链或纯符号串（只解码查看，不自动跳转）">
              <template #hint>
                <UButton
                  size="xs"
                  color="primary"
                  variant="link"
                  label="填入当前生成结果"
                  @click="decodeInput = fullShortUrl; decodePassword = lockPassword"
                />
              </template>
              <UTextarea
                v-model="decodeInput"
                :rows="3"
                :maxlength="MAX_LONG_URL_LENGTH * 4"
                placeholder="粘贴如 https://app-paseo-sh_zero-.../#... 或直接粘贴 # 后面的符号"
                class="w-full font-mono text-sm"
              />
            </UFormField>

            <UFormField label="解密密码（若该短链设了密码）">
              <UInput
                v-model="decodePassword"
                type="password"
                :maxlength="MAX_PASSWORD_LENGTH"
                icon="i-lucide-lock"
                placeholder="未加密链接留空即可"
                class="w-full font-mono"
              />
            </UFormField>

            <UButton
              color="primary"
              icon="i-lucide-cpu"
              label="立即本地还原"
              @click="runReverseDecode"
            />

            <div class="rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
              <div class="text-xs text-slate-500 mb-1">还原出的原始长链接：</div>
              <div
                class="font-mono text-sm break-all select-all"
                :class="decodeError ? 'text-rose-500' : 'text-emerald-500'"
              >
                {{ decodeError || decodedOutput || '等待输入...' }}
              </div>
            </div>

            <UButton
              v-if="decodedOutput"
              color="neutral"
              variant="soft"
              icon="i-lucide-copy"
              label="复制还原出的原链接"
              @click="copyToClipboard(decodedOutput, '还原出的原链接已复制')"
            />
          </div>
        </UCard>
      </template>
    </div>
  </div>
</template>
