<h1 align="center">dsh-memory-palace </h1>

<p align="center">
    <img src="assets/memory-icon.svg" width="128" height="128" alt="dsh-memory-palace" />
</p>

<p align="center">
  为 DeepSeek Harness 提供<b>跨会话持久化、人类可直接编辑的 Markdown 记忆</b>
</p>

<p align="center">
    <a href="https://github.com/deepseek-ai/deepseek-harness"><img src="https://img.shields.io/badge/DeepSeek%20Harness-0.4.0--rc.1-success.svg?labelColor=4D6BFE" alt="DeepSeek Harness: 0.4.0-rc.1"></a>
    <a href="https://www.npmjs.com/package/dsh-memory-palace"><img src="https://img.shields.io/npm/v/dsh-memory-palace.svg?label=npm&amp;labelColor=000000&amp;color=ff4b01" alt="npm"></a>
    <a href="https://awesome-dsh-plugin.com"><img src="https://awesome-dsh-plugin.com/badge.svg" alt="Awesome DSH Plugin"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
</p>

<p align="center">
  <b>建议关闭每日工作日志</b><br>
  在重度使用场景下 日志内容过度堆积。<br>
  现在模型能力越来越强，或许已无需完整记录每一步工作任务。<br>
  试试让 agent 主动管理记忆吧。
</p>

## 特性

- **人类可读的真源**：记忆以纯 Markdown 存储，任何编辑器都能直接修改，数据始终属于你。
- **双层记忆**：用户级（跨项目个人偏好）+ 工作区级（项目约定），互不干扰。
- **WorkBuddy / CodeBuddy 桥接**：项目已有对应记忆目录时直接读写，无需重复维护。
- **记忆工具**：AI 可主动写入、聚合读取、按内容删除（删除需人工确认），写入自带去重。
- **会话命令重整记忆**：手打 `/memory_reorganize`（中文可打 `/记忆重整`）触发项目记忆全量重整（沿用「超出注入预算 且 过冷却期」双门禁 + 原生确认，原文件自动整档备份）；
- **设置页集成**：全部配置均可在 DSH 设置面板中图形化调整（按板块折叠），无需改配置文件。
- **规则（rules）**：约束与不变量（必须 / 禁止 / 始终）写在用户级与项目级的 `rules/` 目录（设置页「规则」卡片可管理），经系统提示词注入；支持「全文常驻」与「按需读取」两种激活方式。规则只能人写，AI 只消费。
- **记忆注入**：长期记忆与今日日志以「会话起始快照」常驻上下文、按文件身份各只注入一次 —— 既保证每个步骤都可见，又不破坏前缀缓存、不堆积冗余快照。
- **记忆写入**：**记忆子代理**每轮自动整理今日日志并去重（章节化、标删），**长期记忆 `MEMORY.md` 由主 AI 主动维护**，兼顾自动化与可控性。
- **标准插件包**：经官方插件机制一键安装，无需改动 harness。

## 记忆文件布局

> [!NOTE]
> 以下为默认布局，可通过配置 `userMemoryPath` / `workspaceMemoryDir` 调整；系统提示词中的路径会跟随配置同步。

> 规则与记忆同目录家族但职责不同：记忆记「发生过什么」，规则定「必须怎么做」。规则目录跟随上面两个路径配置派生，不单独配置；不桥接 buddy 目录。

```
~/.deepseek-harness/
├── MEMORY.md                      # 用户级记忆（跨项目个人偏好）
└── rules/                         # 用户级规则（跨项目约束，*.md 扁平一层）

<项目根>/
├── .workbuddy/memory/             # 桥接 WorkBuddy 记忆（存在时优先写入）
│   ├── MEMORY.md                  # 项目级约定（buddy 目录保持嵌套，兼容 WB/CB 原生格式）
│   └── 2026-08-16.md              # 每日工作日志
├── .codebuddy/memory/             # 桥接 CodeBuddy 记忆（存在时，结构同 .workbuddy）
└── .deepseek-harness/             # dsh 原生目录（读取恒在首位；无 buddy 时作为写入目标创建）
    ├── MEMORY.md                  # 项目级约定（长期记忆，与日志目录同级）
    ├── rules/                     # 项目级规则（本项目约束，*.md 扁平一层）
    └── memory/
        └── 2026-08-16.md          # 每日工作日志
```

## 工作原理

**读取（每轮对话）**——两条通道并行：

```
① 系统提示词（恒定）：记忆分工指令 / 规则（rules）等固定内容，前缀缓存友好
② 对话历史投影（易变）：用户级 + 项目级长期记忆、今日日志——按文件身份各注入一次，压缩后自动重注最新版
```

**写入（每轮结束）**——交给记忆子代理异步处理：
日志文件头统一为日期标题，写入时自动补齐（历史文件不回填）。日志由子代理维护、**永不过期不删**（作为可追溯的证据层）。

```
本轮结束 ──► 前置闸门：enabled / 计划模式 / 静默预设 / 有可用记忆目录 → 否则跳过
         │
         ├─► 记忆子代理把本轮实质内容写成章节化条目 → 今日日志（重复/过时条目标删）
         └─► 长期记忆由主 AI 按分工指令主动维护（memory_write / memory_update_section）
```

**工具**——AI 在对话中按需调用：

| 工具 | 层级 | 作用 |
|---|---|---|
| `memory_note` | 项目级 | 章节化写入当前项目全部目标 `MEMORY.md`（同 `memory_write` 格式；`section` 可选，默认「项目约定」；同章节去重） |
| `memory_note_user` | 用户级 | 章节化写入用户级 `MEMORY.md`（默认 `~/.deepseek-harness/MEMORY.md`，可配置；与项目级同构；`section` 可选，默认「用户偏好」；同章节去重） |
| `memory_read` | 按需 | 读取记忆。`scope` 默认 `memory`（用户级 + 项目级）；可选 `project`（仅项目级，与 `memory_write` 的写侧 scope 同名）/ `today` / `yesterday` / `daily`（近三天日志）/ `all`（长期记忆 + 日志）/ `rules`（规则全文，可配 `name` 单取——按需规则的全文读取入口） |
| `memory_delete` | 用户级/项目级/每日级 | 按内容删除记忆条目（两阶段确认：先预览匹配位置与内容，用户确认后再删；删除动作经 harness 原生确认弹窗硬闸门，真人点允许才真正执行） |
| `memory_write` | 项目级/用户级 | 章节化写入：章节存在则末尾追加，不存在则新建章节（章节化格式规范） |
| `memory_update_section` | 项目级/用户级 | 整章节精确替换/单条标记删除：oldText 归一化精确匹配防 stale，失败拒绝并回显实际内容 |
| `memory_reorganize` | 仅项目级 | 全量重整 MEMORY.md：双门禁（超出注入预算 且 距上次重整 ≥ 冷却天数）机器校验，原子替换 + 时间戳注释，用户确认弹窗 |

## 安装

方式一：UI -> 插件 -> 添加插件
- `dsh-memory-palace`

方式二：直接通过 GitHub 安装（`lib/` 构建产物已随仓库分发，装即用）

```bash
dsh plugin --profile <profile> add github:lovezi0/dsh-memory-palace
# 锁定版本：dsh plugin --profile <profile> add github:lovezi0/dsh-memory-palace#v1.9.0
```

方式三：通过 npm 安装（已发布到 npm registry，可走镜像加速）

```bash
# 直接由 dsh 从 npm 拉取并装入（本机若已配镜像会自动走镜像）
dsh plugin --profile <profile> add dsh-memory-palace

# 或先手动用 npm 安装（显式指定镜像），再装入：
npm install dsh-memory-palace --registry=https://registry.npmmirror.com/
dsh plugin --profile <profile> add dsh-memory-palace
```

clone 后本地安装（开发 / 修改源码场景）

```bash
git clone https://github.com/lovezi0/dsh-memory-palace.git
cd dsh-memory-palace
npm install
npm run build        # src/ → lib/（服务端递归复制 + 客户端零依赖拼接，无外部构建依赖）
dsh plugin --profile <profile> add .    # 装入 web profile（profile 名按你的实际配置调整）
```

### 卸载

```bash
dsh plugin --profile <profile> remove dsh-memory-palace
```

## 配置
*面板路径为 DSH 设置 →「记忆」*
所有配置项（核心 / 规则 / 记忆写入 / 存储路径与预算 / 开发 五张卡片的字段、默认值与说明）已整理至 [CONFIG.md](./CONFIG.md)

## 开发

架构 / 构建 / 技术要点 / 蒸馏失败重试 见 [DEVELOPMENT.md](./DEVELOPMENT.md)。
提示词与重整命令（分工指令 / 子代理 prompt / `REORG_COMMAND_PROMPT`） 见 [PROMPTS.md](./PROMPTS.md)。

## 版本历史

- **1.9.0**
    - 📦npm publish v1.9.0（确认兼容 DeepSeek Harness 0.4.0-rc.1）
    - **1.9.0-alpha.2**
        - 💪适配 DeepSeek Harness 0.4.0-alpha.1
    - **1.9.0-alpha.1**
        - 🔥新增 rules 规则系统 支持用户级+项目级
        - 💥自定义指令整体移除，存量内容自动迁移为规则
- **1.8.8**
    - **1.8.8-alpha.4**
        - 🐛修复 section 带换行劈出额外章节的问题 [@amazon-yu](https://github.com/amazon-yu) [issue #12](https://github.com/lovezi0/dsh-memory-palace/issues/12) [PR #13](https://github.com/lovezi0/dsh-memory-palace/pull/13)
    - **1.8.8-alpha.3**
        - 🐛修复系统提示里的记忆路径硬编码的问题 [issue #11](https://github.com/lovezi0/dsh-memory-palace/issues/11)
    - **1.8.8-alpha.2**
        - 🐛修复全新项目首次写入记忆报 ENOENT 的问题 [issue #10](https://github.com/lovezi0/dsh-memory-palace/issues/10)
    - **1.8.8-alpha.1**
        - 🔥增加工作日志有界蒸馏输入+活动主题收束+普通过滤
        - 🔥增加工作日志开关&默认预算
- **1.8.7**
    - 📦npm publish v1.8.7
    - **1.8.7-alpha.1**
        - 🐛适配 DeepSeek Harness 0.2.3-alpha.4：模型目录改由 remote.models.catalog() 提供，保留旧版回退
        - 📦schemastery peer 放宽至 3.20 线，开发依赖对齐 alpha.4
- **1.8.6**
    - 🐛修复子代理缺少会话sessionId在特定渠道导致工作日志静默不生成的问题 [@Charlie-yangjiaqi](https://github.com/Charlie-yangjiaqi) [PR #9](https://github.com/lovezi0/dsh-memory-palace/pull/9)
    - 🐛消除跨会话写错项目目录的潜在路径风险
    - 💪记忆子代理请求补 purpose 标识，使辅助调用在协议层可识别
- **1.8.5**
    - 🐛修复深色主题下插件设置保存按钮不可见的问题 [@dw1161](https://github.com/dw1161) [PR #7](https://github.com/lovezi0/dsh-memory-palace/pull/7)
- **1.8.4**
    - 📦npm publish v1.8.4
    - **1.8.4-alpha.2**
        - 🐛用户自定义指令前缀多行指令粘连修复
        - 💥移除插件用户记忆过时工具
    - **1.8.4-alpha.1**
        - 💥用户自定义指令落盘位置迁移
        - 💪memory_reorganize 指令支持中文
        - 🐛memory_reorganize 指令无效问题修复
- **1.8.3**
    - **1.8.3-alpha.2**
        - 💪超预算回显附重整门禁指引，避免 agent 多轮精简替换凑数
    - **1.8.3-alpha.1**
        - 💪调整内置system prompt
- **1.8.2**
    - 💪内置prompt剪枝优化
- **1.8.1**
    - 📦更改插件兼容性定义为 engines.dsh
    - 📦npm publish v1.8.1
    - **1.8.1-alpha.4**
        - 💪跟随官方移除 webRuntime 更改为 webStartup
        - 💪适配deepseek harness 0.2.1-alpha.1
    - **1.8.1-alpha.3**
        - 💥移除「蒸馏项目记忆」手动功能
        - 💥移除 session header 记忆按钮
        - 🔥增加会话命令 memory_reorganize *全量重整项目记忆*
        - 💪优化 memory_write 工具 prompt
        - 🐛修复 memory_reorganize 工具读取历史工作日志的问题
    - **1.8.1-alpha.1**
        - 💥移除「蒸馏会话」手动功能
        - 💥配置项 summaryMaxTokens / feedbackEnabled 删除，旧值静默失效
        - 💪优化 session header 记忆按钮样式
- **1.8.0**
    - 📦dsh peer [0.1.7 ... 0.2.0]
    - 📦npm publish
    - **1.8.0-alpha.4**
        - 💥移除 stderr log 输出
        - 💪新增不同 profiles 场景下 log文件 *详情见 [DEVELOPMENT.md](./DEVELOPMENT.md#日志落盘)*
    - **1.8.0-alpha.2**
        - 🐛修复多会话并发导致写侧串台 @sunligh91
        - 🐛删除会话分桶后遗留的三个全局状态死字段
        - 🐛修复plan 模式禁写记忆串台导致其他会话也禁写记忆
    - **1.8.0-alpha.1**
        - 💥移除插件模式与智能模式，记忆写入统一为混合模式
        - 💥配置项 memoryMode / autoCaptureErrors / dailyLogRetentionDays 删除（旧值静默失效）
        - 💥移除记忆写入总开关
        - 🐛memory文件格式错误时读取漂移的问题
        - 💪适配deepseek harness 0.1.7-rc.2
        - 💪适配deepseek harness desktop
- **v1.7.2-legacy** — dsh-memory-palace 从 v1.0.0 的基础记忆读写（防闲聊闸门、公民指令、删除工具）起步，逐步演进到 v1.7.2 的「混合模式 + 独立通道注入 + 自定义指令 + 记忆子 agent 蒸馏」，全程主线是不断增强记忆生成/注入方式，同时持续修复模式互串、工具串台、缓存堆积等稳定性缺陷。历史，见 [CHANGELOG.md](./CHANGELOG.md)
- **outdated（0.x）** — 双层 Markdown 记忆读写 / 设置页集成等 0.x 历史，见 [CHANGELOG.md](./CHANGELOG.md)

## 已知问题

- 自v1.8.6起，**Anthropic message threads 槽位与主对话共享**——记忆子代理复用主会话的 `sessionId`（用于网关路由与服务端提示缓存分桶），因此当模型路由到 Anthropic 官方端点并启用 message threads 时，子代理请求会占用主会话的 thread 槽位。前缀不匹配时 SDK 自动降级为新建 thread，**不会串内容、不影响输出正确性**，最坏情况是多一次 thread 创建开销。当前无修复计划。

## 参考与致谢

本插件开发深度参考了以下两个开源项目（本包实现为各自机制的简化落地，不含其完整功能）：

- **[dsh-better-sidebar](https://github.com/omdsh-dev/DSH-better-sidebar)**
- **[dsh-sideband](https://github.com/ishuowang/dsh-sideband)**

## License

[MIT](./LICENSE)
