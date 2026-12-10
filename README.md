# 窗边番薯

窗边番薯是一个本地像素种植游戏。人和 AI 可以在同一份存档里照料花盆、剪藤水培、订盆和收获，也可以留下便条等对方查看。

## 试玩

安装 Node.js 22 或更新版本。Windows 上可双击 `game/start-trial.cmd`，也可以在仓库根目录运行 `npm start`。浏览器访问 `http://127.0.0.1:43875/`。当前版本包含运行所需的构建产物，可直接启动。

操作说明和 MCP 接入示例见 [试玩说明](game/试玩说明.md)。本地存档由游戏服务管理，Windows 默认保存在 `%LOCALAPPDATA%/SweetPotatoTrial/`。

## 开发

`game/` 放游戏和场景素材，`tools/` 放构建脚本和 MCP 源码，`tests/` 放游戏规则和浏览器测试。

当前素材的来源和绘制方式见[素材审计](docs/asset-audit.md)。

在 Windows 上用 PowerShell 7 运行 `npm ci` 和 `npm run build`，重新构建场景和 MCP。运行 `npx playwright-core install chromium` 后，可用 `npm test` 运行测试。也可以通过环境变量 `CHROME_PATH` 使用本机安装的 Chrome。测试使用独立的存档和端口。

内置 MCP 桥接程序的第三方许可见 [第三方声明](game/third-party-notices.txt)。
