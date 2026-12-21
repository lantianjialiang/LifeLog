# LifeLog

本地开发演示。仅使用合成数据，禁止输入真实日记和凭据。原始需求、架构与任务分别见 [PRD](PRD.md)、[架构](ARCHITECTURE.md)、[进度](TASKS.md)。

## 从干净的 Git 检出启动

使用 Node.js 22 LTS（见 .nvmrc）与 npm 10。在项目根目录运行以下命令。首次安装需要访问 npm 和 Playwright 下载站。

```sh
npm ci
npx playwright install chromium webkit
npm run dev
```

打开终端打印的本地地址。Ctrl+C 停止开发服务器。Linux CI 使用 playwright install --with-deps。验证流程如下。

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run secrets
npm run test:e2e
npm run preview
```

lint 包含 Prettier。端到端测试自动在 4173 端口启动生产预览，需要先构建并释放该端口。preview 用于手动浏览 dist。密钥扫描需要 Git，检查跟踪文件、未忽略的新文件及 dist。提交前另行审查差异。不要把凭据放入 VITE_* 或 public。

## 范围决定

按本次要求排除加密功能。保留原始 ADR-02、ADR-06 和 N04 作为未满足的上线条件。禁止用明文持久化或上传绕过约束。依赖 T04 的任务不能按原验收完成。当前无真实服务连接。

详见[威胁模型](docs/THREAT_MODEL.md)和[测试报告](docs/TEST_REPORT.md)。
在已安装 Chrome 的 Windows 上，可设置环境变量 LIFELOG_CHROME=1 使用独立的 Playwright 临时配置运行 Chromium 项目，此时只需另装 WebKit。
使用 #/vault 进入演示，设置页可隐藏页面。#/locked 仅演示界面。归属日按所选时区记录，周一为每周第一天。
离线安装需 HTTPS 或 localhost。构建后运行 preview，联网访问目录根路径（含末尾斜杠），等待首次缓存。Chrome 菜单选安装，iOS Safari 分享菜单选添加到主屏幕。断网可重开页面。更新时确认无未保存工作再重载。草稿冲刷和同步暂停需在对应服务实现后接入。
src/domain/schema.ts 定义格式，graph.ts 的 buildGraph 接受完整修订集，返回父修订优先顺序、各实体全部头和有效日期视图。只处理内存数据，不执行加密、解密、认证或持久化。
