#!/usr/bin/env node
/**
 * 把 src/client/** 拼成仓库根的 client.js。
 *
 * 契约（别破坏）：
 *   · 工厂里只允许 `require("react")` —— 源码片段里不许出现别的 require；
 *   · 产物与拆分的顺序**无关**于 glob 的实现细节：一律按相对路径的字典序拼接，
 *     所以文件名前缀（00-/10-/…/99-）就是顺序，不需要共享索引文件；
 *   · 片段里的非空行统一补两个 tab 缩进（模块体缩进）；带 `// @raw` 首行的片段
 *     原样拼接、不再缩进 —— 那是跨行模板字面量（CSS）与头尾脚手架；
 *   · 产物一律 LF。仓库 blob 是 LF、Windows 工作区 core.autocrlf=true 会变 CRLF，
 *     而 CSS 模板字面量的换行是**字面量内容**（会进 <style>）。写 LF 让产物与检出
 *     方式无关，`--check` 也先归一化再比。
 *
 * 用法：
 *   node scripts/build-client.mjs            写 client.js
 *   node scripts/build-client.mjs --check    只比对，漂移则退出 1
 *   node scripts/build-client.mjs --stdout   打到标准输出（调试）
 */

import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(ROOT, 'src', 'client')
const OUT = path.join(ROOT, 'client.js')

const INDENT = '\t\t'
const RAW_MARK = '// @raw'

const lf = (s) => String(s).replace(/\r\n/g, '\n')

// ── 收集片段 ────────────────────────────────────────────────────────────────
function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, acc)
    else if (e.name.endsWith('.js')) acc.push(p)
  }
  return acc
}

function readChunk(file) {
  const rel = path.relative(SRC, file).split(path.sep).join('/')
  const lines = lf(fs.readFileSync(file, 'utf8')).split('\n')
  // 末行是文件结尾换行留下的空串，先去掉；片段尾部空行也一律去掉，
  // 片段之间的空行由拼接器统一插入（原文件边界处正好各一个空行）。
  while (lines.length && lines[lines.length - 1] === '') lines.pop()
  let raw = false
  if (lines.length && lines[0].startsWith(RAW_MARK)) {
    raw = true
    lines.shift()
  }
  if (!lines.length) throw new Error(`片段是空的：src/client/${rel}`)
  return { rel, raw, lines }
}

// ── 顶层语句检查 ────────────────────────────────────────────────────────────
// 只允许声明，以及 __test 注册（`__test.Foo = Foo;`）。其余顶层可执行语句一律报错：
// 它们的执行顺序取决于文件名排序，是将来改名的地雷。
const DECL = /^(?:const|let|var|function|class|async function|export)\b/
const TEST_REG = /^__test\.[A-Za-z_$][\w$]* = [A-Za-z_$][\w$]*;$/
// 跨行表达式的续行：以这些符号开头的行，或上一行以它们结尾的行，都不是新语句。
const CONTINUE_HEAD = /^[?:.,)\]}=+\-*/%&|<>]/
const CONTINUE_TAIL = /[?:.,([{+\-*/%&|=<>]$|\b(?:=>|&&|\|\||\?\?)$/

function scanTopLevel(chunk) {
  const bad = []
  let depth = 0
  let inTpl = false
  let inBlock = false
  let openTail = false
  chunk.lines.forEach((line, i) => {
    if (!inTpl && !inBlock && depth === 0) {
      const t = line.trim()
      if (t && !openTail && !CONTINUE_HEAD.test(t) &&
          !t.startsWith('//') && !t.startsWith('/*') && !t.startsWith('*') &&
          !DECL.test(t) && !TEST_REG.test(t) && t !== '}' && t !== '};') {
        bad.push(`${chunk.rel}:${i + 1}  ${t.slice(0, 100)}`)
      }
      if (t && !t.startsWith('//')) openTail = CONTINUE_TAIL.test(t)
    }
    // 状态推进（够用的近似：忽略字符串里的括号/反引号转义）
    let k = 0
    while (k < line.length) {
      const c = line[k]
      if (inTpl) { if (c === '\\') k++; else if (c === '`') inTpl = false; k++; continue }
      if (inBlock) { if (c === '*' && line[k + 1] === '/') { inBlock = false; k++ } k++; continue }
      if (c === '/' && line[k + 1] === '/') break
      if (c === '/' && line[k + 1] === '*') { inBlock = true; k++; continue }
      if (c === '"' || c === "'") {
        k++
        while (k < line.length && !(line[k] === c && line[k - 1] !== '\\')) k++
        k++
        continue
      }
      if (c === '`') { inTpl = true; k++; continue }
      if (c === '{' || c === '(' || c === '[') depth++
      else if (c === '}' || c === ')' || c === ']') depth--
      k++
    }
  })
  if (inTpl) bad.push(`${chunk.rel}: 模板字面量没有闭合`)
  if (inBlock) bad.push(`${chunk.rel}: 块注释没有闭合`)
  if (depth !== 0) bad.push(`${chunk.rel}: 括号不平衡（结尾 depth=${depth}）`)
  return bad
}

// ── 组装 ────────────────────────────────────────────────────────────────────
function build() {
  if (!fs.existsSync(SRC)) throw new Error(`没有 ${path.relative(ROOT, SRC)}/`)
  const chunks = walk(SRC)
    .map(readChunk)
    .sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
  if (!chunks.length) throw new Error('src/client/ 里没有片段')

  const problems = chunks.filter((c) => !c.raw).flatMap(scanTopLevel)
  if (problems.length) {
    throw new Error('顶层可执行语句（只允许声明与 __test 注册）：\n  ' + problems.join('\n  '))
  }

  const body = chunks
    .map((c) => (c.raw ? c.lines.join('\n') : c.lines.map((l) => (l ? INDENT + l : '')).join('\n')))
    .join('\n\n') + '\n'

  // 语法与顶层撞名：vm.Script 只编译不执行，重复声明会直接抛 SyntaxError
  // （`Identifier 'API' has already been declared`），比自写解析器可靠。
  try {
    new vm.Script(body, { filename: 'client.js' })
  } catch (e) {
    throw new Error(`拼接结果语法错误（多半是顶层撞名）：${e.message}`)
  }

  return { body, chunks }
}

// ── --check 的差异定位 ─────────────────────────────────────────────────────
function firstDiff(a, b) {
  const A = a.split('\n')
  const B = b.split('\n')
  for (let i = 0; i < Math.max(A.length, B.length); i++) {
    if (A[i] !== B[i]) return { line: i + 1, a: A[i], b: B[i] }
  }
  return null
}

// ── 主流程 ──────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2)
const { body, chunks } = build()

if (argv.includes('--stdout')) {
  process.stdout.write(body)
} else if (argv.includes('--check')) {
  if (!fs.existsSync(OUT)) {
    console.error('✗ client.js 不存在，先跑 node scripts/build-client.mjs')
    process.exitCode = 1
  } else {
    const disk = lf(fs.readFileSync(OUT, 'utf8'))
    if (disk === body) {
      console.log(`✓ client.js 与 src/client/ 一致（${chunks.length} 个片段，${body.split('\n').length - 1} 行）`)
    } else {
      const d = firstDiff(body, disk)
      console.error('✗ client.js 与 src/client/ 不一致 —— 改源码后忘了构建？跑 node scripts/build-client.mjs')
      if (d) {
        console.error(`  首个差异在第 ${d.line} 行`)
        console.error(`  构建产出: ${JSON.stringify(d.a)}`)
        console.error(`  磁盘文件: ${JSON.stringify(d.b)}`)
      }
      process.exitCode = 1
    }
  }
} else {
  fs.writeFileSync(OUT, body, 'utf8')
  console.log(`✓ client.js 已生成（${chunks.length} 个片段，${body.split('\n').length - 1} 行）`)
  for (const c of chunks) console.log(`  ${c.rel.padEnd(26)} ${String(c.lines.length).padStart(4)} 行${c.raw ? '  [raw]' : ''}`)
}
