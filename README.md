# LifeLog

单机日记。浏览器和导出文件均为明文，请保管好设备和备份。详见 [本地版需求](PRD.md)、[架构](ARCHITECTURE.md)、[进度](TASKS.md)。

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

Windows 已安装 Chrome 时可设置 LIFELOG_CHROME=1 使用其临时测试配置，仍需安装 Playwright WebKit。请固定使用同一浏览器、配置和地址（包括端口），开发与预览地址的数据互相独立。
今日页可选择日期、新增和编辑多条日记，输入停顿 500 毫秒后保存草稿。看到本地已保存才表示已正式写入。移除或修改后可恢复整日历史。日历支持跨日期搜索，回顾显示往年同日。
保存原文后可在 AI 总结框粘贴并保存，也可展开本机模型，填写本机服务的 /v1 地址和已安装的模型名。需允许本页面来源访问。无需密钥，地址与模型名保存在本地。确认后发送当日全部已保存原文，90 秒超时。未保存预览不会导出，切换日期或修改原文前请先保存总结。
