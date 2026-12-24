// Host 端 mDNS 服务广播（M11）：向局域网广播 _feiyu._tcp.local（feiyu-host.local），
// 使 ESP32 固件在局域网 IP 变化时免重烧自动发现宿主机。
import dgram from 'node:dgram'
import os from 'node:os'

export const MDNS_ADDR = '224.0.0.251'
export const MDNS_PORT = 5353
export const MDNS_SERVICE_TYPE = '_feiyu._tcp.local'
export const MDNS_HOST_NAME = 'feiyu-host.local'

/** 构建标准 TXT 记录键值对。 */
export function buildMdnsTxt({ port = 8765, wsPath = '/xiaozhi/v1/', otaPath = '/xiaozhi/ota/', version = 2, proto = 'xiaozhi-v2' } = {}) {
  return [
    `ver=${version}`,
    `port=${Number(port) || 8765}`,
    `ws=${wsPath}`,
    `ota=${otaPath}`,
    `proto=${proto}`,
  ]
}

function encodeDnsName(name) {
  const parts = String(name || '').replace(/\.$/, '').split('.').filter(Boolean)
  const bufs = []
  for (const p of parts) {
    const b = Buffer.from(p, 'utf8')
    bufs.push(Buffer.from([b.length]), b)
  }
  bufs.push(Buffer.from([0]))
  return Buffer.concat(bufs)
}

function encodeTxtRdata(entries) {
  const bufs = entries.map((s) => {
    const b = Buffer.from(String(s), 'utf8')
    return Buffer.concat([Buffer.from([b.length]), b])
  })
  return Buffer.concat(bufs)
}

/** 构建最小标准 mDNS DNS-SD 响应包（PTR + SRV + TXT + A）。 */
export function buildMdnsAnnouncementPacket({ hostName = MDNS_HOST_NAME, serviceType = MDNS_SERVICE_TYPE, ip = '127.0.0.1', port = 8765 } = {}) {
  const instance = `dsh-feiyu.${serviceType}`
  const header = Buffer.alloc(12)
  header.writeUInt16BE(0x0000, 0) // ID
  header.writeUInt16BE(0x8400, 2) // Standard query response, authoritative
  header.writeUInt16BE(0, 4)      // QDCOUNT
  header.writeUInt16BE(4, 6)      // ANCOUNT (PTR, SRV, TXT, A)
  header.writeUInt16BE(0, 8)
  header.writeUInt16BE(0, 10)

  const makeRR = (name, type, cls, ttl, rdata) => {
    const n = encodeDnsName(name)
    const meta = Buffer.alloc(10)
    meta.writeUInt16BE(type, 0)
    meta.writeUInt16BE(cls, 2)
    meta.writeUInt32BE(ttl, 4)
    meta.writeUInt16BE(rdata.length, 8)
    return Buffer.concat([n, meta, rdata])
  }

  const ptr = makeRR(serviceType, 12, 0x0001, 120, encodeDnsName(instance))
  const srvHead = Buffer.alloc(6)
  srvHead.writeUInt16BE(0, 0)
  srvHead.writeUInt16BE(0, 2)
  srvHead.writeUInt16BE(Number(port) || 8765, 4)
  const srv = makeRR(instance, 33, 0x8001, 120, Buffer.concat([srvHead, encodeDnsName(hostName)]))
  const txt = makeRR(instance, 16, 0x8001, 120, encodeTxtRdata(buildMdnsTxt({ port })))
  const octets = String(ip || '127.0.0.1').split('.').map((x) => Math.max(0, Math.min(255, Number(x) || 0)))
  const aRdata = Buffer.from(octets.length === 4 ? octets : [127, 0, 0, 1])
  const aRec = makeRR(hostName, 1, 0x8001, 120, aRdata)

  return Buffer.concat([header, ptr, srv, txt, aRec])
}

function pickLanIpv4() {
  const nets = os.networkInterfaces()
  for (const list of Object.values(nets || {})) {
    for (const addr of list || []) {
      if (addr.family === 'IPv4' && !addr.internal && !addr.address.startsWith('169.254.')) {
        return addr.address
      }
    }
  }
  return '127.0.0.1'
}

/**
 * 创建 mDNS 服务广播器（无外部依赖，UDP 组播失败时静默降级不拖垮宿主）。
 */
export function createMdnsAdvertiser({ getPort = () => 8765, getIp = pickLanIpv4, intervalMs = 30_000, logger = null } = {}) {
  let socket = null
  let timer = null
  let running = false

  function announce() {
    if (!socket || !running) return
    try {
      const port = Number(getPort()) || 8765
      const ip = String(getIp() || '127.0.0.1')
      const pkt = buildMdnsAnnouncementPacket({ ip, port })
      socket.send(pkt, 0, pkt.length, MDNS_PORT, MDNS_ADDR, () => {})
    } catch {}
  }

  function start() {
    if (running) return { ok: true, already: true }
    try {
      socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
      socket.on('error', (e) => {
        logger?.warn?.('mDNS socket 降级', String(e?.message ?? e))
      })
      socket.bind(0, () => {
        try { socket.setMulticastTTL(255) } catch {}
        socket.unref?.()
        running = true
        announce()
        timer = setInterval(announce, intervalMs)
        timer.unref?.()
      })
      return { ok: true, serviceType: MDNS_SERVICE_TYPE, hostName: MDNS_HOST_NAME }
    } catch (e) {
      running = false
      return { ok: false, error: String(e?.message ?? e) }
    }
  }

  function stop() {
    running = false
    if (timer) { clearInterval(timer); timer = null }
    if (socket) { try { socket.close() } catch {}; socket = null }
    return { ok: true }
  }

  function status() {
    return {
      running,
      serviceType: MDNS_SERVICE_TYPE,
      hostName: MDNS_HOST_NAME,
      port: Number(getPort()) || 8765,
      txt: buildMdnsTxt({ port: getPort() }),
    }
  }

  return { start, stop, announce, status }
}
