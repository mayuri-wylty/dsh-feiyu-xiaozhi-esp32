// ESP32 小智 assets.bin 读写（纯 JS，无第三方依赖）
//
// ── 格式的唯一依据（不要凭记忆改）────────────────────────────────────────────
// 1) 固件读取逻辑：firmware/xiaozhi-esp32/main/assets.cc
//    · 第 22-28 行 struct mmap_assets_table：char name[32] + uint32 size +
//      uint32 offset + uint16 width + uint16 height = 44 字节（4 字节对齐后仍是 44）。
//    · 第 160-170 行：先读 12 字节头，count / checksum / length 均为小端 uint32。
//    · 第 171 行：stored_len == 0 或超过 (分区大小 - 12) 直接判失败。
//    · 第 205-215 行：checksum 是对 header 之后 stored_len 字节求 `sum & 0xFFFF`；
//      C++ 源码写的是 `checksum += data[i]`（char 可能带符号），但固件编译带
//      `-funsigned-char`（firmware/xiaozhi-esp32/scripts/tests/test_assets.py
//      第 321-323 行明确注释 "Firmware targets use unsigned char when calculating
//      the packed byte checksum"），所以等价于按无符号字节求和。
//    · 第 219-224 行：第 i 个表项在 12 + i*44；数据绝对偏移 =
//      12 + 44*stored_files + item->asset_offset，即 asset_offset 相对数据区起点。
//    · 第 246-255 行 GetAssetData：offset 处前两字节必须是 'Z''Z'（0x5A5A），
//      返回的 size 不含这 2 字节前缀。
//    · 第 517-536 行 Download：HTTP Content-Length 必须非 0、≥12、≤ 分区大小。
// 2) 构建脚本：firmware/xiaozhi-esp32/scripts/build_default_assets.py
//    · 第 499-552 行 pack_assets_simple：表项 `<32sIIHH`；offset 写的是
//      “数据区（表之后）内的相对偏移”，指向 ZZ 前缀；size 是 ZZ 之后的真实字节数；
//      文件头 = count / checksum / payload_len 三个小端 uint32；payload =
//      mmap_table + data（每项 data 前加 2 字节 0x5A）。
//    · 第 413-415 行 compute_checksum：`sum(data) & 0xFFFF`（无符号）。
//    · 第 418-440 行 read_assets_entries：校验 header 长度、payload 长度、整包
//      checksum，并要求名字非空、不重复、数据落在 payload 内、有 ZZ 前缀。
// 3) Python 侧测试：firmware/xiaozhi-esp32/scripts/tests/test_assets.py 第 352-359 行
//    用 `<32sIIHH` + `sum(payload) & 0xFFFF` 造 fixture，可作为交叉验证。
//
// 本文件的所有 offset 对外都指“数据区相对偏移”（与固件表项一致）；
// 需要绝对字节位置时用返回的 absoluteOffset。
//
// 命名约定（assetNameOf）：固件里 emoji 的图片名是**扁平文件名**，没有
// `emoji_collection/` 目录前缀：
//   · assets.cc 第 344-355 行：index.json 的 emoji 项把 `file` 字段原样传给
//     GetAssetData(file->valuestring)，而 GetAssetData 在 InitializePartition
//     （第 219-224 行）按 32 字节名字精确查表。
//   · build_default_assets.py 第 285-299 行 process_emoji_collection：文件被扁平
//     复制进 assets_dir，index.json 里 `"file": file` 只是 basename。
//   · build_default_assets.py 第 511-523 行 pack_assets_simple：只遍历目录顶层
//     普通文件，条目名就是 basename。
//   · EmoteDisplay 也是按名字精确取（main/display/emote_display.cc 第 285-290 行）。
// 因此 `neutral.gif` 的条目名就是 `neutral.gif`，不是
// `emoji_collection/neutral.gif`。以固件为准。

export const ASSETS_HEADER_BYTES = 12
export const ASSET_NAME_BYTES = 32
export const ASSET_ENTRY_BYTES = 44 // 32 + 4 + 4 + 2 + 2，见 assets.cc 第 22-28 行
export const ASSET_MAGIC = 0x5a5a // 'Z''Z'，见 assets.cc 第 247 行
export const MAX_UINT32 = 0xffffffff

// 契约 §5.1：形象包 sizeBytes ≤ 4 MB。buildAssetsBin 默认不启用该限制
// （底包可能来自其它分区尺寸），调用方可传 { maxBytes: 4 * 1024 * 1024 }。
export const MAX_PACK_BYTES = 4 * 1024 * 1024

/**
 * 无符号字节求和并取低 16 位。
 * 对应 build_default_assets.py 第 413-415 行与 assets.cc 第 141-147 行
 * （固件以 -funsigned-char 编译，见 test_assets.py 第 321-323 行）。
 */
function sum16(buffer, start = 0, end = buffer.length) {
  let sum = 0
  for (let i = start; i < end; i++) sum += buffer[i]
  return sum & 0xffff
}

function asBuffer(value) {
  if (Buffer.isBuffer(value)) return value
  if (value instanceof Uint8Array) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength)
  }
  return null
}

function normalizeU16(value, label) {
  if (value === undefined || value === null) return null
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
    throw new Error(`${label} 必须是 0..65535 的整数，实际 ${value}`)
  }
  return value
}

/** 把调用方给的条目规范成内部结构；name 按 UTF-8 字节数卡 32 字节上限。 */
function normalizeEntry(entry, label) {
  if (entry === null || typeof entry !== 'object') {
    throw new Error(`${label} 不是对象`)
  }
  const name = entry.name
  if (typeof name !== 'string' || name.length === 0) {
    throw new Error(`${label} 缺少非空 name`)
  }
  if (name.includes('\0')) {
    throw new Error(`${label} 的 name 含 NUL 字节：${JSON.stringify(name)}`)
  }
  const nameBytes = Buffer.from(name, 'utf8')
  // 固件 name 字段固定 32 字节（assets.cc 第 23 行）；Python 的
  // pack_assets_entries 也按编码后字节数拒绝超长名字（build_default_assets.py
  // 第 448-450 行）。pack_assets_simple 会按字符截断，对非 ASCII 名字不安全，
  // 这里选择严格拒绝而不是截断。
  if (nameBytes.length > ASSET_NAME_BYTES) {
    throw new Error(
      `${label} 名字过长：${JSON.stringify(name)} 编码后 ${nameBytes.length} 字节，` +
        `固件 name 字段上限 ${ASSET_NAME_BYTES} 字节`,
    )
  }
  const data = asBuffer(entry.data)
  if (data === null) {
    throw new Error(`${label} 的 data 必须是 Buffer 或 Uint8Array`)
  }
  const width = normalizeU16(entry.width, `${label} 的 width`)
  const height = normalizeU16(entry.height, `${label} 的 height`)
  return { name, nameBytes, data, width, height }
}

function fail(reason) {
  return { ok: false, entries: [], reason }
}

/**
 * 解析 assets.bin。除“入参不是 Buffer”外不抛异常；结构错误统一 ok:false + 中文原因。
 *
 * 返回：
 *   entries: [{ name, size, checksum, offset, data, width, height, absoluteOffset }]
 *     · offset：与固件表项一致，相对“数据区（表之后）”的偏移，指向 ZZ 前缀；
 *     · absoluteOffset：offset + 12 + 44*count，即 Buffer 内的绝对位置；
 *     · checksum：该条目 data 的无符号字节和 & 0xFFFF。固件格式本身**不存**单条
 *       校验和（只有第 4-8 字节的整包 checksum），这里算出单条值方便调用方核对
 *       替换/拼包后的内容。
 *   ok: 解析成功与否；失败时 entries 为空、reason 说明原因。
 *
 * @param {Buffer} buffer
 */
export function parseAssetsBin(buffer) {
  if (!Buffer.isBuffer(buffer)) {
    throw new TypeError(`parseAssetsBin 需要 Buffer，收到 ${typeof buffer}`)
  }

  const fileLength = buffer.length
  if (fileLength < ASSETS_HEADER_BYTES) {
    return fail(
      `截断：assets 头部需要 ${ASSETS_HEADER_BYTES} 字节，文件只有 ${fileLength} 字节` +
        '（assets.cc 第 160-169 行）',
    )
  }

  const count = buffer.readUInt32LE(0)
  const storedChecksum = buffer.readUInt32LE(4)
  const storedLength = buffer.readUInt32LE(8)

  // assets.cc 第 171 行：stored_len == 0 直接判失败；Download 第 532 行也要求
  // Content-Length ≥ 12。空包无法被固件接受。
  if (storedLength === 0) {
    return fail(
      '空包：头部 payload 长度 stored_len 为 0，固件会拒绝（assets.cc 第 171 行）',
    )
  }
  if (storedLength > fileLength - ASSETS_HEADER_BYTES) {
    return fail(
      `截断：头部声明 payload 长度 ${storedLength} 字节，实际只剩 ` +
        `${fileLength - ASSETS_HEADER_BYTES} 字节（assets.cc 第 171 行）`,
    )
  }

  const tableBytes = count * ASSET_ENTRY_BYTES
  if (tableBytes > storedLength) {
    return fail(
      `条目表越界：count=${count} 需要 ${tableBytes} 字节表，` +
        `超过 payload 长度 ${storedLength}（build_default_assets.py 第 426 行）`,
    )
  }

  const payload = buffer.subarray(ASSETS_HEADER_BYTES, ASSETS_HEADER_BYTES + storedLength)
  const actualChecksum = sum16(payload)
  if (actualChecksum !== storedChecksum) {
    return fail(
      `校验和不符：按 payload 计算 0x${actualChecksum.toString(16).padStart(4, '0')}，` +
        `头部存的是 0x${storedChecksum.toString(16).padStart(4, '0')}（assets.cc 第 205-215 行）`,
    )
  }

  const decoder = new TextDecoder('utf-8', { fatal: true })
  const entries = []
  const seen = new Set()

  for (let i = 0; i < count; i++) {
    const recordAt = i * ASSET_ENTRY_BYTES
    const nameField = payload.subarray(recordAt, recordAt + ASSET_NAME_BYTES)
    const nul = nameField.indexOf(0)
    const rawName = nul === -1 ? nameField : nameField.subarray(0, nul)

    let name
    try {
      name = decoder.decode(rawName)
    } catch {
      return fail(`第 ${i} 个条目的 name 不是合法 UTF-8`)
    }
    if (name.length === 0) {
      return fail(`第 ${i} 个条目的 name 为空（build_default_assets.py 第 437 行）`)
    }
    if (seen.has(name)) {
      return fail(`条目名重复：${name}（build_default_assets.py 第 437 行）`)
    }
    seen.add(name)

    const size = payload.readUInt32LE(recordAt + 32)
    const offset = payload.readUInt32LE(recordAt + 36)
    const width = payload.readUInt16LE(recordAt + 40)
    const height = payload.readUInt16LE(recordAt + 42)

    // offset 相对数据区，数据区起点 = tableBytes。offset 指向 ZZ 前缀，
    // 所以必须满足 offset + 2 + size ≤ storedLength。
    const dataStart = tableBytes + offset
    const entryEnd = dataStart + 2 + size
    if (dataStart + 2 > storedLength || entryEnd > storedLength) {
      return fail(
        `条目越界：${name} 的 offset=${offset} + size=${size} 超出 payload 长度 ` +
          `${storedLength}（build_default_assets.py 第 436-437 行）`,
      )
    }
    if (payload[dataStart] !== 0x5a || payload[dataStart + 1] !== 0x5a) {
      return fail(
        `缺少 ZZ 前缀：${name} 在 payload 偏移 ${dataStart} 处不是 'ZZ'` +
          '（assets.cc 第 247 行；build_default_assets.py 第 452 行）',
      )
    }

    const absoluteOffset = ASSETS_HEADER_BYTES + dataStart
    const data = buffer.subarray(absoluteOffset + 2, absoluteOffset + 2 + size)
    entries.push({
      name,
      size,
      checksum: sum16(data),
      offset,
      data,
      width,
      height,
      absoluteOffset,
    })
  }

  return { ok: true, entries, reason: '' }
}

/**
 * 按固件格式打 assets.bin。
 *
 * 条目顺序原样保留（不排序）；offset 由数据区当前长度滚动计算；每项数据前加
 * 2 字节 0x5A。头部 12 字节 = count / checksum / payload_len，均小端 uint32。
 *
 * 固件没有“单条数据”的硬上限（asset_size 是 uint32），真正的限制是整包
 * stored_len ≤ 分区大小 - 12。这里为调用方提供可选护栏：
 *   · { maxEntryBytes }：单条 data 上限（便于流水线提前给出中文原因）；
 *   · { maxBytes }：整包文件大小上限（默认不启用；契约 §5.1 的形象包传 4 MB）。
 *
 * @param {Array<{name:string,data:Buffer|Uint8Array,width?:number,height?:number}>} entries
 * @param {{maxEntryBytes?:number,maxBytes?:number}} [options]
 * @returns {Buffer}
 */
export function buildAssetsBin(entries, options = {}) {
  if (!Array.isArray(entries)) {
    throw new TypeError('buildAssetsBin 需要条目数组')
  }
  // 空包 payload_len = 0，固件第 171 行会拒绝；提前给出可读原因。
  if (entries.length === 0) {
    throw new Error(
      '空条目：assets.bin 至少需要 1 个条目；固件会拒绝 stored_len == 0 的包' +
        '（assets.cc 第 171 行，Download 第 532 行要求 Content-Length ≥ 12）',
    )
  }

  const normalized = entries.map((entry, i) => normalizeEntry(entry, `第 ${i} 个条目`))
  const { maxEntryBytes, maxBytes } = options ?? {}

  const seen = new Set()
  let dataBytes = 0
  for (const entry of normalized) {
    if (seen.has(entry.name)) {
      throw new Error(`条目名重复：${entry.name}`)
    }
    seen.add(entry.name)
    if (entry.data.length > MAX_UINT32) {
      throw new Error(`单条数据过大：${entry.name} 有 ${entry.data.length} 字节，uint32 上限 ${MAX_UINT32}`)
    }
    if (maxEntryBytes !== undefined && entry.data.length > maxEntryBytes) {
      throw new Error(
        `单条数据过大：${entry.name} 有 ${entry.data.length} 字节，` +
          `超过单条上限 ${maxEntryBytes} 字节`,
      )
    }
    dataBytes += entry.data.length
  }

  const tableBytes = normalized.length * ASSET_ENTRY_BYTES
  const payloadLength = tableBytes + dataBytes + normalized.length * 2 // 每项 2 字节 ZZ
  if (payloadLength > MAX_UINT32) {
    throw new Error(`assets payload 过大：${payloadLength} 字节，超过 uint32 上限 ${MAX_UINT32}`)
  }
  const totalLength = ASSETS_HEADER_BYTES + payloadLength
  if (maxBytes !== undefined && totalLength > maxBytes) {
    throw new Error(
      `assets.bin 过大：${totalLength} 字节，超过上限 ${maxBytes} 字节` +
        '（契约 §5.1：形象包 ≤ 4 MB）',
    )
  }

  const payload = Buffer.allocUnsafe(payloadLength)
  let dataOffset = 0
  for (let i = 0; i < normalized.length; i++) {
    const entry = normalized[i]
    const recordAt = i * ASSET_ENTRY_BYTES

    // name：32 字节定长，右侧补 0（build_default_assets.py 第 538-539 行）。
    // allocUnsafe 不会清零，必须先填 0，否则名字尾部是随机内存。
    payload.fill(0, recordAt, recordAt + ASSET_NAME_BYTES)
    entry.nameBytes.copy(payload, recordAt)
    payload.writeUInt32LE(entry.data.length, recordAt + 32)
    payload.writeUInt32LE(dataOffset, recordAt + 36) // 相对数据区，指向 ZZ
    payload.writeUInt16LE(entry.width ?? 0, recordAt + 40)
    payload.writeUInt16LE(entry.height ?? 0, recordAt + 42)

    const dataAt = tableBytes + dataOffset
    payload[dataAt] = 0x5a
    payload[dataAt + 1] = 0x5a
    entry.data.copy(payload, dataAt + 2)
    dataOffset += 2 + entry.data.length
  }

  const header = Buffer.allocUnsafe(ASSETS_HEADER_BYTES)
  header.writeUInt32LE(normalized.length, 0)
  header.writeUInt32LE(sum16(payload), 4)
  header.writeUInt32LE(payloadLength, 8)
  return Buffer.concat([header, payload], totalLength)
}

/**
 * 在底包里替换同名条目，其余条目原样保留（数据字节不变，仅表内 offset 会按新的
 * 数据布局重算）。
 *
 * 唤醒词依赖 `srmodels` / `multinet_model` / 字体条目；只要不把它们放进
 * replacements，本函数就会逐字节保留。注意：本函数只改 assets 表，index.json
 * 里 emoji_collection 的 `name`/`file` 映射需要调用方自行保持一致（替换同名文件
 * 时天然一致；新增文件则要同步 index.json，否则固件不会引用它）。
 *
 * @param {Buffer} buffer 底包（通常来自 stock.bin）
 * @param {Array<{name:string,data:Buffer|Uint8Array,width?:number,height?:number}>|Map<string,Buffer|Uint8Array>} replacements
 * @returns {{buffer:Buffer,kept:string[],replaced:string[],added:string[]}}
 */
export function replaceEntries(buffer, replacements) {
  const parsed = parseAssetsBin(buffer)
  if (!parsed.ok) {
    throw new Error(`底包不是有效的 assets.bin：${parsed.reason}`)
  }

  const list = replacements instanceof Map
    ? [...replacements].map(([name, data]) => ({ name, data }))
    : replacements
  if (!Array.isArray(list)) {
    throw new TypeError('replaceEntries 需要替换条目数组或 Map')
  }
  const byName = new Map()
  for (let i = 0; i < list.length; i++) {
    const replacement = normalizeEntry(list[i], `第 ${i} 个替换条目`)
    if (byName.has(replacement.name)) {
      throw new Error(`替换条目名重复：${replacement.name}`)
    }
    byName.set(replacement.name, replacement)
  }

  const merged = []
  const kept = []
  const replaced = []
  const baseNames = new Set()
  for (const entry of parsed.entries) {
    baseNames.add(entry.name)
    const replacement = byName.get(entry.name)
    if (replacement) {
      merged.push({
        name: entry.name,
        data: replacement.data,
        // 替换项没给宽高就沿用底包表项，保证未知字段不丢。
        width: replacement.width ?? entry.width,
        height: replacement.height ?? entry.height,
      })
      replaced.push(entry.name)
    } else {
      merged.push({
        name: entry.name,
        data: entry.data,
        width: entry.width,
        height: entry.height,
      })
      kept.push(entry.name)
    }
  }

  const added = []
  for (const replacement of byName.values()) {
    if (baseNames.has(replacement.name)) continue
    merged.push({
      name: replacement.name,
      data: replacement.data,
      width: replacement.width,
      height: replacement.height,
    })
    added.push(replacement.name)
  }

  return { buffer: buildAssetsBin(merged), kept, replaced, added }
}

/**
 * 渲染产物文件名 → assets 条目名。
 *
 * 固件约定是扁平 basename（依据见文件顶部注释）：`neutral.gif` → `neutral.gif`。
 * 不接受 `emoji_collection/neutral.gif` 这种前缀，因为 assets.cc 按 32 字节名字
 * 精确查表，index.json 里的 `file` 也是 basename；带目录会查不到。
 *
 * @param {string} fileBaseName
 * @returns {string}
 */
export function assetNameOf(fileBaseName) {
  if (typeof fileBaseName !== 'string' || fileBaseName.length === 0) {
    throw new TypeError('assetNameOf 需要非空文件名')
  }
  // 同时兼容 Windows 反斜杠，只取最后一段。
  const base = fileBaseName.replace(/\\/g, '/').split('/').pop()
  if (!base) {
    throw new Error(`assetNameOf 无法从 ${JSON.stringify(fileBaseName)} 得到文件名`)
  }
  return base
}
