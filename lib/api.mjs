// memory-palace 自有同源 route（/memory-palace/api）：设置读写（真保存）+ rules 规则管理。
// 经 registerApi 注入 ctx/设置面/rules；在 index.mjs 装配时调用一次。
// 机制：client 直接 fetch 本 route，handler 内走服务端 settings.replace → settings-file 持久化，
// 绕开 settingsScope（非 loopback 下 set() no-op）与 apiproxy allowlist 两层限制（参考 dsh-better-sidebar）。
// rules.* 走文件而不是配置：真源 = 用户级/项目级 rules/ 目录（跟随记忆配置派生）。
// 旧 userCommands.* action 已随自定义指令功能移除（v1.9.0 破坏性变更，存量内容经一次性迁移保全）。
import { probeLegacyCommands, migrateUserCommands } from "./common/rules.mjs";

const API_MAX_BODY_BYTES = 1 << 20;

function apiHeader(headers, name) {
  const value = headers[name];
  return typeof value === "string" ? value : undefined;
}

function apiParseAuthority(authority) {
  try {
    return new URL(`http://${authority}`);
  } catch {
    return undefined;
  }
}

function apiIsLoopbackHostname(hostname) {
  if (hostname === "localhost" || hostname === "[::1]") return true;
  const parts = hostname.split(".");
  return (
    parts.length === 4 &&
    parts[0] === "127" &&
    parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
  );
}

function apiCanonicalAuthority(entry, entryUrl) {
  const port = entryUrl.port !== "" ? entryUrl.port : new URL(`https://${entry}`).port;
  return port === "" ? entryUrl.hostname : `${entryUrl.hostname}:${port}`;
}

function apiIsTrustedAuthority(hostUrl, trustedHosts) {
  return (trustedHosts || []).some((entry) => {
    const entryUrl = apiParseAuthority(entry);
    if (entryUrl === undefined) return false;
    return apiCanonicalAuthority(entry, entryUrl) === entryUrl.hostname
      ? entryUrl.hostname === hostUrl.hostname
      : entryUrl.host === hostUrl.host;
  });
}

// 同源 + loopback/trusted 校验（照抄 dsh-better-sidebar 的 isTrustedApiRequest）。
function apiIsTrustedRequest(request, trustedHosts) {
  const host = apiHeader(request.headers, "host");
  if (host === undefined) return false;
  const hostUrl = apiParseAuthority(host);
  if (hostUrl === undefined) return false;
  if (!apiIsLoopbackHostname(hostUrl.hostname) && !apiIsTrustedAuthority(hostUrl, trustedHosts)) return false;
  if (apiHeader(request.headers, "sec-fetch-site") === "cross-site") return false;
  const origin = apiHeader(request.headers, "origin");
  if (origin === undefined) return true;
  try {
    return new URL(origin).host === hostUrl.host;
  } catch {
    return false;
  }
}

async function apiReadJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk);
    total += buffer.length;
    if (total > API_MAX_BODY_BYTES) throw Object.assign(new Error("request body too large"), { code: "bad-request", status: 400 });
    chunks.push(buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (text.trim() === "") return {};
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error("request body is not valid JSON"), { code: "bad-request", status: 400 });
  }
}

function apiWriteJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(payload);
}

function apiWriteOk(res, value) {
  apiWriteJson(res, 200, { ok: true, value });
}

function apiWriteError(res, error) {
  apiWriteJson(res, error?.status ?? 500, {
    ok: false,
    error: {
      code: error?.code ?? "internal",
      message: error instanceof Error ? error.message : String(error),
    },
  });
}

// 联动纯函数（可单测）：distillDebugLog=true 时保证 distillLogLevel 存在（默认 info），
// false 时移除 distillLogLevel。distillLogLevel 是平铺键（不进 UI），由 settings.update 在此兜底。
export function applyDebugLogLinkage(section) {
  if (section && typeof section === "object" && !Array.isArray(section)) {
    if (section.distillDebugLog === true) {
      if (!section.distillLogLevel) section.distillLogLevel = "info";
    } else if (section.distillDebugLog === false) {
      delete section.distillLogLevel;
    }
  }
  return section;
}

// rules action 公共入参校验：scope 二选一；project 必须显式 cwd（绝不回落 activeCwd）。
function rulesScopeArgs(payload) {
  const scope = payload?.scope === "project" ? "project" : payload?.scope === "user" ? "user" : null;
  if (!scope) {
    throw Object.assign(new Error("scope must be 'user' or 'project'"), { code: "bad-request", status: 400 });
  }
  const cwd = typeof payload?.cwd === "string" && payload.cwd.trim() ? payload.cwd.trim() : null;
  if (scope === "project" && !cwd) {
    throw Object.assign(new Error("project scope requires an explicit cwd"), { code: "bad-request", status: 400 });
  }
  return { scope, cwd };
}

// 工作区主目录：dsh 0.4.0-alpha.1 起 Workspace 不再带 path，主目录改经
// workspaceRegistry.environments.mainDirectory(defaultEnvironmentId) 读取；
// 旧宿主（0.3 线及更早）仍直接给 w.path，故先读 path、再经 environments 兜底。
export function workspaceMainDir(registry, workspace) {
  if (typeof workspace?.path === "string" && workspace.path) return workspace.path;
  const environments = registry?.environments;
  if (environments && typeof environments.mainDirectory === "function" && workspace?.defaultEnvironmentId) {
    try {
      const path = environments.mainDirectory(workspace.defaultEnvironmentId);
      return typeof path === "string" && path ? path : "";
    } catch { /* 单个环境缺失不毁整个列表 */ }
  }
  return "";
}

// 工作区列表（设置页项目级下拉）：首选宿主 workspaceRegistry（web-app bundle 挂载），
// 缺席回落 sessionQuery 从会话 header 提取 cwd，再缺席返回空列表（UI 留手输兜底）。
// 两者都是**可选依赖**：现场 ctx.get 取，绝不进静态 inject（精简组合下会导致插件整体不装配）。
export async function rulesWorkspaces(ctx) {
  const registry = typeof ctx?.get === "function" ? ctx.get("workspaceRegistry") : undefined;
  if (registry && typeof registry.list === "function") {
    try {
      const rows = registry.list().map((w) => {
        const path = workspaceMainDir(registry, w);
        return path ? { path, title: w.title || path } : null;
      }).filter(Boolean);
      if (rows.length) return rows;
    } catch { /* 注册表故障不毁 route，走兜底 */ }
  }
  const query = typeof ctx?.get === "function" ? ctx.get("sessionQuery") : undefined;
  if (query && typeof query.listSessions === "function") {
    try {
      const records = await query.listSessions();
      const seen = new Map();
      for (const r of records) {
        const cwd = r?.header?.cwd;
        if (typeof cwd === "string" && cwd && !seen.has(cwd)) seen.set(cwd, { path: cwd, title: cwd });
      }
      return [...seen.values()];
    } catch { /* 同上 */ }
  }
  return [];
}

/**
 * @param {{ ctx: object, getSettingsFace: () => object | null, rules: object }} deps
 */
export function registerApi({ ctx, getSettingsFace, rules }) {
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: "prefix",
        path: "/memory-palace/api",
        handler: async (req, res) => {
          // 信任权威读自 webStartup（dsh 0.2.1-alpha.1 起取代 webRuntime；
          // 值为本次调用的 --trusted-host 清单）。信任栅栏本体见 apiIsTrustedRequest。
          const fence = (r) => apiIsTrustedRequest(r, ctx.webStartup?.trustedHosts ?? []);
          if (!fence(req)) {
            apiWriteJson(res, 403, { ok: false, error: { code: "forbidden", message: "forbidden" } });
            return;
          }
          if (req.method !== "POST") {
            apiWriteJson(res, 405, { ok: false, error: { code: "method-error", message: "method not allowed" } });
            return;
          }
          const pathname = new URL(req.url ?? "/", "http://dsh.internal").pathname;
          const method = pathname.startsWith("/memory-palace/api/") ? pathname.slice("/memory-palace/api/".length) : undefined;
          if (method === undefined || method.includes("/")) {
            apiWriteError(res, Object.assign(new Error("unknown memory-palace API method"), { code: "not-found", status: 404 }));
            return;
          }
          try {
            const payload = await apiReadJsonBody(req);
            const face = getSettingsFace();
            if (method === "settings.get") {
              apiWriteOk(res, face?.get() ?? { value: undefined, user: undefined, revision: undefined });
              return;
            }
            if (method === "settings.update") {
              const section = payload?.section;
              if (section === null || typeof section !== "object" || Array.isArray(section)) {
                throw Object.assign(new Error("section must be a plain object"), { code: "bad-request", status: 400 });
              }
              // 联动：distillDebugLog=true 时保证 distillLogLevel 存在（默认 info，保证
              // 服务端日志开启即输出元数据诊断）；false 时移除 distillLogLevel（防止残留 debug
              // 级别持续打印 LLM 原始响应文本）。distillLogLevel 是平铺键（不进 UI），在此统一兜底。
              applyDebugLogLinkage(section);
              if (!face) {
                throw Object.assign(new Error("settings service is not mounted"), { code: "settings-rejected", status: 503 });
              }
              const expectedRevision = typeof payload?.expectedRevision === "number" ? payload.expectedRevision : undefined;
              apiWriteOk(res, await face.replace(section, expectedRevision));
              return;
            }
            // rules：真源是用户级/项目级 rules/ 目录的 Markdown 文件，不经过配置节。
            if (method === "rules.list") {
              const { scope, cwd } = rulesScopeArgs(payload);
              apiWriteOk(res, rules.list(scope, cwd));
              return;
            }
            if (method === "rules.get") {
              const { scope, cwd } = rulesScopeArgs(payload);
              apiWriteOk(res, await rules.read(scope, cwd, payload?.name));
              return;
            }
            if (method === "rules.save") {
              const { scope, cwd } = rulesScopeArgs(payload);
              if (typeof payload?.text !== "string") {
                throw Object.assign(new Error("text must be a string"), { code: "bad-request", status: 400 });
              }
              apiWriteOk(res, await rules.save(scope, cwd, payload?.name, payload.text));
              return;
            }
            if (method === "rules.delete") {
              const { scope, cwd } = rulesScopeArgs(payload);
              apiWriteOk(res, await rules.remove(scope, cwd, payload?.name));
              return;
            }
            if (method === "rules.workspaces") {
              apiWriteOk(res, await rulesWorkspaces(ctx));
              return;
            }
            // 旧自定义指令迁移：probe 探查可迁移性（按钮显隐），migrate 手动执行（复用装配期同一函数）。
            if (method === "rules.migrateProbe") {
              apiWriteOk(res, probeLegacyCommands({ ctx }));
              return;
            }
            if (method === "rules.migrate") {
              apiWriteOk(res, await migrateUserCommands({ ctx, rules }));
              return;
            }
            apiWriteError(res, Object.assign(new Error(`unknown memory-palace API method "${method}"`), { code: "not-found", status: 404 }));
          } catch (error) {
            apiWriteError(res, error);
          }
        },
      }),
    "memory-palace: /memory-palace/api routes",
  );
}
