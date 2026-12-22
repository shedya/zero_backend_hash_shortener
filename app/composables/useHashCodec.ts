export type CharsetMode = 'unicode' | 'ascii'
export type PrefixSeparator = 'auto' | '_' | '-' | '.'

export const MAX_LONG_URL_LENGTH = 2048
export const MAX_PASSWORD_LENGTH = 64
export const DEFAULT_MAX_PREFIX_LENGTH = 32
const DNS_MAX_LABEL_LENGTH = 63
const DNS_MAX_HOSTNAME_LENGTH = 253

export interface EncodeResult {
  normalizedUrl: string
  hash: string
  codecName: string
  byteLength: number
}

export interface DetectedDomainInfo {
  isWeb: boolean
  protocol: string
  /** 当前浏览器地址栏的原始 hostname（不含端口、不含路径） */
  currentHostname: string
  /** 剥离已拼接前缀（如 xxx_）后的干净基础主机名（例如 zero-backend-hash-shortener.btw.cx） */
  baseHostname: string
  portSuffix: string
  hasSubdomain: boolean
  firstLabel: string
  existingPrefix: string
}

// 32,768 个 100% NFC 稳定、全平台自带字体、无控制符的 BMP Unicode 符号表 (15 bits / char)
const UNICODE_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x2500, 0x25ff], // 几何与制表图形符号
  [0x2800, 0x28ff], // 盲文点阵符号
  [0xac00, 0xd7a3], // 韩文音节字符
  [0x4e00, 0x9fd5], // 统一表意字符
  [0x3400, 0x3485]  // 补齐至 32,768
]

const ENC_TABLE: string[] = []
const DEC_MAP = new Map<number, number>()

for (const [start, end] of UNICODE_RANGES) {
  for (let cp = start; cp <= end && ENC_TABLE.length < 32768; cp++) {
    DEC_MAP.set(cp, ENC_TABLE.length)
    ENC_TABLE.push(String.fromCharCode(cp))
  }
}

export const DEMO_LONG_URL =
  'https://console.internal-node.example.com/auth/login?user=ops_admin&pwd=Kp9$mV2!xQ8*zL4@wR7&token=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwicm9sZSI6Im93bmVyIn0&redirect=/clusters/hk-edge-01'

function packBase32768(bytes: Uint8Array): string {
  const totalPayloadBits = 4 + bytes.length * 8
  const padBits = (15 - (totalPayloadBits % 15)) % 15
  let bitBuf = padBits
  let bitLen = 4
  let out = ''

  for (let i = 0; i < bytes.length; i++) {
    bitBuf = (bitBuf << 8) | bytes[i]!
    bitLen += 8
    if (bitLen >= 15) {
      bitLen -= 15
      out += ENC_TABLE[(bitBuf >> bitLen) & 0x7fff]!
      bitBuf &= (1 << bitLen) - 1
    }
  }

  if (bitLen > 0) {
    bitBuf = bitBuf << padBits
    bitLen += padBits
    while (bitLen >= 15) {
      bitLen -= 15
      out += ENC_TABLE[(bitBuf >> bitLen) & 0x7fff]!
      bitBuf &= (1 << bitLen) - 1
    }
  }
  return out
}

function unpackBase32768(str: string): Uint8Array {
  const clean = str.normalize('NFC')
  if (!clean.length) throw new Error('短链内容为空')

  let padBits = -1
  let bitBuf = 0
  let bitLen = 0
  const out: number[] = []

  for (let i = 0; i < clean.length; i++) {
    const idx = DEC_MAP.get(clean.charCodeAt(i))
    if (idx === undefined) {
      throw new Error(`包含无法识别的字符: ${clean[i]}`)
    }
    bitBuf = (bitBuf << 15) | idx
    bitLen += 15

    if (padBits === -1) {
      bitLen -= 4
      padBits = (bitBuf >> bitLen) & 0x0f
      bitBuf &= (1 << bitLen) - 1
    }

    const keepBits = i === clean.length - 1 ? padBits : 0
    while (bitLen - keepBits >= 8) {
      bitLen -= 8
      out.push((bitBuf >> bitLen) & 0xff)
      bitBuf &= (1 << bitLen) - 1
    }
  }
  return new Uint8Array(out)
}

function packBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]!)
  }
  return '~' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function unpackBase64Url(str: string): Uint8Array {
  let b64 = str.slice(1).replace(/-/g, '+').replace(/_/g, '/')
  while (b64.length % 4 !== 0) b64 += '='
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i)
  }
  return out
}

function encodeRadix95(str: string): Uint8Array | null {
  let acc = 1n
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i)
    if (c < 32 || c > 126) return null
    acc = acc * 95n + BigInt(c - 32)
  }
  const bytes: number[] = []
  while (acc > 0n) {
    bytes.push(Number(acc & 0xffn))
    acc >>= 8n
  }
  bytes.reverse()
  return new Uint8Array(bytes)
}

function decodeRadix95(bytes: Uint8Array): string {
  let acc = 0n
  for (let i = 0; i < bytes.length; i++) {
    acc = (acc << 8n) | BigInt(bytes[i]!)
  }
  const chars: string[] = []
  while (acc > 1n) {
    chars.push(String.fromCharCode(Number(acc % 95n) + 32))
    acc = acc / 95n
  }
  if (acc !== 1n) throw new Error('高密度 ASCII 数据校验失败')
  chars.reverse()
  return chars.join('')
}

async function tryDeflateRaw(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null
  try {
    const cs = new CompressionStream('deflate-raw')
    const writer = cs.writable.getWriter()
    writer.write(bytes as unknown as BufferSource)
    writer.close()
    const buf = await new Response(cs.readable).arrayBuffer()
    return new Uint8Array(buf)
  } catch {
    return null
  }
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前浏览器不支持 DecompressionStream')
  }
  const ds = new DecompressionStream('deflate-raw')
  const writer = ds.writable.getWriter()
  writer.write(bytes as unknown as BufferSource)
  writer.close()
  const buf = await new Response(ds.readable).arrayBuffer()
  return new Uint8Array(buf)
}

async function deriveAesKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder()
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  )
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations: 60000, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

async function encryptBytes(innerBytes: Uint8Array, password: string): Promise<Uint8Array> {
  const salt = crypto.getRandomValues(new Uint8Array(8))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveAesKey(password, salt)
  const ctBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    innerBytes as unknown as BufferSource
  )
  const ct = new Uint8Array(ctBuf)
  const out = new Uint8Array(1 + 8 + 12 + ct.length)
  out[0] = 0x10 // bit 4 = encrypted flag
  out.set(salt, 1)
  out.set(iv, 9)
  out.set(ct, 21)
  return out
}

async function decryptBytes(outerBytes: Uint8Array, password?: string): Promise<Uint8Array> {
  if (!password) {
    const err = new Error('NEED_PASSWORD') as Error & { code?: string }
    err.code = 'NEED_PASSWORD'
    throw err
  }
  if (outerBytes.length < 22) throw new Error('加密数据长度不完整')
  const salt = outerBytes.slice(1, 9)
  const iv = outerBytes.slice(9, 21)
  const ct = outerBytes.slice(21)
  const key = await deriveAesKey(password, salt)
  try {
    const ptBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      ct as unknown as BufferSource
    )
    return new Uint8Array(ptBuf)
  } catch {
    throw new Error('密码错误或短链内容已损坏')
  }
}

export function isSafeHttpUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}

function checkHasSubdomain(hostname: string): boolean {
  const parts = hostname.split('.').filter(Boolean)
  if (parts.length <= 2) return false
  const isTwoPartPublicSuffix =
    /\.(?:com|net|org|gov|edu|ac|co|idv)\.[a-z]{2}$/i.test(hostname) ||
    /\.(?:eu\.org|us\.kg|pp\.ua|dpdns\.org|qzz\.io)$/i.test(hostname)
  const rootLabelCount = isTwoPartPublicSuffix ? 3 : 2
  return parts.length > rootLabelCount
}

/**
 * 仅获取纯主机名（window.location.hostname），绝不拼接页面路径 pathname 或参数，
 * 且若当前访问的域名本身已带 `前缀_`（如 app-paseo-sh_zero-backend-hash-shortener.btw.cx），
 * 自动还原出干净的基础主机名 `zero-backend-hash-shortener.btw.cx`，避免重复叠加前缀。
 */
export function getDetectedDomainInfo(): DetectedDomainInfo {
  const fallbackHost = 'zero-backend-hash-shortener.btw.cx'
  if (typeof window === 'undefined') {
    return {
      isWeb: false,
      protocol: 'https:',
      currentHostname: fallbackHost,
      baseHostname: fallbackHost,
      portSuffix: '',
      hasSubdomain: true,
      firstLabel: 'zero-backend-hash-shortener',
      existingPrefix: ''
    }
  }

  const proto = window.location.protocol
  const rawHostname = window.location.hostname || ''
  const isRealHost =
    Boolean(rawHostname) &&
    rawHostname !== 'unused.url' &&
    !rawHostname.endsWith('.usercontent.goog')

  const isWeb = (proto === 'http:' || proto === 'https:') && isRealHost
  const protocol = isWeb ? proto : 'https:'
  const currentHostname = isWeb ? rawHostname : fallbackHost
  const portSuffix = isWeb && window.location.port ? `:${window.location.port}` : ''

  // 拆分首级标签：若当前访问域名已包含 `前缀_`（如 app-paseo-sh_zero-...），剥离出基础主机名
  const labels = currentHostname.split('.')
  const rawFirst = labels[0] || ''
  let existingPrefix = ''
  let cleanFirst = rawFirst
  const underIdx = rawFirst.indexOf('_')
  if (underIdx > 0 && underIdx < rawFirst.length - 1) {
    existingPrefix = rawFirst.slice(0, underIdx)
    cleanFirst = rawFirst.slice(underIdx + 1)
  }

  const baseHostname = [cleanFirst, ...labels.slice(1)].join('.')
  const hasSubdomain = checkHasSubdomain(baseHostname)

  return {
    isWeb,
    protocol,
    currentHostname,
    baseHostname,
    portSuffix,
    hasSubdomain,
    firstLabel: cleanFirst,
    existingPrefix
  }
}

export function resolveEffectiveSeparator(
  info: DetectedDomainInfo,
  mode: PrefixSeparator = 'auto'
): '_' | '-' | '.' {
  if (mode !== 'auto') return mode
  return info.hasSubdomain ? '_' : '.'
}

export function computeMaxPrefixLength(
  info: DetectedDomainInfo,
  sep: '_' | '-' | '.'
): number {
  const byTotalHost = DNS_MAX_HOSTNAME_LENGTH - 1 - info.baseHostname.length
  const bySingleLabel =
    sep === '.'
      ? DNS_MAX_LABEL_LENGTH
      : DNS_MAX_LABEL_LENGTH - 1 - info.firstLabel.length
  return Math.max(1, Math.min(DEFAULT_MAX_PREFIX_LENGTH, bySingleLabel, byTotalHost))
}

/**
 * 从任意输入（完整带密码链接 https://user:pwd@app.paseo.sh:8443/path?a=1 或裸域名）
 * 严格只提取纯主机名（hostname: app.paseo.sh），丢弃协议、账号密码、端口、路径和参数。
 */
export function extractPureHostnameFromAnyInput(raw: string): string {
  const trimmed = (raw || '').trim()
  if (!trimmed) return ''

  // 若包含 URL 结构特征（协议、斜杠、问号、#、@、端口冒号），用 URL 解析器严格只取 hostname
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) || /[/?#@:]/.test(trimmed)) {
    const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
      ? trimmed
      : 'https://' + trimmed.replace(/^\/+/, '')
    try {
      const u = new URL(withScheme)
      if (u.hostname) return u.hostname.toLowerCase()
    } catch {
      // 解析失败时手工剥离协议、认证信息、路径与端口
    }
    return trimmed
      .toLowerCase()
      .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
      .replace(/[#/?].*$/, '')
      .replace(/^.*@/, '')
      .replace(/:\d+$/, '')
  }

  return trimmed.toLowerCase()
}

export function normalizePrefixInput(
  rawPrefix: string,
  maxLen = DEFAULT_MAX_PREFIX_LENGTH,
  convertDotToHyphen = true
): string {
  let cleaned = extractPureHostnameFromAnyInput(rawPrefix)

  if (convertDotToHyphen) {
    cleaned = cleaned.replace(/[.:\s]+/g, '-')
  }

  cleaned = cleaned
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/_{2,}/g, '_')
    .replace(/^[_-]+/, '')

  return cleaned.slice(0, Math.max(1, maxLen))
}

export function sanitizeSubdomainPrefix(
  rawPrefix: string,
  maxLen = DEFAULT_MAX_PREFIX_LENGTH,
  convertDotToHyphen = true
): string {
  return normalizePrefixInput(rawPrefix, maxLen, convertDotToHyphen).replace(/[_-]+$/, '')
}

export function extractHostSlugFromUrl(
  rawUrl: string,
  maxLen = DEFAULT_MAX_PREFIX_LENGTH,
  convertDotToHyphen = true
): string {
  const trimmed = (rawUrl || '').trim()
  if (!trimmed) return ''
  try {
    const withProto = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ? trimmed : 'https://' + trimmed
    const u = new URL(withProto)
    if (!u.hostname) return ''
    return sanitizeSubdomainPrefix(u.hostname, maxLen, convertDotToHyphen)
  } catch {
    return ''
  }
}

export function buildShortOrigin(
  info: DetectedDomainInfo,
  cleanPrefix: string,
  sep: '_' | '-' | '.'
): string {
  const host = cleanPrefix
    ? `${cleanPrefix}${sep}${info.baseHostname}${info.portSuffix}`
    : `${info.baseHostname}${info.portSuffix}`
  return `${info.protocol}//${host}`
}

export function useHashCodec() {
  async function encodeUrlToHash(
    rawUrl: string,
    password = '',
    charsetMode: CharsetMode = 'unicode'
  ): Promise<EncodeResult | null> {
    const urlTrimmed = rawUrl.trim()
    if (!urlTrimmed) return null
    if (Array.from(urlTrimmed).length > MAX_LONG_URL_LENGTH) {
      throw new Error(`原链接长度超出 ${MAX_LONG_URL_LENGTH} 字符上限`)
    }
    if (password && Array.from(password).length > MAX_PASSWORD_LENGTH) {
      throw new Error(`访问密码长度不能超过 ${MAX_PASSWORD_LENGTH} 字符`)
    }

    let url = urlTrimmed
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(url)) {
      url = 'https://' + url
    }
    if (!isSafeHttpUrl(url)) {
      throw new Error('仅支持 http:// 或 https:// 协议网址')
    }

    let schemeId = 0
    let body = url
    if (url.startsWith('https://')) {
      schemeId = 1
      body = url.slice(8)
    } else if (url.startsWith('http://')) {
      schemeId = 2
      body = url.slice(7)
    }

    const utf8 = new TextEncoder().encode(body)
    const candidates: Array<{ codecId: number; name: string; data: Uint8Array }> = [
      { codecId: 0, name: 'UTF-8 直编', data: utf8 }
    ]

    const r95 = encodeRadix95(body)
    if (r95) {
      candidates.push({ codecId: 1, name: 'Radix-95 高熵位压缩', data: r95 })
    }

    const deflated = await tryDeflateRaw(utf8)
    if (deflated) {
      candidates.push({ codecId: 2, name: 'Deflate-Raw 字典压缩', data: deflated })
    }

    candidates.sort((a, b) => a.data.length - b.data.length)
    const best = candidates[0]!

    const innerHeader = (schemeId & 0x03) | ((best.codecId & 0x03) << 2)
    const innerBytes = new Uint8Array(1 + best.data.length)
    innerBytes[0] = innerHeader
    innerBytes.set(best.data, 1)

    const finalBytes = password ? await encryptBytes(innerBytes, password) : innerBytes
    const hashStr =
      charsetMode === 'ascii' ? packBase64Url(finalBytes) : packBase32768(finalBytes)

    return {
      normalizedUrl: url,
      hash: hashStr,
      codecName: best.name + (password ? ' + AES-256-GCM' : ''),
      byteLength: finalBytes.length
    }
  }

  async function decodeHashToUrl(inputStr: string, password = ''): Promise<string> {
    let raw = (inputStr || '').trim()
    if (!raw) throw new Error('请输入待解码的短链或符号')
    const hashIdx = raw.indexOf('#')
    if (hashIdx !== -1) {
      raw = raw.slice(hashIdx + 1)
    }
    if (!raw) throw new Error('未检测到 # 后面的编码内容')
    if (raw.length > MAX_LONG_URL_LENGTH * 4) {
      throw new Error('短链编码长度异常，已拒绝解析')
    }

    if (raw.includes('%')) {
      try {
        raw = decodeURIComponent(raw)
      } catch {
        // 保持原串继续解析
      }
    }

    const outerBytes = raw.startsWith('~') ? unpackBase64Url(raw) : unpackBase32768(raw)
    if (!outerBytes.length) throw new Error('解码后数据为空')

    const isEncrypted = (outerBytes[0]! & 0x10) !== 0
    const innerBytes = isEncrypted ? await decryptBytes(outerBytes, password) : outerBytes

    const header = innerBytes[0]!
    const schemeId = header & 0x03
    const codecId = (header >> 2) & 0x03
    const payload = innerBytes.slice(1)

    let body = ''
    if (codecId === 0) {
      body = new TextDecoder().decode(payload)
    } else if (codecId === 1) {
      body = decodeRadix95(payload)
    } else if (codecId === 2) {
      const inflated = await inflateRaw(payload)
      body = new TextDecoder().decode(inflated)
    } else {
      throw new Error('未知编码版本')
    }

    const prefix = schemeId === 1 ? 'https://' : schemeId === 2 ? 'http://' : ''
    const restoredUrl = prefix + body
    if (!isSafeHttpUrl(restoredUrl)) {
      throw new Error('还原出的地址不是安全的 http/https 链接')
    }
    return restoredUrl
  }

  return {
    encodeUrlToHash,
    decodeHashToUrl
  }
}
