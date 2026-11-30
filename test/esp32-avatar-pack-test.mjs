// B2：xiaozhi assets.bin 读写测试。
//
// 格式依据：firmware/xiaozhi-esp32/main/assets.cc 与
// firmware/xiaozhi-esp32/scripts/build_default_assets.py（详见 tools/avatar/pack.mjs
// 顶部注释）。这里同时用“手算头/表字节”把格式钉死，防止 build 与 parse 一起写错
// 却仍能互相通过。

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  ASSETS_HEADER_BYTES,
  ASSET_ENTRY_BYTES,
  ASSET_NAME_BYTES,
  MAX_PACK_BYTES,
  assetNameOf,
  buildAssetsBin,
  parseAssetsBin,
  replaceEntries,
} from '../tools/avatar/pack.mjs'

/** 无符号字节和取低 16 位（build_default_assets.py compute_checksum 的 JS 等价物） */
function sum16(buffer) {
  let sum = 0
  for (const byte of buffer) sum += byte
  return sum & 0xffff
}

function nameOf(entryField) {
  const nul = entryField.indexOf(0)
  return entryField.toString('utf8', 0, nul === -1 ? entryField.length : nul)
}

test('buildAssetsBin → parseAssetsBin 往返：名字/大小/内容/校验和一致', () => {
  const first = Buffer.from('{"version":1,"emoji_collection":[{"name":"neutral","file":"neutral.gif"}]}')
  const second = Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x02, 0x03, 0xff])
  const third = Buffer.from('srmodels-model-payload')
  const entries = [
    { name: 'index.json', data: first, width: 0, height: 0 },
    { name: 'neutral.gif', data: second, width: 120, height: 120 },
    { name: 'srmodels.bin', data: third },
  ]

  const bin = buildAssetsBin(entries)

  // ── 手算头部：3 个小端 uint32（assets.cc 第 167-169 行）──
  assert.equal(bin.readUInt32LE(0), 3)
  assert.equal(bin.readUInt32LE(4), sum16(bin.subarray(ASSETS_HEADER_BYTES)))
  assert.equal(bin.readUInt32LE(8), bin.length - ASSETS_HEADER_BYTES)

  // ── 手算第 1 个表项：32 字节名 + size + offset + width + height ──
  const tableAt = ASSETS_HEADER_BYTES
  assert.equal(nameOf(bin.subarray(tableAt, tableAt + ASSET_NAME_BYTES)), 'index.json')
  assert.equal(bin.readUInt32LE(tableAt + 32), first.length)
  assert.equal(bin.readUInt32LE(tableAt + 36), 0) // 数据区相对偏移
  assert.equal(bin.readUInt16LE(tableAt + 40), 0)
  assert.equal(bin.readUInt16LE(tableAt + 42), 0)

  // 第 2 个表项的 offset 应等于第 1 项 2 + size；第 1 项数据前有 'ZZ'
  const tableBytes = 3 * ASSET_ENTRY_BYTES
  const secondAt = tableAt + ASSET_ENTRY_BYTES
  assert.equal(bin.readUInt32LE(secondAt + 36), 2 + first.length)
  assert.equal(bin.readUInt16LE(secondAt + 40), 120)
  assert.equal(bin.readUInt16LE(secondAt + 42), 120)
  assert.deepEqual(bin.subarray(tableAt + tableBytes, tableAt + tableBytes + 2), Buffer.from('ZZ'))

  // ── 解析往返 ──
  const parsed = parseAssetsBin(bin)
  assert.equal(parsed.ok, true, parsed.reason)
  assert.deepEqual(
    parsed.entries.map((entry) => entry.name),
    entries.map((entry) => entry.name),
  )

  let expectedOffset = 0
  for (let i = 0; i < entries.length; i++) {
    const source = entries[i]
    const got = parsed.entries[i]
    assert.equal(got.name, source.name)
    assert.equal(got.size, source.data.length)
    assert.deepEqual(got.data, source.data)
    assert.equal(got.checksum, sum16(source.data))
    assert.equal(got.offset, expectedOffset)
    assert.equal(got.absoluteOffset, tableAt + tableBytes + expectedOffset)
    assert.equal(got.width, source.width ?? 0)
    assert.equal(got.height, source.height ?? 0)
    expectedOffset += 2 + source.data.length
  }

  // 用解析结果再打一次包，必须逐字节相同（offset/宽度/高度都保真）。
  assert.deepEqual(buildAssetsBin(parsed.entries), bin)
})

test('parseAssetsBin 能读手写固件格式（不依赖 buildAssetsBin）', () => {
  const data = Buffer.from('GIF89a')
  const nameField = Buffer.alloc(ASSET_NAME_BYTES)
  nameField.write('neutral.gif', 0, 'latin1')

  const table = Buffer.alloc(ASSET_ENTRY_BYTES)
  nameField.copy(table, 0)
  table.writeUInt32LE(data.length, 32)
  table.writeUInt32LE(0, 36) // 数据区相对偏移
  table.writeUInt16LE(3, 40)
  table.writeUInt16LE(4, 42)

  const payload = Buffer.concat([table, Buffer.from('ZZ'), data])
  const header = Buffer.alloc(ASSETS_HEADER_BYTES)
  header.writeUInt32LE(1, 0)
  header.writeUInt32LE(sum16(payload), 4)
  header.writeUInt32LE(payload.length, 8)

  const parsed = parseAssetsBin(Buffer.concat([header, payload]))
  assert.equal(parsed.ok, true, parsed.reason)
  assert.equal(parsed.entries.length, 1)
  assert.equal(parsed.entries[0].name, 'neutral.gif')
  assert.equal(parsed.entries[0].size, data.length)
  assert.deepEqual(parsed.entries[0].data, data)
  assert.equal(parsed.entries[0].width, 3)
  assert.equal(parsed.entries[0].height, 4)

  // 校验和正确但 magic 不是 ZZ：仍要失败，证明不是只靠 checksum 兜底。
  const badPayload = Buffer.concat([table, Buffer.from('XX'), data])
  const badHeader = Buffer.from(header)
  badHeader.writeUInt32LE(sum16(badPayload), 4)
  const badParsed = parseAssetsBin(Buffer.concat([badHeader, badPayload]))
  assert.equal(badParsed.ok, false)
  assert.match(badParsed.reason, /ZZ/)
})

test('故意改一个字节 → parseAssetsBin ok:false，不抛异常', () => {
  const bin = buildAssetsBin([
    { name: 'neutral.gif', data: Buffer.from('gif-bytes') },
    { name: 'index.json', data: Buffer.from('{"version":1}') },
  ])

  // 表头名字、第一项数据区、文件最后一个字节各改一处；都落在 checksum 覆盖范围内。
  const positions = [ASSETS_HEADER_BYTES, ASSETS_HEADER_BYTES + 2 * ASSET_ENTRY_BYTES + 2, bin.length - 1]
  for (const at of positions) {
    const corrupt = Buffer.from(bin)
    corrupt[at] ^= 0xff
    let parsed
    assert.doesNotThrow(() => {
      parsed = parseAssetsBin(corrupt)
    })
    assert.equal(parsed.ok, false, `偏移 ${at} 被篡改后应解析失败`)
    assert.match(parsed.reason, /校验和|ZZ|截断|越界/)
  }
})

test('截断 / 空包 / 越界长度 → ok:false 且给中文原因', () => {
  const bin = buildAssetsBin([{ name: 'neutral.gif', data: Buffer.from('abcdef') }])

  // 文件被截掉尾部
  const truncated = parseAssetsBin(bin.subarray(0, bin.length - 1))
  assert.equal(truncated.ok, false)
  assert.match(truncated.reason, /截断|校验和/)

  // 头部声明长度大于实际
  const lying = Buffer.from(bin)
  lying.writeUInt32LE(bin.length, 8)
  const lyingParsed = parseAssetsBin(lying)
  assert.equal(lyingParsed.ok, false)
  assert.match(lyingParsed.reason, /截断/)

  // 12 字节全 0：stored_len == 0，固件第 171 行会拒绝
  const empty = parseAssetsBin(Buffer.alloc(12))
  assert.equal(empty.ok, false)
  assert.match(empty.reason, /空包|stored_len/)

  // 入参不是 Buffer：只在这种情况下抛 TypeError
  assert.throws(() => parseAssetsBin('not-a-buffer'), TypeError)
})

test('replaceEntries：换 emoji 后 srmodels / multinet_model / 字体字节不变', () => {
  const index = Buffer.from(
    JSON.stringify({
      version: 1,
      srmodels: 'srmodels.bin',
      text_font: 'font_puhui_16_4.bin',
      emoji_collection: [{ name: 'neutral', file: 'neutral.gif' }],
    }),
  )
  const srmodels = Buffer.from('wakenet+multinet model bytes \u0000\u00ff keep me')
  const multinet = Buffer.from('multinet_model metadata bytes')
  const font = Buffer.from('cbin font bytes')
  const oldEmoji = Buffer.from('old gif')

  const base = buildAssetsBin([
    { name: 'index.json', data: index },
    { name: 'neutral.gif', data: oldEmoji },
    { name: 'srmodels.bin', data: srmodels },
    { name: 'multinet_model', data: multinet },
    { name: 'font_puhui_16_4.bin', data: font },
  ])

  const newEmoji = Buffer.from('new gif bytes, 120x120')
  const result = replaceEntries(base, [{ name: 'neutral.gif', data: newEmoji }])

  assert.deepEqual(result.replaced, ['neutral.gif'])
  assert.deepEqual(result.added, [])
  assert.deepEqual(
    [...result.kept].sort(),
    ['font_puhui_16_4.bin', 'index.json', 'multinet_model', 'srmodels.bin'].sort(),
  )

  const parsed = parseAssetsBin(result.buffer)
  assert.equal(parsed.ok, true, parsed.reason)
  const byName = new Map(parsed.entries.map((entry) => [entry.name, entry]))
  for (const [name, bytes] of [
    ['srmodels.bin', srmodels],
    ['multinet_model', multinet],
    ['font_puhui_16_4.bin', font],
    ['index.json', index],
  ]) {
    assert.ok(byName.has(name), `${name} 必须保留`)
    assert.deepEqual(byName.get(name).data, bytes, `${name} 的字节必须完全一致`)
  }
  assert.deepEqual(byName.get('neutral.gif').data, newEmoji)

  // 新增条目追加在末尾，且不重复
  const withAdded = replaceEntries(base, [
    { name: 'neutral.gif', data: newEmoji },
    { name: 'happy.gif', data: Buffer.from('happy gif') },
  ])
  assert.deepEqual(withAdded.replaced, ['neutral.gif'])
  assert.deepEqual(withAdded.added, ['happy.gif'])
  const addedParsed = parseAssetsBin(withAdded.buffer)
  assert.equal(addedParsed.ok, true)
  assert.equal(
    addedParsed.entries.filter((entry) => entry.name === 'neutral.gif').length,
    1,
  )
  assert.deepEqual(
    addedParsed.entries.find((entry) => entry.name === 'happy.gif').data,
    Buffer.from('happy gif'),
  )
})

test('底包无效时 replaceEntries 给出中文原因', () => {
  assert.throws(
    () => replaceEntries(Buffer.alloc(12), [{ name: 'neutral.gif', data: Buffer.from('x') }]),
    /底包不是有效的 assets\.bin：.*stored_len/,
  )
})

test('空 entries / 超大条目 / 超长名字给出清晰原因', () => {
  assert.throws(() => buildAssetsBin([]), /空条目.*stored_len/)

  // 名字 33 字节 > 固件 32 字节字段
  assert.throws(
    () => buildAssetsBin([{ name: 'a'.repeat(33), data: Buffer.alloc(1) }]),
    /名字过长.*33 字节.*32 字节/,
  )

  // 中文名按 UTF-8 字节数算：22 字符 = 66 字节
  assert.throws(
    () => buildAssetsBin([{ name: '中文'.repeat(11), data: Buffer.alloc(1) }]),
    /名字过长.*66 字节/,
  )

  // 可选护栏：单条 / 整包上限都给人话原因（固件本身只有 uint32 上限，
  // 真正的分区限制由推送侧校验）。
  assert.throws(
    () => buildAssetsBin([{ name: 'neutral.gif', data: Buffer.alloc(8) }], { maxEntryBytes: 4 }),
    /单条数据过大：neutral\.gif 有 8 字节，超过单条上限 4 字节/,
  )
  assert.throws(
    () => buildAssetsBin([{ name: 'neutral.gif', data: Buffer.alloc(8) }], { maxBytes: 20 }),
    /assets\.bin 过大：.*超过上限 20 字节/,
  )

  // 重名直接拒绝，避免固件查表时后者覆盖前者。
  assert.throws(
    () =>
      buildAssetsBin([
        { name: 'neutral.gif', data: Buffer.alloc(1) },
        { name: 'neutral.gif', data: Buffer.alloc(1) },
      ]),
    /条目名重复/,
  )

  assert.ok(MAX_PACK_BYTES === 4 * 1024 * 1024)
})

test('assetNameOf：固件用扁平 basename，不是 emoji_collection/ 前缀', () => {
  assert.equal(assetNameOf('neutral.gif'), 'neutral.gif')
  assert.equal(assetNameOf('gif/neutral.gif'), 'neutral.gif')
  assert.equal(assetNameOf('D:\\tmp\\frames\\neutral.gif'), 'neutral.gif')
  assert.notEqual(assetNameOf('neutral.gif'), 'emoji_collection/neutral.gif')
  assert.throws(() => assetNameOf(''), TypeError)
})
