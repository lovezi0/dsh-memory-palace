// memory-palace 记忆文件路径解析（工厂）。
// 全部函数接受可选 cwd（缺省用运行时 activeCwd）——按钮蒸馏 route 按 session.header.cwd 显式传参，
// 避免依赖闭包 activeCwd 造成「会话 cwd ≠ 活跃 cwd」时写错位置。
import { join, dirname, posix } from "node:path";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { expandHome, toHomeShort } from "./text.mjs";

// 写入前的父目录确保：所有 MEMORY.md / 日志写入路径共用本函数。
// 记忆目录按需创建（不预建 buddy 目录），新项目首次写入时 .deepseek-harness 尚不存在；
// 若各写入点各自决定是否 mkdir，新增路径极易漏掉（ENOENT 只在全新目录暴露）。
export async function ensureParent(file) {
  if (!file) return file;
  await mkdir(dirname(file), { recursive: true });
  return file;
}

/**
 * 展示用路径（不依赖 cwd）：由当前配置派生，供系统提示词与工具描述共用。
 * 未配置（空 / undefined）时回落默认值；返回统一正斜杠。
 * @param {object} cfg
 * @returns {{ userMem: string, wsDaily: string, wsMem: string }}
 */
export function memoryDisplayPaths(cfg = {}) {
  const rawUser = String(cfg.userMemoryPath || "").trim() || "~/.deepseek-harness/MEMORY.md";
  const userMem = toHomeShort(expandHome(rawUser)).replace(/\\/g, "/");
  const rawDir = String(cfg.workspaceMemoryDir || "").trim() || ".deepseek-harness/memory";
  const wsDaily = rawDir.replace(/\\/g, "/").replace(/\/+$/, "") || ".deepseek-harness/memory";
  const parent = posix.dirname(wsDaily);
  const wsMem = parent === "." ? "MEMORY.md" : parent === "/" ? "/MEMORY.md" : `${parent}/MEMORY.md`;
  return { userMem, wsDaily, wsMem };
}

/**
 * @param {() => object} getConfig - 读取当前生效配置（settings 热读）。
 * @param {() => string | null} [getCwd] - 默认 cwd 读取器（运行时 activeCwd）。
 */
export function createPaths(getConfig, getCwd = () => null) {
  const cfg = () => getConfig();
  const activeCwd = () => getCwd() || null;

  // 磁盘上【已存在】的 buddy 项目记忆目录（按配置顺序）。绝不主动新建 buddy 目录。
  function buddyDirs(cwd = activeCwd()) {
    const c = cfg();
    if (!c.enabled || !c.bridgeBuddyMemory || !cwd) return [];
    return c.buddyWorkspaceMemoryDirs
      .map((rel) => join(cwd, rel))
      .filter((d) => existsSync(d));
  }
  // 读取源：dsh 原生目录恒在首位（不设 existsSync 门槛——即便每日日志目录尚未创建，
  // 也要能读到同级的 .deepseek-harness/MEMORY.md），其后叠加磁盘上已存在的 buddy 目录。
  // 修复：旧实现是「目录级排他」——buddyDirs() 命中即 return b，导致项目同时存在
  // .workbuddy/memory（哪怕只有日志、无 MEMORY.md）时，.deepseek-harness/MEMORY.md 既读不到
  // 也写不进、长期静默失效。现改为「dsh 优先 + buddy 叠加」，两者都可被读到。
  // 顺序定义：[.deepseek-harness > .workbuddy > .codebuddy]
  function readDirs(cwd = activeCwd()) {
    const c = cfg();
    if (!c.enabled) return [];
    const out = [];
    const d = cwd ? join(cwd, c.workspaceMemoryDir) : null;
    if (d) out.push(d);
    out.push(...buddyDirs(cwd));
    return out;
  }
  // 写入目标：存在 buddy 目录则全部同步写入；否则回退 dsh 目录（按需创建）。
  // 写入优先级保持 buddy 优先不变（读 dsh 优先 / 写 buddy 优先，读写刻意不对称）。
  function writeDirs(cwd = activeCwd()) {
    const c = cfg();
    if (!c.enabled) return [];
    const b = buddyDirs(cwd);
    if (b.length) return b;
    const d = cwd ? join(cwd, c.workspaceMemoryDir) : null;
    return d ? [d] : [];
  }

  // 项目级 MEMORY.md 路径解析：
  // - dsh 原生目录（workspaceMemoryDir，默认 .deepseek-harness/memory）：MEMORY.md 与日志目录同级
  // = join(cwd, dirname(workspaceMemoryDir), "MEMORY.md")，即 .deepseek-harness/MEMORY.md
  // （读取兼容：旧嵌套位置 .deepseek-harness/memory/MEMORY.md 仍存在时不丢数据）
  // - buddy 目录（.workbuddy/memory 等）：保持嵌套 memory/MEMORY.md（与 WB/CB 原生格式兼容）
  function dshDailyDir(cwd = activeCwd()) {
    const c = cfg();
    return cwd ? join(cwd, c.workspaceMemoryDir) : null;
  }
  function dshMemoryFile(cwd = activeCwd()) {
    const c = cfg();
    return cwd ? join(cwd, dirname(c.workspaceMemoryDir), "MEMORY.md") : null;
  }
  function isDshDir(dir, cwd = activeCwd()) {
    const d = dshDailyDir(cwd);
    return !!(d && dir && dir === d);
  }
  // 写入用：返回该目录对应的 MEMORY.md 绝对路径（dsh 原生→同级；buddy→嵌套；已是文件则原样返回）
  function memoryFileOf(dir, cwd = activeCwd()) {
    if (!dir) return dir;
    if (dir.endsWith("MEMORY.md")) return dir; // 用户级路径本身即文件
    return isDshDir(dir, cwd) ? dshMemoryFile(cwd) : join(dir, "MEMORY.md");
  }
  // 读取用：dsh 原生返回 [同级, 旧嵌套] 两个候选；buddy 仅嵌套；已是文件则原样返回
  function memoryReadCandidates(dir, cwd = activeCwd()) {
    if (!dir) return [];
    if (dir.endsWith("MEMORY.md")) return [dir];
    if (isDshDir(dir, cwd)) {
      const f = dshMemoryFile(cwd);
      return f ? [f, join(dir, "MEMORY.md")] : [join(dir, "MEMORY.md")];
    }
    return [join(dir, "MEMORY.md")];
  }

  return { buddyDirs, readDirs, writeDirs, dshDailyDir, dshMemoryFile, isDshDir, memoryFileOf, memoryReadCandidates, ensureParent };
}
