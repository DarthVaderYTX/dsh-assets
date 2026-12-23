# DSH 随身（dsh-mobile）

DSH 的 Android 伴生 App：与桌面 DeepSeek Harness 配对后，在手机上浏览会话、实时跟读、发消息、排插队、停止轮次、重命名、归档、置顶，并使用语音输入与播报。配套的桌面网关 `dsh-mobile-gateway 0.4.9` 随 App 保存在本目录的 [`gateway/`](gateway/)，由 App 自己的安装脚本安装。

- App 版本：`0.3.54`（versionCode 57，包名 `com.stepx.dshapp`）
- 网关版本：`0.4.9`
- 当前实现范围：Android 功能完整实现；iOS 与桌面端目录仅预留接口与后续计划
- 设计依据：用户提供的《DSH 随身（dsh-mobile）+ dsh-mobile-gateway 技术设计文档》v1.0

## 交付物与目录

```
apps/dsh-mobile/
├── android/                 # Android Gradle 工程（Kotlin + XML / RecyclerView）
├── gateway/                 # 配套 DSH 插件 dsh-mobile-gateway 0.4.9
├── install-gateway.sh       # 安装网关到 DSH profile（macOS / Linux）
├── install-gateway.ps1      # 同上（Windows PowerShell）
├── ios/                     # iOS 预留目录，当前只有说明
├── desktop/                 # 桌面伴生端预留目录，当前只有说明
├── scripts/dev-gateway.mjs  # 真机开发用：真实网关 + 内存 Host mock
├── docs/app-icon.png        # 应用图标预览
├── docs/screenshots/        # 真机验证截图
├── dsh-mobile-release.apk      # 发布包（本地 debug keystore 签名）
├── dsh-mobile-debug.apk        # 调试包（含调试钩子）
└── README.md
```

**安装边界**：`gateway/` 不放入仓库根目录的 `plugins/`，也不会被根目录 `install.sh` 安装。它由本目录的 `install-gateway.sh` / `install-gateway.ps1` 安装，安装脚本使用 DSH 应用自带的 runtime CLI 并写入目标 profile。

## 功能

- 6 位配对码换长期设备令牌；令牌在本机用 Android Keystore AES/GCM 加密
- 按 workspace 分组的会话抽屉，支持置顶、折叠、未读绿点、运行转圈、已归档分组
- 会话消息气泡、Markdown、思考过程折叠、工具步骤折叠、图片按比例显示
- 会话内 SSE 实时跟读；无事件 8 秒自动降级为轮询，恢复后切回
- 发送消息、排队、停止当前轮次、重命名、归档、取消归档
- 完整会话页：排队消息编辑 / 插队 / 删除、图片全屏、语音输入、TTS 播报与自动播报
- 任务页长按输入框语音输入（上滑取消、胶囊面板、波形、计时）
- 离线缓存：详情保留最近 120 条，连接失败时显示「离线（缓存 N 分钟前）」
- 设置页：设备名、网关版本、自动播报、语音缓存清理、重新配对、清除全部数据
- 定时任务 / 发现 tab 当前为占位页

## 快速开始

### 1. 安装桌面网关

在电脑上：

```bash
cd apps/dsh-mobile
bash install-gateway.sh       # macOS / Linux
```

Windows PowerShell：

```powershell
cd apps\dsh-mobile
.\install-gateway.ps1
```

如 PowerShell 执行策略阻止脚本，使用 `powershell -ExecutionPolicy Bypass -File .\install-gateway.ps1`。

安装脚本会：

- 选择 `desktop` profile（如果 `$DSH_HOME/profiles/desktop` 已存在），否则选择 `web`
- 用 DSH runtime CLI 执行 `dsh plugin --profile <profile> add ./gateway`
- 回读 profile manifest，确认 `dsh-mobile-gateway` 出现在依赖与 `dsh.profile.bundles`

也可以显式指定：`./install-gateway.sh --profile web`，或 `.\install-gateway.ps1 -Profile web`（PowerShell 参数别名）。

**desktop profile 安装前必须先完全退出 DeepSeek Harness**；否则安装脚本会直接提示并停止。安装完启动桌面应用。

### 2. 配对手机

1. 启动（或重启）桌面 DSH，使网关加载。
2. 在电脑上 `apps/dsh-mobile` 目录下运行：

   ```bash
   node gateway/tools/pair-info.mjs
   ```

   会打印 6 位配对码和局域网地址（自定义 `DSH_HOME` 时给命令设同一个 `DSH_HOME`）。网关默认监听 `0.0.0.0:41999`；在 host 防火墙放行该端口。
3. 打开手机 App，填入地址（如 `192.168.1.8:41999`；远程填 `https://...` 域名）和 6 位配对码。
4. 配对成功后，桌面端会立即轮换配对码，App 获得 32 字节设备令牌。

远程访问使用 HTTPS 隧道，可运行 `node gateway/tools/remote-pair.mjs` 起临时隧道；不要把明文 HTTP 端口直接暴露到公网。

也可以不运行 `install-gateway`，在桌面应用里 **插件 > 从本地目录添加插件**，指向 `apps/dsh-mobile/gateway`。

### 3. 构建 Android App

需要 JDK 17+、Android SDK Platform 36、Build-Tools 36。Gradle wrapper 使用 Gradle 8.13，AGP 8.13.0。

```bash
cd apps/dsh-mobile/android
export JAVA_HOME=/path/to/jdk17-or-newer
export ANDROID_HOME=/path/to/Android/Sdk
./gradlew :app:assembleDebug
./gradlew :app:assembleRelease
```

Windows 使用 `.\gradlew.bat`，并把 `JAVA_HOME`、`ANDROID_HOME` 设为对应环境变量；`local.properties` 不入库。

- debug 包：`com.stepx.dshapp.debug`，版本名带 `-debug`，含调试钩子
- release 包：`com.stepx.dshapp`，`versionName 0.3.54`，`versionCode 57`
- release 按设计使用本地 debug keystore 签名

构建产物可手动复制到本目录：

```bash
cp android/app/build/outputs/apk/debug/app-debug.apk dsh-mobile-debug.apk
cp android/app/build/outputs/apk/release/app-release.apk dsh-mobile-release.apk
```

> 如果设备上已有一个用**不同签名**安装的旧版本（例如旧的 0.3.53），直接安装 `dsh-mobile-release.apk` 会被 Android 拒绝（`INSTALL_FAILED_UPDATE_INCOMPATIBLE`）。需要先卸载旧版，或使用与旧版一致的签名重新构建。`dsh-mobile-debug.apk` 因为包名带 `.debug`，可以与旧版并存。

## 真机调试

本机连接的 Redmi K30 Pro（Android 12 / MIUI 13）不允许通过 `adb shell input` 注入事件（`INJECT_EVENTS permission`）。因此调试包提供以下仅 debug 构建生效的启动参数，通过 `MainActivity` 转发：

| Extra | 作用 |
| --- | --- |
| `dsh_debug_host` | 自动填地址 |
| `dsh_debug_code` | 自动填配对码并提交配对 |
| `dsh_session_id` | 启动后直接打开该会话 |
| `dsh_session_title` | 该会话的显示标题 |
| `dsh_open_chat` | 已配对时直接打开 `ChatActivity`；与 `dsh_session_id` 配合 |
| `dsh_debug_target` | 打开 `sessions` / `chat` / `settings` / `profile` / `scheduled` / `discover` / `pairing` |
| `dsh_voice_preview` | 打开任务页后预览语音胶囊面板 2.2 秒 |
| `dsh_open_drawer` | 列表加载后自动打开左侧会话抽屉 |

示例（每次启动前建议 force-stop，避免复用旧任务）：

```bash
adb shell am start -S -n com.stepx.dshapp.debug/com.stepx.dshapp.MainActivity \
  --es dsh_session_id sess-demo-1 --es dsh_open_drawer 1
```

release 构建会忽略这些调试参数。

### 开发用 mock 网关

没有可用桌面 DSH 时，可用内存 Host mock 加真实网关：

```bash
node scripts/dev-gateway.mjs
```

脚本使用真实 `gateway/index.js`，状态写在 `.dev/home`，并打印配对码。通过 USB 调试时先做端口反向：

```bash
adb reverse tcp:41999 tcp:41999
```

然后在 App 里填 `127.0.0.1:41999`。mock 含 5 个示例会话（运行中、已归档、队列、图片、长轮次），只用于开发与截图，不是生产网关。

## 验证记录

已实际完成：

- `node gateway/test/smoke.mjs`：79 项 mock Host 断言通过
- `./gradlew :app:assembleDebug :app:assembleRelease`：构建通过
- Redmi K30 Pro 真机（Android 12 / MIUI 13）：
  - 配对、workspace 抽屉/分组/归档/运行态
  - 任务页消息、图片、Markdown、思考/步骤折叠
  - 完整会话页 SSE 实时更新、队列面板、停止按钮
  - 离线（移除端口反向模拟断网）显示缓存与「离线（缓存 N 分钟前）」，恢复后回到「已同步」
  - 配对页、设置页、我的、语音面板预览
  - 新应用图标在真机系统应用信息页、配对页、我的页显示正常
- 隔离 web profile 安装网关并启动真实 DSH host：
  - `/health` 返回 `dsh-mobile-gateway 0.4.9` 与能力表
  - `/sessions` 返回空列表、`/workspaces` 返回完整空快照
  - 该环境没有语音 provider，`/speech` 按预期返回 501
- 当前真实 desktop profile（运行中的 DSH host）：
  - 通过运行中 profile 的插件管理接口安装 `dsh-mobile-gateway 0.4.9`，安装结果 `applied`
  - 网关监听 `0.0.0.0:41999`，`/health` 正常
  - 调试 App 已与真实网关配对，并读取到真实 workspace 和会话列表

**仍未完成的验证**：

- 真实桌面会话写入链路（发送、取消、队列）；目前只验证了真实网关的只读会话列表
- 实际麦克风录音与转写（只验证了录音面板预览；权限与录音链路需要交互授权）
- iOS、桌面伴生端（当前未实现）

## 已知限制

- iOS 与桌面端只有目录占位，不是可构建的工程
- release 包使用本地 debug keystore，升级覆盖旧签名安装需要额外处理
- release 当前未开启 R8 minify；开启前需要回归 Markwon 与反射相关路径
- 局域网明文 HTTP；远程请使用 HTTPS 隧道/VPN
- 不提供审批处理、代码编辑、文件上传或插件管理
- App UI 文案目前固定为中文，没有做多语言资源化

## 图标

浅蓝色底（`#C4D4F0`），白色大写 `M` 略微内收作为背景，前景为 `DSH`：`D`、`S` 使用 DeepSeek 品牌蓝 `#4D6BFE`，`H` 使用 Harness 黑 `#212327`。整体是扁平的纯色字母组合，不含设备、鲸鱼或星芒；启动器、配对页和我的页使用同一图标。

<img src="docs/app-icon.png" width="160" alt="DSH 随身应用图标">

## 截图

均为 Redmi K30 Pro 上调试包（0.3.54-debug）对开发 mock 网关的真机截图：

| | |
| --- | --- |
| ![任务页](docs/screenshots/01-sessions.png) | ![会话抽屉](docs/screenshots/02-drawer.png) |
| ![完整会话 SSE](docs/screenshots/03-chat-live.png) | ![排队消息](docs/screenshots/04-chat-queue.png) |
| ![配对页](docs/screenshots/05-pairing.png) | ![设置](docs/screenshots/06-settings.png) |
| ![我的](docs/screenshots/07-profile.png) | ![语音面板](docs/screenshots/08-voice-preview.png) |
| ![离线缓存](docs/screenshots/09-offline.png) | |
