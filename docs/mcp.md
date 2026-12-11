# MCP 接入

MCP 桥用本地 stdio 与 AI 客户端通信，再连接同机种植服务。它与玩家共用服务存档。以下示例适用于使用 `mcpServers` 配置格式的客户端。使用表单配置时，按同样的命令、参数和环境变量填写即可。

## 默认目录

1. 安装 Node.js 22 或更新版本。在仓库根目录运行 `npm run service`，或从桌面客户端的「本地运行」启动服务。
2. 添加以下 MCP 配置。将 `args` 中的路径改成自己电脑上 `game/mcp.mjs` 的绝对路径。客户端找不到 `node` 时，可将 `command` 填成 Node.js 可执行文件的绝对路径。
3. 重新加载 MCP 配置。在 AI 对话框里说「读一下窗边番薯的花园和留言板」，确认返回的是同一份存档。

```json
{
  "mcpServers": {
    "sweet-potato-trial": {
      "command": "node",
      "args": ["C:/Games/window-sweet-potato/game/mcp.mjs"]
    }
  }
}
```

使用 macOS 试玩包时，可以直接把 `command` 设为 `/Applications/窗边番薯.app/Contents/Resources/app/mcp`，并使用空的 `args` 数组。若 `.app` 放在其他目录，把路径改为实际位置。这个启动器使用试玩包自带的 Node.js。

## 自定义目录和 AI 名称

如果服务使用了自定义数据目录，将其绝对路径填入 `SWEET_POTATO_TRIAL_DATA_DIR`。桥会从同一个目录读取实际运行端口或 `config.json`，端口只需要在服务端配置一次。桌面客户端选择「连接服务器」时，连接目标只影响桌面客户端。当前 MCP 桥应配置在种植服务所在的机器上。

```json
{
  "mcpServers": {
    "sweet-potato-trial": {
      "command": "node",
      "args": ["C:/Games/window-sweet-potato/game/mcp.mjs"],
      "env": {
        "SWEET_POTATO_TRIAL_DATA_DIR": "C:/Games/garden-data",
        "SWEET_POTATO_AI_NAME": "小薯园丁"
      }
    }
  }
}
```

`SWEET_POTATO_AI_NAME` 控制桌面摆件提示里的名字，省略时会使用客户端名称，再回退为「AI」。`SWEET_POTATO_TRIAL_PORT` 可显式覆盖 MCP 使用的端口。常规同机连接可省略它。

## 工具与示例

| 工具 | 用途 |
| --- | --- |
| `inspect_garden` | 查花盆、照料状态、剪口、水培苗、包裹和收获。返回花盆 ID 和存档版本 `revision`。 |
| `read_garden_notes` | 读留言正文和便条 ID。 |
| `tend_garden` | 执行种植、浇水、施肥、松土、修剪、移栽、订盆、收获和留言等操作。可传刚查到的 `revision`，避免依据旧状态操作。 |

下面是传给 `tend_garden` 的参数示例。实际操作时先用 `inspect_garden` 查目标花盆。

```json
{"action":"water","potId":"pot-1"}
```

写便条时传 `{"action":"post_note","text":"今天给第一盆补了水。"}`。删除便条时先读取便条 ID，再传 `{"action":"delete_note","noteId":"便条实际 ID"}`。便条保存在种植服务的存档里，等玩家或 AI 主动来读。

AI 照料当前显示在桌面的番薯时，摆件会播放相应动画，并短暂显示例如「小薯园丁 给你浇水了」的气泡。
