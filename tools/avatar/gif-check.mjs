// GIF 合规校验（纯 JS，不依赖任何第三方库）
//
// 只解析 GIF 的结构，不解码像素：
//   · 文件头 GIF87a / GIF89a；
//   · 逻辑屏幕描述符里的宽高（小端 uint16）；
//   · 扩展块里的 NETSCAPE2.0 循环（Application Extension，label 0xFF，
//     app id 恰为 "NETSCAPE2.0"，子块 id 0x01）；
//   · 图像描述符（0x2C）的数量 = 帧数。
//
// GIF 规范：header(6) + Logical Screen Descriptor(7) + 块序列 + trailer(0x3B)。
// 块序列里 0x21 = 扩展，0x2C = 图像，0x3B = 结束；扩展/图像内部都用
// “长度字节 + 数据 + ... + 0x00” 的子块。任何越界都返回 ok:false，不抛异常
// （只有入参不是 Buffer 才抛 TypeError）。

export const GIF_HEADER_BYTES = 6
export const GIF_LOGICAL_SCREEN_BYTES = 7
export const GIF_TRAILER = 0x3b
export const GIF_EXTENSION = 0x21
export const GIF_IMAGE_DESCRIPTOR = 0x2c

function readU16LE(buffer, offset) {
  return buffer[offset] | (buffer[offset + 1] << 8)
}

/**
 * 解析 GIF 结构。
 *
 * @param {Buffer} buffer
 * @returns {{ok:boolean,width:number,height:number,frames:number,looped:boolean,
 *            bytes:number,animated:boolean,reason:string}}
 */
export function inspectGif(buffer) {
  if (!Buffer.isBuffer(buffer)) {
    throw new TypeError(`inspectGif 需要 Buffer，收到 ${typeof buffer}`)
  }

  const bytes = buffer.length
  let width = 0
  let height = 0
  let frames = 0
  let looped = false

  const fail = (reason) => ({
    ok: false,
    width,
    height,
    frames,
    looped,
    bytes,
    animated: false,
    reason,
  })
  const done = () => ({
    ok: true,
    width,
    height,
    frames,
    looped,
    bytes,
    animated: frames >= 2,
    reason: '',
  })

  const minHeader = GIF_HEADER_BYTES + GIF_LOGICAL_SCREEN_BYTES // 13
  if (bytes < minHeader) {
    return fail(`截断：GIF 头 + 逻辑屏幕描述符至少 ${minHeader} 字节，实际 ${bytes} 字节`)
  }

  const signature = buffer.toString('latin1', 0, GIF_HEADER_BYTES)
  if (signature !== 'GIF89a' && signature !== 'GIF87a') {
    return fail(`不是 GIF：文件头应为 GIF89a 或 GIF87a，实际 ${JSON.stringify(signature)}`)
  }

  width = readU16LE(buffer, 6)
  height = readU16LE(buffer, 8)
  const screenPacked = buffer[10]
  let pos = minHeader

  // bit7 = 全局颜色表存在；bits0-2 = 表大小代码 N，表项数 = 2^(N+1)，每项 3 字节。
  if (screenPacked & 0x80) {
    const globalColorTableBytes = 3 * (1 << ((screenPacked & 0x07) + 1))
    if (pos + globalColorTableBytes > bytes) {
      return fail('截断：全局颜色表不完整')
    }
    pos += globalColorTableBytes
  }

  // 跳过一个子块序列：每块 1 字节长度 + 数据，0x00 结束。
  const skipSubBlocks = () => {
    while (true) {
      if (pos >= bytes) return '截断：子块序列缺少结束符 0x00'
      const length = buffer[pos]
      pos += 1
      if (length === 0) return null
      if (pos + length > bytes) return '截断：子块数据越界'
      pos += length
    }
  }

  let sawTrailer = false
  while (pos < bytes) {
    const marker = buffer[pos]
    pos += 1

    if (marker === GIF_TRAILER) {
      sawTrailer = true
      break
    }

    if (marker === GIF_EXTENSION) {
      if (pos >= bytes) return fail('截断：扩展块缺少 label 字节')
      const label = buffer[pos]
      pos += 1

      if (label === 0xff) {
        // Application Extension：块长 11 + 应用标识（如 NETSCAPE2.0）+ 子块。
        if (pos >= bytes) return fail('截断：应用扩展缺少块长度')
        const appBlockBytes = buffer[pos]
        pos += 1
        if (pos + appBlockBytes > bytes) return fail('截断：应用扩展标识不完整')
        const appId = buffer.toString('latin1', pos, pos + appBlockBytes)
        pos += appBlockBytes

        while (true) {
          if (pos >= bytes) return fail('截断：应用扩展子块缺少结束符 0x00')
          const length = buffer[pos]
          pos += 1
          if (length === 0) break
          if (pos + length > bytes) return fail('截断：应用扩展子块数据越界')
          // NETSCAPE2.0 的循环子块：03 01 <loop count LE16>
          if (appId === 'NETSCAPE2.0' && length >= 3 && buffer[pos] === 0x01) {
            looped = true
          }
          pos += length
        }
      } else {
        // 其余扩展（0xF9 图形控制、0xFE 注释、0x01 文本等）都是子块序列。
        const reason = skipSubBlocks()
        if (reason) return fail(reason)
      }
      continue
    }

    if (marker === GIF_IMAGE_DESCRIPTOR) {
      // 图像描述符固定 9 字节：left/top/width/height（各 2）+ packed（1）。
      if (pos + 9 > bytes) return fail('截断：图像描述符不完整')
      const imagePacked = buffer[pos + 8]
      pos += 9

      // bit7 = 局部颜色表存在；大小算法与全局表相同。
      if (imagePacked & 0x80) {
        const localColorTableBytes = 3 * (1 << ((imagePacked & 0x07) + 1))
        if (pos + localColorTableBytes > bytes) {
          return fail('截断：局部颜色表不完整')
        }
        pos += localColorTableBytes
      }

      // LZW 最小码长（1 字节），然后是图像数据子块。
      if (pos >= bytes) return fail('截断：图像数据缺少 LZW 最小码长')
      pos += 1
      const reason = skipSubBlocks()
      if (reason) return fail(reason)

      frames += 1
      continue
    }

    return fail(
      `无法识别的块标记 0x${marker.toString(16).padStart(2, '0')}（偏移 ${pos - 1}）`,
    )
  }

  if (!sawTrailer) {
    return fail('截断：缺少 GIF 结束符 0x3B')
  }
  return done()
}

/**
 * 在 inspectGif 之上按 spec 校验。
 *
 * spec（与契约 §5.1 的 manifest.spec 对齐）：
 *   width / height / maxBytesPerGif 为可选数字；只校验给出的项。
 * 固定规则：至少 2 帧、必须带 NETSCAPE2.0 循环扩展。
 *
 * @param {Buffer} buffer
 * @param {{width?:number,height?:number,maxBytesPerGif?:number}} [spec]
 * @returns {{ok:boolean,issues:string[]}}
 */
export function checkGif(buffer, spec = {}) {
  const s = spec ?? {}
  const info = inspectGif(buffer)
  if (!info.ok) {
    return { ok: false, issues: [`GIF 解析失败：${info.reason}`] }
  }

  const issues = []

  if (Number.isFinite(s.width) && info.width !== s.width) {
    issues.push(`宽度不符：期望 ${s.width}，实际 ${info.width}`)
  }
  if (Number.isFinite(s.height) && info.height !== s.height) {
    issues.push(`高度不符：期望 ${s.height}，实际 ${info.height}`)
  }
  if (info.frames < 2) {
    issues.push(`帧数不足：实际 ${info.frames} 帧，至少需要 2 帧`)
  }
  if (info.looped !== true) {
    issues.push('缺少 NETSCAPE2.0 循环扩展（looped=false）')
  }
  if (Number.isFinite(s.maxBytesPerGif) && info.bytes > s.maxBytesPerGif) {
    issues.push(`体积超限：${info.bytes} 字节 > 上限 ${s.maxBytesPerGif} 字节`)
  }

  return { ok: issues.length === 0, issues }
}
