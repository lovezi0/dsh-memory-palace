// 子代理输入压缩与事件分段：保留合法消息结构、工具调用关联和错误事实。
// 全部纯函数；压缩仅影响模型所见副本，不修改会话事件。
import { blockText } from "./text.mjs";

export const SUBAGENT_INPUT_DEFAULTS = Object.freeze({
  toolResult: 4000,
  turnTool: 30000,
  turnInput: 60000,
});

function positive(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export function subagentBudgets(cfg = {}) {
  return {
    toolResult: positive(cfg.subagentToolResultBudgetChars, SUBAGENT_INPUT_DEFAULTS.toolResult),
    turnTool: positive(cfg.subagentTurnToolBudgetChars, SUBAGENT_INPUT_DEFAULTS.turnTool),
    turnInput: positive(cfg.subagentTurnInputBudgetChars, SUBAGENT_INPUT_DEFAULTS.turnInput),
  };
}

export function eventEndSeq(session, fallback = 0) {
  const events = typeof session?.snapshotEvents === "function"
    ? session.snapshotEvents(0)
    : session?.events || [];
  const last = events.at(-1);
  return Number.isFinite(last?.seq) ? last.seq + 1 : Number.isFinite(session?.seq) ? session.seq : fallback;
}

function clipText(text, budget, reserve = false) {
  const value = String(text ?? "");
  if (value.length <= budget) return value;
  const marker = `\n…（工具结果已压缩，原 ${value.length} 字符，省略中段）…\n`;
  if (budget <= marker.length + 80) return `${value.slice(0, Math.max(0, budget - 1))}…`;
  const room = budget - marker.length;
  const head = Math.ceil(room * (reserve ? 0.35 : 0.55));
  return value.slice(0, head) + marker + value.slice(-(room - head));
}

function textOf(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map((b) => {
    const text = blockText(b);
    if (text) return text;
    if (b?.type === "tool-call") return `工具调用：${b.name || "unknown"}\n${b.arguments || ""}`;
    if (b?.type === "image" || b?.type === "file") return `[${b.type}]`;
    return "";
  }).filter(Boolean).join("\n");
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function errorResult(block, message, text) {
  return message?.isError === true || block?.isError === true ||
    /(?:^|\n)\s*(?:error|exception|traceback|failed|failure)\b|"success"\s*:\s*false|"isError"\s*:\s*true|执行失败|运行失败|命令失败|类型错误|语法错误/i.test(text);
}

function resultName(message, block, calls) {
  const id = message?.toolCallId || message?.source?.callId || block?.toolCallId;
  return block?.toolName || calls.get(id) || "unknown";
}

function smartToolSummary(name, raw, args, budget, isError) {
  let data;
  try { data = JSON.parse(raw); } catch { return clipText(raw, budget, isError); }
  const payload = data?.result && typeof data.result === "object" ? data.result : data;
  const type = payload?.type || "";
  const pieces = [];
  if (isError) pieces.push(`工具失败：${name}`);
  else pieces.push(`工具结果：${name}`);
  if (args) pieces.push(`调用参数：${clipText(args, 1600)}`);
  if (type === "read_file_result") {
    pieces.push(`文件：${payload.path || "unknown"}；总行数：${payload.totalLineCount ?? "unknown"}；hasMore=${!!payload.hasMore}`);
    pieces.push(`内容：\n${clipText(payload.content || "", Math.max(200, budget - 400), isError)}`);
  } else if (type === "search_content_result" || type === "search_file_result") {
    pieces.push(`范围：${payload.path || "unknown"}；匹配数：${payload.totalCount ?? payload.results?.length ?? payload.matches?.length ?? "unknown"}；hasMore=${!!payload.hasMore}`);
    const rows = payload.matches || payload.results || [];
    pieces.push(clipText(rows.slice(0, 20).map((row) => `${row.filePath || row.path || ""}${row.startLine >= 0 ? `:${row.startLine}` : ""}${row.content ? `\n${row.content}` : ""}`).join("\n"), Math.max(200, budget - 500)));
    if (payload.hint) pieces.push(clipText(payload.hint, 300));
  } else if (/command|exec|shell/i.test(type) || payload?.exitCode !== undefined || payload?.stdout !== undefined || payload?.stderr !== undefined) {
    for (const key of ["command", "exitCode", "signal", "stdout", "stderr"]) {
      if (payload?.[key] !== undefined) pieces.push(`${key}: ${textOf(payload[key])}`);
    }
    pieces.push(clipText(data?.error?.message || "", 1200, true));
  } else {
    pieces.push(clipText(data, Math.max(200, budget - 500), isError));
  }
  const result = pieces.filter(Boolean).join("\n");
  return clipText(result, budget, isError);
}

function toolCallsOf(messages) {
  const calls = new Map();
  for (const m of messages) {
    for (const b of m?.content || []) {
      if (b?.type === "tool-call") calls.set(b.id, { name: b.name, arguments: b.arguments });
    }
  }
  return calls;
}

// 单工具结果保留文本块；图像/文件引用原样保留。其余块按类型压缩。
function compressMessage(message, budget, calls) {
  const raw = textOf(message?.content);
  const isTool = message?.role === "tool" || (message?.content || []).some((b) => b?.type === "tool-result");
  if (!isTool) {
    const content = (message?.content || []).filter((b) => b?.type !== "reasoning").map((b) =>
      b?.type === "text" && raw.length > budget ? { ...b, text: clipText(b.text, budget) } : b);
    return { message: { ...message, content }, rawChars: raw.length, chars: textOf(content).length, isError: false };
  }
  const isError = message?.isError === true || errorResult({}, message, raw);
  const content = [];
  for (const block of message?.content || []) {
    if (block?.type === "reasoning") continue;
    if (block?.type === "text") {
      const name = resultName(message, block, new Map([...calls].map(([id, v]) => [id, v.name])));
      const args = calls.get(message?.toolCallId || message?.source?.callId || block.toolCallId)?.arguments;
      content.push({ ...block, text: smartToolSummary(name, block.text || "", args, budget, errorResult(block, message, block.text || "") || isError) });
    } else if (block?.type === "tool-result") {
      const text = textOf(block.content);
      const name = resultName(message, block, new Map([...calls].map(([id, v]) => [id, v.name])));
      const args = calls.get(message?.toolCallId || message?.source?.callId || block.toolCallId)?.arguments;
      content.push({ ...block, content: [{ type: "text", text: smartToolSummary(name, text, args, budget, errorResult(block, message, text) || isError) }] });
    } else {
      content.push(block);
    }
  }
  return { message: { ...message, content }, rawChars: raw.length, chars: textOf(content).length, isError };
}

export function compressSubagentMessages(messages, cfg = {}) {
  const budgets = subagentBudgets(cfg);
  const calls = toolCallsOf(messages);
  const compressed = messages.map((m) => compressMessage(m, budgets.toolResult, calls));
  let omitted = 0;
  // 错误结果先分配预算；错误过多时缩为带错误标识的摘要，不绕过总量边界。
  const ordered = compressed.map((entry, index) => ({ entry, index })).sort((a, b) => Number(b.entry.isError) - Number(a.entry.isError) || a.index - b.index);
  let used = 0;
  const allowance = Math.max(0, budgets.turnTool - compressed.filter((x) => x.message.role === "tool" || x.message.content.some((b) => b?.type === "tool-result")).length * 180);
  for (const { entry } of ordered) {
    entry.keep = used + entry.chars <= allowance;
    if (entry.keep) used += entry.chars;
  }
  const result = compressed.map((entry) => {
    const isTool = entry.message.role === "tool" || entry.message.content.some((b) => b?.type === "tool-result");
    if (!isTool || entry.keep) return entry.message;
    omitted++;
    const name = resultName(entry.message, entry.message.content[0], new Map([...calls].map(([id, v]) => [id, v.name])));
    const text = `${entry.isError ? "错误" : "工具"}结果已按总量预算省略：${name}，原始 ${entry.rawChars} 字符；调用 ID：${entry.message.toolCallId || entry.message.source?.callId || "unknown"}。`;
    return {
      ...entry.message,
      content: entry.message.role === "tool" ? [{ type: "text", text }] : entry.message.content.map((b) => b?.type === "tool-result" ? { ...b, content: [{ type: "text", text }] } : b?.type === "text" ? { ...b, text } : b),
    };
  });
  return {
    messages: result,
    stats: {
      rawChars: compressed.reduce((n, x) => n + x.rawChars, 0),
      chars: result.reduce((n, m) => n + textOf(m.content).length, 0),
      omittedToolResults: omitted,
      hasErrors: compressed.some((x) => x.isError),
    },
  };
}

// 只按事件边界切段；压缩后的正文预算不含 system、工具 schema 和日志。
export function segmentProjectedEvents(entries, cfg = {}) {
  const { turnInput } = subagentBudgets(cfg);
  const segments = [];
  let current = [];
  let chars = 0;
  for (const entry of entries) {
    const cost = Math.max(1, textOf(entry.message?.content).length);
    if (current.length && chars + cost > turnInput) {
      segments.push(current);
      current = [];
      chars = 0;
    }
    current.push(entry);
    chars += cost;
  }
  if (current.length) segments.push(current);
  return segments.map((events) => ({
    events,
    fromSeq: events[0].seq,
    toSeq: events.at(-1).seq + 1,
    messages: events.map((x) => x.message),
  }));
}

// 每会话单循环：固定当前区间，成功后推进，新事件留给下一次循环。
export function createSubagentScheduler({ runSegment, commitSeq, shouldContinue = () => true, logger }) {
  const sessions = new Map();
  function schedule(session) {
    const id = session?.id || "__nosession__";
    let task = sessions.get(id);
    if (!task) {
      task = {
        running: false,
        pending: false,
        promise: null,
        lastResult: { ok: true, mode: "noop" },
      };
      sessions.set(id, task);
    }
    task.session = session;
    if (task.running) {
      if (eventEndSeq(session) > task.observedEnd) task.pending = true;
      return task.promise;
    }
    task.pending = false;
    task.observedEnd = eventEndSeq(session);
    task.promise = (async () => {
      task.running = true;
      try {
        while (shouldContinue(session)) {
          const end = task.observedEnd;
          const r = await runSegment(session, end);
          task.lastResult = r;
          if (!r?.ok) return r;
          if (Number.isFinite(r.toSeq)) commitSeq(session, r.toSeq);
          if (!task.pending) break;
          task.pending = false;
          task.observedEnd = eventEndSeq(session);
        }
        return task.lastResult;
      } catch (error) {
        logger?.(error);
        return { ok: false, mode: "error", message: error?.message || String(error) };
      } finally {
        task.running = false;
        if (task.pending && shouldContinue(session)) schedule(session);
      }
    })();
    return task.promise;
  }
  function skip(session) {
    const id = session?.id || "__nosession__";
    const task = sessions.get(id);
    if (task) task.pending = false;
    commitSeq(session, eventEndSeq(session));
  }
  function isRunning(session) {
    return !!sessions.get(session?.id || "__nosession__")?.running;
  }
  return { schedule, skip, isRunning };
}
