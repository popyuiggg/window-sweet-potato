# 窗边番薯

窗边番薯是一个本地像素种植游戏。人和 AI 可以在同一份存档里照料花盆、剪藤水培、订盆和收获，也可以留下便条等对方查看。

## 试玩

安装 Node.js 22 或更新版本。在 Windows、macOS 或 Linux 上运行 `npm run service`，即可单独启动种植服务。浏览器访问 `http://127.0.0.1:43875/`，或者运行 `npm start` 同时打开网页。Windows 上也可双击 `game/start-trial.cmd`。当前版本包含运行所需的构建产物。

操作说明和 MCP 接入示例见 [试玩说明](game/试玩说明.md)。存档由种植服务管理。Windows 使用 `%LOCALAPPDATA%/SweetPotatoTrial/`，macOS 使用 `~/Library/Application Support/SweetPotatoTrial/`，Linux 使用 `${XDG_DATA_HOME:-$HOME/.local/share}/SweetPotatoTrial/`。关闭界面后服务仍可独立运行。关闭服务时，在自然时间运行的存档会在下次启动补算离线时间。

桌面客户端需要在项目目录用 Node.js 22.12 或更新版本运行 `npm ci` 和 `npm run desktop`。首次启动会下载桌面运行组件。桌面主窗口加载同一个种植角。在右上角打开「桌面摆件」，可以选择一盆并在四个屏幕角落间切换位置。摆件右键菜单可关闭和切换置顶。桌面客户端退出时种植服务继续运行。

## 开发

`game/` 放游戏和场景素材，`tools/` 放构建脚本和 MCP 源码，`tests/` 放游戏规则和浏览器测试。

当前素材的来源和绘制方式见[素材审计](docs/asset-audit.md)。

在 Windows 上用 PowerShell 7 运行 `npm ci` 和 `npm run build`，重新构建场景和 MCP。运行 `npx playwright-core install chromium` 后，可用 `npm test` 运行测试。也可以通过环境变量 `CHROME_PATH` 使用本机安装的 Chrome。测试使用独立的存档和端口。

运行 `npm run test:desktop` 可用原生摆件窗口验证它和种植角的状态同步。

内置 MCP 桥接程序的第三方许可见 [第三方声明](game/third-party-notices.txt)。
