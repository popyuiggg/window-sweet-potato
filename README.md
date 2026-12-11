# 窗边番薯

窗边番薯是一个本地像素种植游戏。人和 AI 可以在同一份存档里种番薯、剪藤水培、收获和留言。桌面客户端还能把种植角中的一盆番薯放到电脑桌面上。

## 开始玩

先安装 Node.js 22 或更新版本。以下命令在仓库根目录执行。

**网页版**运行 `npm start`，程序会启动种植服务并打开浏览器。默认地址为 `http://127.0.0.1:43875/`。Windows 也可双击 `game/start-trial.cmd`。网页版所需的构建产物已随仓库提供。

**桌面客户端**用 Node.js 22.12 或更新版本，运行以下命令。`npm ci` 会安装 Electron 等依赖。默认采用本地运行，客户端会连接或启动同机种植服务。

```sh
npm ci
npm run desktop
```

**macOS 试玩包**支持 macOS 13 或更新版本。解压后双击「窗边番薯.app」即可开始。包内附带运行环境，也可以双击同目录的「启动种植服务.command」打开网页版。默认存档目录为 `~/Library/Application Support/SweetPotatoTrial/`。

- [游戏说明](game/试玩说明.md)从第一盆、照料和收获讲到桌面摆件和留言板。
- [服务端与桌面连接配置](docs/service.md)包含启动命令、端口、存档目录、局域网与排查步骤。
- [MCP 接入](docs/mcp.md)包含默认及自定义存档的配置示例，以及可用工具。

## 开发

`game/` 放游戏和场景素材，`tools/` 放构建脚本和 MCP 源码，`tests/` 放游戏规则和浏览器测试。

当前素材的来源和绘制方式见[素材审计](docs/asset-audit.md)。

运行 `npm ci` 和 `npm run build` 可重新构建场景和 MCP。运行 `npx playwright-core install chromium` 后，可用 `npm test` 运行测试。也可以通过环境变量 `CHROME_PATH` 使用本机安装的 Chrome。测试使用独立的存档和端口。

运行 `npm run test:desktop` 可验证桌面连接设置、原生摆件及其与种植角的状态同步。

在 Mac 上安装 Xcode 命令行工具，运行 `npm ci` 和 `npm run package:macos`，可在 `dist/` 生成与当前 Node.js 架构对应的 ZIP 和 SHA-256 校验文件。包内含 `.app`、独立种植服务、MCP 和运行环境。打包脚本会先重新构建游戏产物，并为 `.app` 生成本机测试用的临时签名。

在 Windows x64 上可执行 `npm run package:windows`，在 `dist/` 生成免安装 ZIP 和 SHA-256 校验文件。包内含图形客户端、独立种植服务、MCP 和运行环境。先按上述步骤构建运行产物，再打包。

内置 MCP 桥接程序的第三方许可见 [第三方声明](game/third-party-notices.txt)。
