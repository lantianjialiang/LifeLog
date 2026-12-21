# LifeLog — AI Coding 执行任务清单

版本 1.0 | 2026-12-21  
配套：PRD.md（R01–R12、N01–N09、AC01–AC12）及 ARCHITECTURE.md（技术契约）。

## 0. 给 Cursor / Claude Code / Codex 的执行说明

把三份文档放入空项目根目录（或 docs/，在根 README 指明）。在项目根启动 AI 编程工具，每次仅执行一个任务编号，先读取三文档及现有项目文件，再修改、测试、必要时更新说明。使用独立分支或逐任务 Git commit；只勾选真实通过的任务。禁止真实日记及凭据进入 fixture、Git、日志、环境变量前端打包或测试报告。不要自行改变加密/数据格式/同步决策；发现冲突先说明并提出 ADR。不要把模拟演示当作实现成功。

可复制给 AI 的启动指令：
> 阅读 PRD.md、ARCHITECTURE.md、TASKS.md。仅执行 T00，然后逐个按依赖完成未勾选任务；实现之前简述变更计划，实现后运行该任务的测试、lint、typecheck、build（适用时）、报告文件清单、命令结果和未解决问题。不要跳过失败测试、不要使用真实凭据、不要用假数据冒充真实 API。每个任务通过才勾选 TASKS.md，并提交小步 Git commit（如果仓库允许）。涉及真机、真实 GitHub 配置、AI 网关部署、用户密钥的步骤标记“待人工验证”，不得代替用户填写。
 
### 全局 Definition of Done
- TypeScript strict；ESLint、格式检查、unit/integration test 与 production build 成功。
- 有可重复测试（最少 happy path + failure path），错误 UI 可读；业务规则与类型/运行时 schema 一致。
- 无未处理 promises、硬编码凭据、危险 HTML、自动数据删除或自动明文上传；日志及测试快照脱敏。
- UI 桌面/手机适配、键盘操作、空状态、离线状态、加载/错误反馈完整。
- 每阶段更新 README/相关文档；用户能运行 npm ci、npm run dev、npm run build、npm run test、npm run test:e2e。
- 安全与恢复未验收前，只允许使用虚构内容。任务估时须由实施者结合环境决定，不承诺几天上线。

## Phase A — 工程骨架（演示环境）

### T00 — 项目初始化与约束（无依赖；R10）
- [ ] 本任务已完成并通过验收
- 创建 React + Vite + TypeScript strict、Tailwind、ESLint/Prettier、Vitest、Playwright、Dexie、Zod、Router、PWA 插件。
- 依照 ARCHITECTURE 目录搭骨架；锁定实际依赖、Node LTS 要求，建立 .gitignore、README、docs/THREAT_MODEL.md、docs/TEST_REPORT.md。
- npm scripts: dev/build/preview/lint/typecheck/test/test:e2e；CI 仅用合成 fixtures，检查密钥泄漏。
- 验收：空目录按 README npm ci 后所有基础命令成功；git 有 lockfile，无密钥。

### T01 — 四页 Shell 和日期工具（依赖 T00；R02/R05/R08/R12）
- [ ] 本任务已完成并通过验收
- 今日、日历、回顾、设置；HashRouter、移动底栏/桌面侧栏、安全区、主题、无障碍焦点；首次 vault route 和锁页。
- 日期工具处理用户 day、UTC recordedAt、时区以及周/月/年；用手工可控时钟测试午夜、时区切换、闰日。
- 验收：320px 与 1440px 视口均无横向溢出；四入口可键盘导航；日期测试通过。示例数据仅测试模式。

### T02 — PWA 安装与缓存壳（依赖 T01；R10/N03）
- [ ] 本任务已完成并通过验收
- 正确 manifest、icon、scope/base/standalone；Workbox 只缓存静态 shell；对 API/图片/导出禁缓存。
- 离线页/更新提示/版本确认流程；后续接入草稿 flush 检查；写安装说明。
- 验收：联网首开后断网重载壳可运行；检查 Cache Storage 无 API 数据；Playwright Chromium/WebKit；真实 iPhone 留 T23。

## Phase B — 加密库和本地记录（安全核心）

### T03 — 数据 schema、修订图（依赖 T00；R02/R07/N04）
- [ ] 本任务已完成并通过验收
- 定义并验证 Revision、EntryBody、AttachmentBody、DerivativeBody、ReviewBody、VaultHeader、Envelope、SourceRef 与 typed errors。
- 构建 DAG、头计算、有效日期视图、墓碑、父依赖拓扑排序、非法边/循环/重复 ID 检测。
- 验收：同日多个条目、同 entity 多头、墓碑+新增、多头合并、乱序导入、非法父引用的单位测试。

### T04 — Web Crypto 实现（依赖 T03；R01/R11/N04）
- [ ] 本任务已完成并通过验收
- PBKDF2 参数化 KEK、随机 DEK、AES-GCM wrap/unlock、AAD 固定编码、iv 随机、分块加解密、加密 secrets 和 drafts。
- 管理 DEK 内存引用及异常；明确错口令、格式不支持、认证失败；测试 KDF 时间及上限。
- 验收：独立已知 Web Crypto 向量和 round-trip；中文/emoji、二进制、不同对象 IV、错口令、篡改 AAD/tag、随机 ID 重绑定全部符合预期；不持久化明文/Key。

### T05 — Dexie 持久化及事务（依赖 T03/T04；R02/R07/N04/N06）
- [ ] 本任务已完成并通过验收
- 建立架构表和版本号；加密在写事务外，事务同时落对象+outbox，故障回滚；draft 存储加密；校验对象大小、UUID。
- 对象不可变、重复写入仅允许完全相同字节；单写入协调器/跨标签控制；配额检查、persist 请求和迁移失败策略。
- 验收：fake-indexeddb 事务注入异常、重开后队列持久、重复对象、配额失败 UI 不丢编辑内容；检查表无明文。

### T06 — 创建、解锁、锁定 UI（依赖 T01/T04/T05；R01/R11）
- [ ] 本任务已完成并通过验收
- 创建强口令、确认、风险说明，解锁、自动/手动锁定，敏感状态清除和取消请求的全局钩子；本地口令修改（未连接 remote）。
- 明文状态只在 unlocked session；错误口令不破坏旧库；首次打开无远端也能使用。
- 验收：刷新需口令、禁止未解锁读写、失焦超时按架构锁定、明文状态和 Blob URL 清除；错口令和超时测试。remote 改密 T17。

### T07 — 今日记录、草稿、历史（依赖 T05/T06；R02/R03）
- [ ] 本任务已完成并通过验收
- 编辑自由长文、日期选择、随手多条、保留历史、软删除/恢复；普通 textarea 支持系统听写；提示 400KiB 单条上限及拆条方式。
- 500ms 防抖、保存时 flush，对输入 revision 防竞态；事务成功后显示“本地已保存”；失败保留编辑区，更新 PWA 前确认未保存。
- 验收：输入中断恢复草稿；多条保存、重启、补写、撤销/修订、删除恢复；断网全部可用；iPhone 真实键盘听写 T23。

### T08 — 照片、加密附件块（依赖 T04/T05/T07；R04）
- [ ] 本任务已完成并通过验收
- 文件选择/相机提示、MIME/字节检查、25MiB 提示、原图 hash/分块/manifest；附件先提交，entry 引用；按需解密 Blob，HEIC 不支持预览时保留文件。
- 兼容 JPEG/PNG；可选生成 EXIF-free AI 副本；禁止 SVG/HTML 渲染；失败清晰说明。
- 验收：原图导出哈希一致、缺块检测、加密块大小及上限、预览释放、保存中断不显示损坏引用、离线可用。

### T09 — 日历、搜索、历史阅读（依赖 T07/T08；R05/N02）
- [ ] 本任务已完成并通过验收
- 月历标记真实日记、年月跳转、时间线、原始历史版本、关键词搜索及分页；索引只在内存，锁定清除。
- 加载懒渲染及大数据合成 fixture；中文/英文/emoji 搜索、特殊字符、日期边界、回收站过滤。
- 验收：真实匹配准确、记录链接可回源；18,265 条合成记录的性能测试（记录设备及指标，偏差需优化/解释）。

**Gate B**：演示数据可以完整本地记录、重启、解锁；不得使用真实数据，直到加密导出/恢复完成。

## Phase C — 独立备份与 AI

### T10 — 加密 ZIP 导出和恢复（依赖 T05/T08；R09/N07）
- [ ] 本任务已完成并通过验收
- 实现 header/envelope/manifest ZIP，包含全历史与附件；强制草稿先确认。恢复 staging、hash/AAD、DAG/附件验证、vault ID/空间检查、确认后提交。
- 不包含 credentials；限制路径、文件数、压缩/解压大小；大档案资源不足需明示不能完成。
- 验收：空库/已有库正确恢复，错口令/坏密文/缺块/zip slip/未知 schema 不覆盖；逐字节比对原图、历史和回顾 fixture。

### T11 — 明文 Markdown 导出（依赖 T09/T10；R09）
- [ ] 本任务已完成并通过验收
- 日期目录、时间线 raw.md、可选衍生结果、附件相对链接、回顾、可选历史；安全名称、UTF-8。
- 明文风险确认，不写明文临时 DB 或 Cache；导出成功后可用普通编辑器阅读。
- 验收：ZIP 路径合法、原文完整、附件 hash 一致、凭据不在任何 ZIP 中；Windows 手动解压验证。

### T12 — AI 服务设置与 adapter（依赖 T06；R06/R11）
- [ ] 本任务已完成并通过验收
- 输入 Base URL、model、vision model、提示词、连接模式；凭据只在 session 或显式加密记住；合成样本测试。
- HTTPS 验证、CORS 友好错误、fetch redirect:error/cache:no-store、AbortController、超时、response schema、状态码映射及保守输出预算。
- 推荐 gateway 模式，直接 BYOK 仅显示风险/条件后启用；不默认允许官方 OpenAI 长期 key。实现可选独立 gateway 示例：服务端 secret、鉴权、固定 upstream/model allowlist、限频、体积限制、拒绝任意 URL 转发、禁日志内容。记录部署安全限制。
- 验收：MSW/mock 200/401/429/5xx/JSON 无效/假兼容/超时/取消；检查请求不包含 GitHub PAT；真实 AI 测试 T23，禁泄露私钥。

### T13 — AI 整理、摘要、标签与预览（依赖 T07/T09/T12；R06）
- [ ] 本任务已完成并通过验收
- 当日源快照选择、发送范围/提供方确认（变更需再次确认）、提示词版本、整理/摘要独立生成。
- 校验 JSON schema、内容大小、来源绑定；预览编辑、保存衍生修订、stale 标识；取消或失败不改原始记录。
- 验收：长文保留原样，AI 报错及拒绝发送时无网络/无内容丢失；检测原文修改时过时；模型输出含 HTML/提示注入文字不执行。

### T14 — 手写 OCR（依赖 T08/T12/T13；R04/R06）
- [ ] 本任务已完成并通过验收
- 原图和脱元数据的缩放副本，视觉能力检测；确认发送图像；输出与原图并列，无法识别标记、用户纠正。
- 保存 OCR derivative 与准确源引用，搜索索引包含用户确认文字。
- 验收：无 vision model、模型失败、模糊字迹、用户取消、HEIC 无法预览均可正常保留原图；fixture 图像测试确认发送的数据不是全量原图；原图 hash 不变。

**Gate C**：独立备份恢复演练通过、AI 不覆盖原文。本阶段仍需要安全审查、私有仓库同步和真机验证后才使用真实数据。

## Phase D — GitHub 加密备份与多设备恢复

### T15 — GitHub REST 客户端及配置（依赖 T06/T10；R07/R11）
- [ ] 本任务已完成并通过验收
- 设置 owner/repo/branch/token，检查 private、branch、权限、header；仅专用仓库，禁止用代码仓库或 public。
- REST refs/commits/trees/contents、Base64、path 编码、真实 API 状态映射；完整 tree 遍历与 truncated fallback；固定快照读取。
- 生成初始化引导和 fine-grained PAT 配置说明；首连远端已有库必须恢复，禁止静默覆盖。
- 验收：mock private/public、404、401、权限 403、限流、truncated、不同 vault 头及 branch；日志无 token，API URL 无凭据。

### T16 — Sync engine、outbox、恢复（依赖 T03/T05/T10/T15；R07/N06/N07）
- [ ] 本任务已完成并通过验收
- 实现 single-flight、前台/online/manual 触发；拉固定快照校验 staging、topological push、1s 写间隔、CAS create、ack 持久化、退避及重启。
- 请求已成功却响应丢失：GET 同路径 bytes 比对再 ack；不同 bytes 隔离，绝不覆盖。缺远端已见对象/被改 public/不同 header 停止；冲突、配额、损坏等状态独立显示。
- GitHub 恢复流程先验数据完整性，激活前显示报告；凭据不进入 restore 数据。
- 验收：模拟断网→保存→前台恢复→上传；设备重启；PUT response lost、重复 retry、5xx、限流、401、远端删除；从模拟远端恢复所有字节。

### T17 — 多设备冲突与远端改口令（依赖 T03/T16；R01/R07）
- [ ] 本任务已完成并通过验收
- 同日不同 entry 合并；同 entry heads 列出双方，显示原文/附件/删除，用户选择或编辑 merge，parents 全头；非当前头再次到达继续冲突。
- header 使用 SHA CAS、变更 keyEpoch 和新 wrap、失败处理/重新读取；远端存在时仅在线改口令，说明旧历史可信边界。
- 验收：两 profile 同日新增、同条并发、删除/编辑、多头解决再同步、改密两设备、header 409 及响应丢失；冲突不得 last-write-wins。

### T18 — 真实 GitHub 测试仓库演练（依赖 T15–T17；R07/N04/N06/N07）
- [ ] 本任务已完成并通过验收
- 人工建立专用合成数据 private repo，最小权限 PAT 手动输入；不在代码/日志存真实 token。
- 使用 Windows/iPhone 或两个隔离 profile：备份、恢复、断网、冲突、照片、重试；检查所有提交中没有明文日记、日期文件名、token；public 检查使用另一空公开仓库（不得改变真实数据仓库可见性）。
- 验收：两端 hash/条目/历史一致；测试报告记录脱敏证据、状态及实际 API 版本，人工可撤销测试 token。

## Phase E — 回顾和长期使用

### T19 — 历史上的今天（依赖 T09；R08）
- [ ] 本任务已完成并通过验收
- 在本地选择 month/day，降序显示过去各年摘要/原文；2/29 精确匹配；点击回到历史条目。
- 验收：无记录、跨年、闰年、有删记录、已过时摘要都正确；离线可用。

### T20 — AI 日期范围回顾（依赖 T12/T13/T19；R08）
- [ ] 本任务已完成并通过验收
- 周/月/年+自定义日期，输入问题、来源选择、范围预览；按 token/日期分批，checkpoint 加密，分段结果再汇总，引用限定在批准源 IDs。
- 可取消/断线重试；用户确认编辑后存 review revision；显示源日期/链接及 stale；恢复未完成任务前重新确认发送。
- 验收：大范围分批、单条超限提示、无数据不发请求、无效引用拒绝、取消后不自动继续、回顾导出/同步与恢复。

### T21 — 设置、安全帮助和归档 UX（依赖 T10–T20；R12/R11）
- [ ] 本任务已完成并通过验收
- 设置 AI/GitHub 测试、同步状态与手动触发、最近成功时间、空间估计、导出/恢复、锁定和改密；提供“本地/远端均加密”和“AI 明文发送”区别。
- docs/RECOVERY.md：密码保管、丢失设备、token 过期、GitHub 账号不可用、旧口令历史、存储清除、导出、迁移、复原步骤。
- 验收：未配置、失败、待传、冲突、过期、额度不足各状态提示有行动选项；无打卡压力、无自动删除。

## Phase F — 上线与质量门槛

### T22 — 安全审查及可靠性（依赖 T21；R11/N01–N09）
- [ ] 本任务已完成并通过验收
- 检查源代码/bundle/IndexedDB/Cache/GitHub/日志/ZIP 无明文秘密；CSP、safe Markdown、MIME、ZIP bomb、ID/AAD 篡改、依赖审计，完善 threat model。
- 测试 locked state、后台回前台、AI late response、SW 更新、多个 tab 写入、迁移/恢复错误、配额、GitHub privacy/限流。
- 性能 N01/N02 记录 p95 与样本；压测 10 年条目，附件按需加载；无未解释的性能和数据一致性错误。
- 验收：所有自动测试、静态检查过；修复重要漏洞或阻止上线；标注残余客户端 XSS、供应链、明文 AI、元数据风险。人工/外部安全评审建议，不能声明已审计。

### T23 — iPhone / Windows 真机与 AI 连通测试（依赖 T18/T22；R03/R04/R06/R10）
- [ ] 本任务已完成并通过验收
- Windows 11 Edge、Chrome；iPhone iOS 26.1 Safari + 主屏幕 standalone。记录实际系统/浏览器版本。
- 安装、系统中文听写、选择/拍照、键盘遮挡、离线保存、杀掉后重启、锁定、导出/导入、同步及双设备冲突。
- 用户批准的真实兼容 AI 网关/厂商（仅虚构数据）测试 text/vision、CORS、模型选择、超时/断网；如网络不可达必须保留离线功能。

- 验收：真实设备测试清单全过；模拟 WebKit 不算真机；没有设备时标“未验证”、不要假装完成。若服务不支持视觉，禁用 OCR 并提供明确配置指引，此时完整 OCR 验收仍待完成。

### T24 — 发布、恢复演练及移交（依赖 T22/T23；全部需求）
- [ ] 本任务已完成并通过验收
- 部署源码与密文数据分别的仓库；HTTPS、CSP、正确 manifest/base、CI 只发布静态资产；可选独立受控 AI 网关。
- 以全新浏览器/设备执行 GitHub 恢复和独立 ZIP 恢复，包含历史、附件及回顾；切断 AI/GitHub 仍可写。
- README：安装、首次建库、备份、AI 配置、失败排查、密码/私有 repo 风险；记录已知限制。
- 验收：AC01–AC12 全部真实或注明未通过；没有关键安全/恢复阻塞才可开始存私人日记；交付源码、lockfile、测试与文档、部署指南，不交付任何私钥。

## 需求→任务→验收追踪矩阵
| PRD | 实施任务 | 验收 |
|---|---|---|
| R01 | T03–T06, T17 | AC01, AC07, AC09 |
| R02 | T03,T05,T07,T09,T17 | AC01,AC02,AC06,AC12 |
| R03 | T07,T23 | AC02 |
| R04 | T08,T14,T23 | AC02,AC03,AC07 |
| R05 | T01,T09 | AC08 |
| R06 | T12–T14,T23 | AC03,AC11 |
| R07 | T10,T15–T18 | AC04,AC05,AC06,AC07,AC12 |
| R08 | T19,T20 | AC08 |
| R09 | T10,T11,T24 | AC07,AC10 |
| R10 | T00–T02,T07,T23,T24 | AC01,AC09 |
| R11 | T04,T06,T12,T15,T22 | AC03,AC04,AC07,AC09,AC11 |
| R12 | T01,T21,T24 | AC05,AC07,AC12 |

## 发布前人工验收清单 (AC01–AC12)
逐条在 docs/TEST_REPORT.md 保存日期、设备、合成测试输入、步骤、预期、实际、通过/失败/未验证、对应缺陷编号。任何失败保留未勾选。
- [ ] AC01 断网创建、保存长文、重启；
- [ ] AC02 真机语音、照片、补写和跨午夜；
- [ ] AC03 AI 失败、取消、预览、原文不可变；
- [ ] AC04 GitHub private + 密文 + 泄漏检查；
- [ ] AC05 队列重试、中断响应、401、429；
- [ ] AC06 两设备并发与 tombstone 冲突；
- [ ] AC07 新设备恢复、坏密码/损坏/缺块；
- [ ] AC08 日历搜索与 AI 来源可追溯；
- [ ] AC09 锁定、更新、空间不足、缓存审计；
- [ ] AC10 明文 Markdown ZIP 独立阅读；
- [ ] AC11 发送同意、端点、安全凭据与连通测试；
- [ ] AC12 删除/恢复/历史/同步一致性。
 
## 用户需要亲自准备（不需要交给 AI 密钥）
1. GitHub 账号、独立私有仓库和限定其 Contents 权限的 PAT（初始化 branch），自行输入 App。
2. 强加密口令、可信密码管理器、独立硬盘备份位置。忘记口令不可恢复。
3. 自选 AI 模型/网关、独立受限 API key（建议服务端保管），明确允许其接收选择的日记内容。
4. iPhone 和 Windows 真机测试；网络受限时切回离线模式。
5. 初期准备一组虚构照片和日记，所有验收先用假数据。

## 可选后续任务（V1.1，不阻塞 V1）
- [ ] T25 Markdown 历史导入（预览、去重、原文件保留、避免明文长期持久化）
- [ ] T26 随机记忆、标签字典、年度回忆录/PDF（来源可追溯）
- [ ] T27 用户主动录音与转写（明确同意、音频加密和大小管理、原始音频可选保留）
- [ ] T28 本地语义检索与可选本地模型（单独评估浏览器资源与隐私）
- [ ] T29 长期对象数量及仓库规模策略（经新 ADR 设计快照压缩、分卷备份、密钥轮换，禁止自动丢历史）

## 参考
- GitHub Contents API: https://docs.github.com/en/rest/repos/contents
- iPhone 听写: https://support.apple.com/guide/iphone/dictate-text-iph2c0651d2/ios
- Web Crypto: https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API
- OpenAI API Key 安全: https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safety

本清单尚未执行；未勾选表示待开发或待验证。
