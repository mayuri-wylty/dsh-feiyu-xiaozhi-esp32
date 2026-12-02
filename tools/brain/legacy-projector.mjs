// legacy-projector —— dual 模式的旧文件投影器（一个只有 setter/getter 的叶子模块）。
//
// 为什么单独一个文件：record.mjs → owner-facts.mjs → memory.mjs → record.mjs 是一条
// 既有的 ESM 循环。memory.mjs 在**模块顶层**调用 setLegacyProjector()，如果这个函数住在
// record.mjs 里，当 record 先被加载时，它的依赖链会在 record 的模块体执行前就跑到这里，
// 此时 record 的 `let _project` 仍在 TDZ → `ReferenceError: Cannot access '_project'
// before initialization`。把它挪进 `let` 换成 `var` 也不行：那样不再抛错，但 record 自己
// 的 `var _project = null` 随后执行，会把刚注入的投影器覆盖成 null，dual 模式静默失效。
//
// 这个模块不 import 任何东西，因此永远是被完整求值后才返回的 —— 谁来、按什么顺序调用
// 都安全。record.mjs 只在**写记录时**读它，读的是调用时刻的最新值。
let _project = null

/** memory.mjs 注入：把一条新记忆投影回旧文件（dual 模式）。传非函数即清空。 */
export function setLegacyProjector(fn) {
  _project = typeof fn === 'function' ? fn : null
}

/** record.write 成功落盘后调用；没有投影器（legacy/brain 模式）时是空操作。 */
export function projectLegacy(ev, ep) {
  if (!_project) return
  try { _project(ev, ep) } catch { /* 投影失败不影响脑 */ }
}

/** 仅测试用：当前是否装了投影器。 */
export function hasLegacyProjector() {
  return typeof _project === 'function'
}
