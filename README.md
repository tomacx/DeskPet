# DeskPet

DeskPet 是 macOS 和 Windows 的桌宠、任务提醒和桌面歌词应用。桌宠默认以透明贴纸出现在桌面，设置窗口由点击角色打开。按住角色会拎起，拖动时会跟随方向倾斜，松手后有落地动作。唱歌时使用麦克风，任务提醒会摇铃。你可以在设置或系统菜单中切换鼠标穿透。最小化设置窗口后，可从 Dock、任务栏或系统托盘恢复。关闭设置窗口后桌宠继续运行。右键桌宠，或从设置底部、托盘菜单选择「退出 DeskPet」，即可结束进程。设置底部和托盘菜单均有「卸载 DeskPet」入口。确认后，macOS 和便携 Windows 版将应用移至废纸篓或回收站。Windows 安装版会启动系统卸载程序。

## 下载

在 [GitHub Releases](https://github.com/tomacx/DeskPet/releases/latest) 下载 macOS（Apple Silicon）或 Windows（x64）版。解压后打开 `DeskPet.app` 或运行 `DeskPet.exe`。macOS 音乐适配器已随发布包提供。Windows 便携版请保留解压后的目录结构。

可以通过 Fork 修改源码，或提交 Pull Request。项目使用 [MIT 许可证](LICENSE)。macOS 播放适配器随发行包附带其第三方许可证。

## 启动和打包

需要 Node.js 22.12 或更高版本。Windows 使用 Windows 10 1809 或更高版本。macOS 源码构建需要 Command Line Tools 和 CMake。

```sh
npm ci
npm test
```

macOS 先运行 `npm run prepare:mac` 编译播放适配器，再运行 `npm start`。可通过 `DESKPET_CMAKE` 指定 CMake 程序。Windows 直接运行 `npm start`。

- 在 macOS 上运行 `npm run build:mac` 生成 DMG。适配器同时包含 arm64 和 x86_64，应用包默认使用构建机器的架构。
- 在 Windows 上运行 `npm run build:win` 生成 NSIS 安装器，或运行 `npm run build:win:zip` 生成 Windows x64 便携 ZIP。
- 发布时可使用 Electron Builder 的签名和公证配置。未签名/未公证的构建可能向系统显示来源验证提示。

## 接入 Harness

在设置的「Harness 接入」页复制对应配置。把新条目合并进原有配置，保留已经设置的 Hook。复制内容含本机事件密钥。Codex 和 WorkBuddy 的命令 Hook 依赖该 Harness 的执行环境可以找到 `node`，且版本应为 22.12 或更高。事件只发往本机，任务确认仍在各自 Harness 处理。

| Harness | 事件 | 配置 |
| --- | --- | --- |
| Codex | 用户选择、回合结束、工具授权请求 | 合并到 `$CODEX_HOME/hooks.json`，默认 `~/.codex/hooks.json`，也可使用项目的 `.codex/hooks.json`。在 CLI 通过 `/hooks` 审核，或在桌面端使用 Hook 设置。 |
| WorkBuddy | 回合结束、支持 `PermissionRequest` 的版本可提示工具授权。若版本通过 `PreToolUse` 暴露 `AskUserQuestion`，也提示问答请求 | 合并到当前 WorkBuddy 所使用的 settings.json。企业版文档列出的路径为 `~/.codebuddy/settings.json` 或项目下 `.codebuddy/settings.json`。公开的旧版文档只列出七种 Hook，此类版本请复制兼容配置。 |
| DeepSeek Harness | 回合结束、工具授权请求和授权已处理 | 配置会在应用数据目录生成本地 Cordis 插件。把复制的 `insert` 条目合并到 `~/.dsh/cordis.patch.yml`，或单独保存后用 `dsh web --patch 路径` 启动。重新加载运行时。 |
| 自定义 | `done`、`approval`、`resolved` | 向 `http://127.0.0.1:49371/event` POST JSON。复制按钮提供含 bearer 密钥的调用样例，`session` 用来关联处理结果。 |

完成提醒表示收到 Harness 的回合结束事件。确认提醒可以在桌宠旁保留，也可以在设置页手动收起。设置页提供两种提醒演示。桌宠关闭期间本机接口离线。

Codex 选择提醒监听本机 `$CODEX_HOME/sessions`，默认 `~/.codex/sessions`，需要 Codex 将请求写入本机的会话日志。收到 `request_user_input` 后，回到 Codex 作答。DeskPet 只保留提醒状态，不展示题目、选项或答案。网络或远程会话若未将对应事件写入这里，则不会触发本机监听。

## 桌面歌词与图片

在网易云音乐、QQ 音乐等客户端开始播放。DeskPet 检测到播放后会进入唱歌状态。开启「显示桌面歌词或歌名」后，有当前歌词时显示歌词，前奏、间奏或找不到同步歌词时显示歌名。macOS 读取系统 Now Playing，Windows 读取 SMTC。客户端须将播放信息发布给系统。Windows 版网易云若提供 SMTC 开关，需要启用。播放器缺少时间轴时从检测到曲目起估算播放进度，暂停时停止计时。可用「提前 0.25 秒」和「延后 0.25 秒」校准当前歌曲，偏移会按歌曲保存。点击中间的数值可将本曲偏移归零。

歌词显示为桌宠旁的单句歌唱气泡。暂停时保留当前歌词并停止播放动画。网易云音乐的播放时刻来自本机的系统媒体会话。开启在线匹配后，DeskPet 优先通过网易云歌曲搜索匹配曲目，再取对应歌曲的 LRC；匹配会核对曲名、歌手、时长和专辑信息。匹配成功后保留最近 64 首的歌词缓存，关闭在线匹配后仍可读取缓存。网易云匹配失败和其他播放器的歌曲可通过 LRCLIB 匹配。开启在线匹配时，曲目信息会发送至相应的歌词服务。播放目标曲目时可导入对应 LRC，导入后本地歌词优先。设置页的歌词演示可在没有音乐会话时验证时间轴。

「本地图片」会保留比例和透明背景，并显示为带动画的桌宠，图片留在本机。「AI 生成贴纸形象」会将选定图片和生成指令发送至 OpenAI Images API。该模式需要自己的 API Key，应用仅为当前生成请求使用它。

## 接口来源

- [Codex Hooks](https://learn.chatgpt.com/docs/hooks)
- [WorkBuddy Enterprise Hooks](https://cloud.tencent.com/document/product/1831/134517)
- [DeepSeek Harness 插件](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/index.md)
- [macOS MediaRemote Adapter](https://github.com/ungive/mediaremote-adapter/tree/v0.9.1)
- [Windows 系统媒体会话](https://learn.microsoft.com/uwp/api/windows.media.control.globalsystemmediatransportcontrolssessionmanager)
- [网易云歌曲搜索与歌词接口参考](https://cloud.tencent.com.cn/developer/article/1543945)
- [LRCLIB](https://lrclib.net/docs)
