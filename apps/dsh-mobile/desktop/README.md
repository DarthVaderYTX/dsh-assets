# Desktop

当前未实现独立的桌面伴生客户端，仅保留目录。

桌面端日常使用 DeepSeek Harness 本身；本 App 的桌面配套部分是 [`../gateway/`](../gateway/) 网关插件，安装到 DSH profile 后向手机提供 HTTP/SSE 接口。若后续要做独立桌面客户端（Tauri / Electron / 原生），应直接复用同一套协议：

- 地址规范化与令牌保险箱
- workspace 分组快照与会话投影
- SSE 单会话流与列表流，8 秒无事件降级轮询
- 队列编辑/插队/删除、归档、图片与语音接口

当前没有 Electron/Tauri 工程、桌面端 UI 或 macOS/Windows 安装包。
