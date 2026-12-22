# LifeLog

单机日记。浏览器和导出文件均为明文，请保管好设备和备份。详见 [本地版需求](PRD.md)、[架构](ARCHITECTURE.md)、[进度](TASKS.md)。

## 日常使用

已有构建产物时运行 npm start，在同一浏览器访问 http://127.0.0.1:4181/ 。首次从源码使用时先运行 npm ci 和 npm run build。端口冲突时不会切换地址。仅在本机使用，勿转发到公网。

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

## ZIP 导入和导出

在设置中选择导出 ZIP。每个 YYYY-MM-DD 文件夹包含原始日记.md，有已保存的总结时另含 AI总结.md。同日多条之间用 Markdown 分隔线分开。根目录 index.json 记录文本长度、记录时间和总结过期状态。请保持原 ZIP 完整，编辑阅读副本会破坏导入索引。

仅导出当前已保存版本，未保存草稿、预览、已移除内容的历史版本和模型配置不导出。若修改原文后尚未更新总结，将保留上次总结。ZIP 和解压内容分别限制为 64 MiB，最多 20000 天。导入时使用设置中的选择文件，核对预览，再确认导入。相同日期跳过，既有内容和草稿不被覆盖。可用另一浏览器试导入后再清理旧设备。

生产版在 localhost 或 HTTPS 联网首开并完成缓存后可离线使用。浏览器安装菜单或 iOS Safari 分享菜单可添加到主屏幕。实际设备安装、模型连通和恢复请先用虚构数据验证。
