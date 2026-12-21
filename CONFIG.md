# 配置

*本文件从 README 拆分而出，集中收录 dsh-memory-palace 的全部配置项。所有配置均可在 **DSH 设置 →「记忆」面板**中图形化调整（v1.7.1 起面板按板块折叠：默认只显示板块标题与说明，点击展开），无需改配置文件*

## 核心（设置页「记忆 → 核心」卡片）

| 配置项 | 设置 key | 默认值 | 说明 |
|---|---|---|---|
| 桥接 Buddy 记忆 | `bridgeBuddyMemory` | `true` | 检测并直接读写 WorkBuddy / CodeBuddy 项目记忆目录 |
| Buddy 记忆目录列表 | `buddyWorkspaceMemoryDirs` | `[".workbuddy/memory", ".codebuddy/memory"]` | 要桥接的 buddy 目录列表（按优先级，已存在的全部同步写入） |
| 静默预设 | `silentPresets` | `["minimal"]` | 这些 agent 预设下本插件**整体隐身**：不注入提示词与记忆投影、记忆工具不对模型暴露、不写日志、不跑记忆子代理。逗号分隔；留空＝关闭该机制 |

> **静默预设（v1.7.2）**：宿主的「模式」= agent 平面预设，官方 minimal（极简模式）以 persona `complete: true` 独占系统提示词，是给模型留白的「裸测环境」（跑分口径）。本插件注册在 host 平面，通道对每个会话都生效，故需按会话判据自行静默。判据 = 会话创建头 `agentPreset`（未显式指定时为部署默认）+ 预设切换事件；命中后连 7 个记忆工具的 **schema 也从模型可见集中移除**（零 token 足迹）。判据缺失一律 fail-open（不静默）。

> **桥接规则**：`bridgeBuddyMemory` 开启时，**读取**恒含 dsh 原生目录，并叠加所有已存在的 buddy 目录（顺序 `.deepseek-harness` > `.workbuddy` > `.codebuddy`）；**写入**优先 buddy 目录，都不存在时才回退 dsh 目录。buddy 目录绝不被主动创建。

## 规则（设置页「记忆 → 规则」卡片）

**真源是用户级与项目级 `rules/` 目录下的 Markdown 文件，不是配置项**（v1.9.0 起替代自定义指令）：

```
~/.deepseek-harness/rules/*.md          ← 用户级（跨项目）
<工作区>/.deepseek-harness/rules/*.md   ← 项目级（与 MEMORY.md、memory/ 同级）
```

路径**跟随记忆配置派生**，不新增路径配置：用户级 = `userMemoryPath` 所在目录下的 `rules/`；项目级 = `workspaceMemoryDir` 的父目录下的 `rules/`。改这两个记忆配置，规则目录跟着走。**不桥接 buddy 目录**（WB/CB 有自己的 rules 机制，避免双重注入）。

| 配置项 | 设置 key | 默认值 | 说明 |
|---|---|---|---|
| 启用规则注入 | `rulesEnabled` | `true` | 关闭后不注入 `[规则]` 块、`memory_read(scope:'rules')` 返回空提示；规则文件仍可在设置页管理 |
| 规则聚合预算(字符) | `rulesBudgetChars` | `48000` | **平铺键（不进设置页 UI）**，经 profile 的 `cordis.patch.yml` 在 `memory-palace` 条目 `config` 下设置。always_on 规则全文注入的合计上限（用户级+项目级）；超出时从最大文件降级为摘要指针行。≤0 回退默认值。设置页保存时原值透传，不会被抹掉 |

**规则文件格式**：扁平一层 `.md` 文件（子目录忽略），可选 YAML frontmatter 两键：

```markdown
---
trigger: model_decision       # always_on（默认）| model_decision
description: "一句话说明何时适用"  # model_decision 必填
---

# 规则正文（必须 / 禁止 / 始终）
```

- `always_on`：全文注入系统提示词（`[规则]` 块，位于记忆分工说明之后）。
- `model_decision`：只注入「文件名 + description」索引行，agent 用 `memory_read(scope:'rules', name:'<文件名>')` 按需读全文。
- **缺 frontmatter 视为 `always_on`**（fail-open）；非法 trigger 降级 `always_on` 并在设置页标警告，不静默丢弃。
- 单文件上限 **12000 字节**（硬编码），超出截断并附显式标记。
- **规则只能人写**（设置页卡片 / 手改文件），agent 只消费；改文件即刻生效（按目录签名缓存，无需重启）。
- 设置页卡片支持用户级/项目级切换；项目级经工作区下拉（宿主项目列表）选择，未选时提示先选工作区，不提供手输路径。

> **v1.9.0 破坏性变更**：自定义指令功能整体移除（模块、`userCommands.*` API、设置卡片、`[用户自定义指令]` 块）。存量 `<profile>/.memory-palace/user-commands.md` 在升级后首次装配时**自动迁移**为用户级 `rules/user-commands.md`（注入效果等价），原文件改名 `.migrated` 留底不删除；目标已存在则不覆盖。
>
> **为什么走 system prompt 而非写进记忆**：规则是约束与不变量（必须/禁止），记忆是事实与状态；规则内容恒定（改文件才变），放 system 零缓存成本，记忆正文属易变内容走 E 投影（见 DEVELOPMENT.md「记忆注入通道」）。

## 记忆写入（设置页「记忆 → 记忆写入」卡片）

> **v1.8.0 破坏性变更**：`memoryMode`（插件 / 智能 / 混合三模式）、`autoCaptureErrors`、`summarize`（记忆写入总开关）与 `dailyLogRetentionDays` 均已删除。
>
> **长期记忆与每日日志独立控制**：`enabled: false` 停用整个插件；命中 `silentPresets` 时指定会话整体静默；`dailyLogEnabled: false` 只停止每日日志蒸馏与写入。旧的 `summarize` 不再生效。
> 关闭每日日志不影响 `memory_write` 等长期记忆工具、记忆读取、已有日志投影与记忆重整。重新开启后只处理新事件，不补蒸关闭期内容。
>
> 旧 profile 里若仍写着这些键，作为未知键原样透传、静默失效。
>
> **v1.8.1 破坏性变更**：`summaryMaxTokens`（会话蒸馏输出预算）与 `feedbackEnabled`（蒸馏时回喂存量记忆）
> 已随「蒸馏会话」功能一并从 schema 摘除；`projectMaxTokens`（项目蒸馏输出软预算）随「蒸馏项目记忆」功能
> 一并摘除。老 profile 里的旧值同样作为未知键透传、静默失效。项目记忆重整改由会话命令 `/memory_reorganize`
> 触发（手写命令 + 模型自查后调用 `memory_reorganize` 工具，不再有客户端按钮）。

| 配置项 | 设置 key | 默认值 | 说明 |
|---|---|---|---|
| 每日工作日志 | `dailyLogEnabled` | `true` | 「记忆写入」卡片复选框。关闭后不调用记忆子代理、不写日志；长期记忆维护与已有记忆读取不受影响；重开不补蒸关闭期内容 |
| 模型 | `summaryModel` | `""`（空=复用当前会话模型） | 记忆子代理使用的模型。留空自动复用当前会话 provider/model；也可填已配置的模型固定廉价小模型省 token |
| 重整冷却(天) | `reorgCooldownDays` | `7` | 项目级 MEMORY.md 全量重整的冷却天数（距上次重整）；与「超出注入预算」双条件**同时满足**才允许重整——会话命令 `/memory_reorganize` 与 `memory_reorganize` 工具共用此门禁；时间戳以 HTML 注释落在 MEMORY.md 文件尾 |
| 子代理日志回喂预算(字符) | `subagentLogBudget` | `20000` | 记忆子代理回喂今日工作日志的字符上限；超出时仅回喂章节目录，子代理用 `log_read_section` 按需读取章节 |
| 单工具结果预算(字符) | `subagentToolResultBudgetChars` | `4000` | 单个工具结果或单条文本回喂上限；按文件、搜索、命令、查询语义压缩，错误优先保留 |
| 单段工具结果总预算(字符) | `subagentTurnToolBudgetChars` | `30000` | 单段全部工具结果合计上限；超出以带工具名、调用关联与状态的摘要代替 |
| 单段对话输入预算(字符) | `subagentTurnInputBudgetChars` | `60000` | 单段对话输入上限，不含 system、工具 schema 与日志回喂；按真实用户请求及完整事件边界分段，成功一段推进一段 |

> 上述数值为零或负数时回退默认值，不表示无限制。压缩只影响子代理可见副本，不修改原始会话或日志。

## 存储路径与预算（设置页「记忆 → 存储路径与预算」卡片）

| 配置项 | 设置 key | 默认值 | 说明 |
|---|---|---|---|
| 用户级记忆路径 | `userMemoryPath` | `~/.deepseek-harness/MEMORY.md` | 用户级记忆文件路径（支持 `~` 展开）。用户级 `rules/` 目录跟随其所在目录派生 |
| 工作区记忆目录 | `workspaceMemoryDir` | `.deepseek-harness/memory` | 无 buddy 目录时回退的项目记忆目录。**日志永不过期不删**（证据层），v1.8.0 起无保留天数配置。项目级 `rules/` 目录位于其父目录下（`.deepseek-harness/rules/`） |
| 用户级记忆字数上限 | `userBudgetChars` | `8000` | 用户级 `MEMORY.md` 经 **E 投影**注入时的长度上限（字符）；`budgetClip` 保留全部结构行 + 从尾部往前填内容行（最新优先）。⚠️ **是「每个文件各自」的上限，不是所有记忆文件合计的总量上限** |
| 工作区级记忆字数上限 | `workspaceBudgetChars` | `6000` | **一身三职**（同一个数值同时用于三处）：① 项目级 `MEMORY.md` 的 E 投影上限；② **今日工作日志**的 E 投影上限 —— ①②各自独立截断、互不挤占；③ **项目记忆重整门禁阈值**（`size > 本值` 才允许重整）+ `memory_read` 读日志时的**每块**截断预算。⚠️ 同样是「每个文件各自」的上限：<br>**注入份数** = 用户级 1 + 项目级 MEMORY.md（dsh 原生 + dsh 旧嵌套 + 每个已存在 buddy 目录各 1，**最多 4**）+ 今日日志（dsh + 每个 buddy 目录各 1，**最多 3**）→ 实测最坏 **8 条消息 ≈ 5 万字符 = 本值的 7.1 倍**；常态（单目录）为 2 个文件 ≈ 2 倍。<br>调大它 = 同时放宽注入量与重整触发线（刻意保持一致：超出注入预算 = 该重整了） |

## 开发（设置页「记忆 → 开发」卡片）

| 配置项 | 设置 key | 默认值 | 说明 |
|---|---|---|---|
| 蒸馏超时(毫秒) | `summaryTimeoutMs` | `60000` | 记忆子代理 LLM 调用超时，超时视为失败并降级；设置页以秒显示（默认 60 秒） |
| 蒸馏调试日志 | `distillDebugLog` | `false` | 调试开关：开启后把本插件**全部诊断日志落盘**（v1.8.0-alpha.4 起不再输出 stderr）。落点 = `<profile 目录>/.memory-palace/logs/<会话 id>/`（如 `$DSH_HOME/profiles/web/.memory-palace/logs/<sid>/`）。按级别分文件：`info.log` 收失败/跳过留痕与子代理终态台账；`debug.log` 收详单（配合 `distillLogLevel=debug` 另含 LLM 原始响应文本）。关闭（默认）时零输出。单文件上限 1 MB、不自动清理。仅排障用 |
| 蒸馏日志级别 | `distillLogLevel` | `info` | **平铺独立配置键（不进设置页 UI）**，经 profile 的 `cordis.patch.yml` 在 `memory-palace` 条目 `config` 下设置（dsh 0.1.7 起 settings.yaml 已被宿主移除并一次性导入 profile）。可选 `info` \| `debug`：info=只落盘元数据诊断；debug=额外把 LLM 原始响应文本落盘到 `debug.log`。读不到时默认 `info`。与 `distillDebugLog` 平铺双键设计以保证向后兼容（未知键被忽略不报错） |

> **设置保存**：设置页保存**真正落盘**（写入 settings.yaml），无需改配置文件。
>
> 备用方式：直接在 profile 的 `cordis.patch.yml` 注入配置（id-targeted config override，与插件 bundle insert 的 id 一致）：
>
> ```yaml
> - id: memory-palace
>   name: 'dsh-memory-palace'
>   config:
>     summaryModel: ''
>     subagentLogBudget: 20000
> ```
>
> 修改后重启 dsh 生效。
