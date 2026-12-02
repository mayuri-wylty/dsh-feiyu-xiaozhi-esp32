// 探针：ESP32 网络变化（设备上报的 board.ip 与电脑当前 LAN IP 对比）。
//
// 固件只在开机 OTA 时把 board.ip 放进 POST body（wifi_board.cc:265-276），
// 宿主把它记在 esp32Host.status().boardReports。设备与电脑在同一局域网时，
// 两个 IP 必然不同（两台机器），所以这里比的是 **/24 网段**：
// 不同网段 = 设备换过网络 / 路由器换了网段，设备多半已经连不上网关。
// 只做检测与处方，不自动改配置（计划 T11：IP 变化只做检测与处方）。
//
// 回环 / link-local / 未知地址不在这里报：那是 esp32.publicHost 探针的职责。
function ipv4Octets(value) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(value ?? '').trim())
  if (!match) return null
  const octets = match.slice(1).map(Number)
  return octets.every((n) => n >= 0 && n <= 255) ? octets : null
}

function isLoopback(octets) { return octets[0] === 127 }
function isLinkLocal(octets) { return octets[0] === 169 && octets[1] === 254 }
function isUnspecified(octets) { return octets.every((n) => n === 0) }

function sameSubnet24(a, b) {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
}

export const esp32NetworkProbe = {
  id: 'esp32-network',
  source: 'lib/esp32/host.js',
  ids: ['esp32.network.changed'],
  async run(ctx) {
    let cfg
    try { cfg = ctx.readToolConfig?.() ?? {} } catch { cfg = {} }
    const enabled = ctx.platformOn ? ctx.platformOn(cfg, 'esp32') : cfg?.platforms?.esp32 !== false
    if (!enabled) return []

    let status
    try { status = ctx.esp32Host?.status?.() ?? {} } catch { return [] }
    if (!status.running) return []

    const lanOctets = ipv4Octets(status.publicHost)
    if (!lanOctets || isLoopback(lanOctets) || isLinkLocal(lanOctets) || isUnspecified(lanOctets)) {
      return []
    }

    const reports = Array.isArray(status.boardReports) ? status.boardReports : []
    const changed = []
    for (const report of reports) {
      const boardOctets = ipv4Octets(report?.boardIp)
      if (!boardOctets || isLoopback(boardOctets) || isLinkLocal(boardOctets) || isUnspecified(boardOctets)) continue
      if (sameSubnet24(boardOctets, lanOctets)) continue
      changed.push({
        deviceId: String(report?.deviceId ?? '').trim(),
        boardIp: String(report?.boardIp ?? '').trim(),
      })
    }
    if (changed.length === 0) return []

    const lanIp = String(status.publicHost ?? '').trim()
    const devices = changed
      .map((item) => `${item.deviceId ? `设备「${item.deviceId}」` : '设备'}上报 board.ip=${item.boardIp}`)
      .join('；')
    return [{
      id: 'esp32.network.changed',
      source: 'esp32',
      severity: 'warn',
      title: '设备与电脑不在同一局域网网段',
      detail: `${devices}，电脑当前 LAN IP=${lanIp}，两者不在同一 /24 网段。`
        + '设备可能换过 Wi-Fi / 路由器重新分配了网段，此时它多半连不上网关；'
        + '请重新给设备配网，并尽量在路由器上给电脑保留固定 IP。'
        + '这里只做检测与提示，不会自动改配置。',
      fix: {
        kind: 'manual',
        label: '重新配网',
        why: '在设备上重新选择 Wi-Fi（或按设备手册重新配网），确认它和电脑连的是同一个路由器；'
          + '必要时在路由器里给电脑固定 IP。',
      },
    }]
  },
}
