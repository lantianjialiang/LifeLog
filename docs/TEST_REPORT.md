# 验证记录

仅合成输入。AC01–AC12 均未验收。真机、真实 GitHub 配置、AI 网关部署、连通性及用户密钥均待人工验证。自动化 WebKit 不代表 iPhone。

后续逐项记录日期、设备与版本、合成输入、操作、预期与实际、状态、缺陷编号。

## T00

2026-12-21 Windows，Node 22.24.0，npm 10，Playwright 1.66.1，Chrome 与 WebKit 27.2。干净目录 npm ci 成功，dev HTTP 200，lint、typecheck、test 3/3、build、secrets、test:e2e 2/2（preview）通过。修复 Windows 换行、URL 导入和 WebKit 缺失后复测。合成令牌可拦截且不回显。npm audit --audit-level=high 通过，Workbox 构建链 4 项中危，自动修复无效。CI 未远程运行。文件清单用 git show --name-only 对应任务提交查看。

## T01

同日同环境。src/app、src/domain/dates.ts、tests/unit/dates.test.ts、tests/e2e/app.spec.ts、README。lint、typecheck、build、secrets 通过，test 5/5，test:e2e 4/4。320 与 1440 宽度键盘导航无溢出。覆盖午夜、时区、闰年和非法日期。锁页仅为路由。

## T02

同日同环境。vite.config.ts、index.html、public/icon-*.png、src/app、tests/e2e/offline.spec.ts、README。lint、typecheck、build、secrets 通过，test 5/5，test:e2e 6/6。两引擎断网重载、缓存白名单通过。实际升级切换及真机安装待人工验证。

## T03

同日同环境。src/domain/schema.ts、src/domain/graph.ts、tests/unit/graph.test.ts、README。修正格式后 lint、typecheck、build、secrets 通过，test 10/10，test:e2e 6/6。合成修订验证多头、合并、墓碑、乱序及错误路径。仅校验结构，无加密能力。T04 按要求排除，T05–T24 直接或间接依赖它，未验收。

## 单机 T05 2026-12-22

Windows Node 22.24.0 Chrome + WebKit，合成数据。lint、typecheck、build、secrets 均通过。test 10/10，test:e2e 6/6。重开草稿、并发拒绝、历史和事务回滚通过。删除已取消的密文结构与对应测试。

## 单机 T07 2026-12-22

Windows Node 22.24.0 Chrome + WebKit，合成数据。lint、typecheck、build、secrets 均通过。test 10/10，test:e2e 8/8。修复 lint 全角空格后双引擎验证离线重开草稿、保存、修改、恢复和搜索。

## 单机 T13 2026-12-22

Windows Node 22.24.0 Chrome + WebKit，合成数据。lint、typecheck、build、secrets 均通过。test 12/12，test:e2e 8/8。模拟成功、无效响应和 429，验证外部地址拒绝。实际本机服务待人工验证。

## 单机 T11 2026-12-22

Windows Node 22.24.0 Chrome + WebKit，合成数据。lint、typecheck、build、secrets 均通过。test 15/15，test:e2e 10/10。修正 ZIP 依赖清空字段导致的扫描误报，保留全包扫描。双引擎离线下载及新配置恢复、重复导入、异常归档测试通过。

## 单机 T30 2026-12-22

Windows Node 22.24.0 Chrome + WebKit，合成数据。lint、typecheck、build、secrets 均通过。test 16/16，test:e2e 10/10。跨月、多条、旧归档和新浏览器恢复通过。

## 单机 T31 2026-12-22

Windows Node 22.24.0 Chrome + WebKit，合成数据。lint、typecheck、build、secrets 均通过。test 17/17，test:e2e 12/12。修复导航名称歧义后，模拟接口验证连接、取消、提示词和密钥刷新清除。真实接口待人工验证。

## 单机 T32 2026-12-22

Windows Node 22.24.0 Chrome + WebKit，合成数据。lint、typecheck、build、secrets 均通过。test 17/17，test:e2e 14/14。320 和 1440 宽度导航回归，跨周选择、记录天数、标签、连接状态通过。另检查 390 和 1240 宽截图。

## 单机 T33 2026-12-22

Windows Node 22.24.0 Chrome + WebKit，合成数据。lint、typecheck、build、secrets 均通过。test 19/19，test:e2e 16/16。核验逾期与推迟、逐日决策、合并、历史、重复导入、并发与草稿保护。

## 单机 T34 2026-12-22

Windows Node 22.24.0 Chrome + WebKit，合成数据。lint、typecheck、build、secrets 均通过。test 19/19，test:e2e 22/22。修复周历选中底色和 WebKit 离线搜索焦点竞态后全量通过。390×844 和 1280×800 画板截图见 docs/screens。月度总结使用合成响应核验三天门槛、取消及限定月份。真实模型及真机待人工验证。
