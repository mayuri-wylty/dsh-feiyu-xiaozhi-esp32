// lock —— 自由进程单实例锁（10-25）：完全自由/面板两条路径都能启动同一进程，
// 双实例 = 重复评论/风控灾难。pid 文件锁 + 存活检测，进程退出自动释放。
import fs from 'node:fs'
import path from 'node:path'
import { dataPath } from './paths.mjs'

const DIR = () => dataPath('locks')

/**
 * 尝试获取锁。拿到返回释放函数；已被其它存活实例持有返回 null。
 * @param {string} name 锁名（如 'bili-watch'）
 */
export function acquire(name) {
  try {
    const f = path.join(DIR(), name + '.lock')
    fs.mkdirSync(path.dirname(f), { recursive: true })
    // wx 一次性抢占（原子）；EEXIST 才去探活旧 pid，死锁删除后最多再抢一次，不会无限重试
    let got = false
    for (let i = 0; i < 2 && !got; i++) {
      try {
        fs.writeFileSync(f, String(process.pid), { flag: 'wx' })
        got = true
      } catch (e) {
        if (!e || e.code !== 'EEXIST') throw e
        let raw = ''
        try { raw = fs.readFileSync(f, 'utf8') } catch { continue }   // 刚被释放：回头再抢
        const old = Number(raw)
        if (old) {
          let alive = false
          try { process.kill(old, 0); alive = true } catch (err) { alive = Boolean(err && err.code === 'EPERM') }
          if (alive) return null
        } else {
          // 空/坏内容：可能是别人刚创建还没写完，年轻的锁文件当作被占用
          let age = Infinity
          try { age = Date.now() - fs.statSync(f).mtimeMs } catch {}
          if (age < 2000) return null
        }
        // 旧进程已死，锁是残留：内容没变才删，随后重试 wx
        try { if (fs.readFileSync(f, 'utf8') === raw) fs.rmSync(f, { force: true }) } catch {}
      }
    }
    if (!got) return null
    let released = false
    const release = () => { if (!released) { released = true; try { if (fs.readFileSync(f, 'utf8') === String(process.pid)) fs.rmSync(f, { force: true }) } catch {} } }
    process.on('exit', release)
    return release
  } catch { return null }   // 锁系统故障不挡业务
}
