# iOS

当前未实现，仅保留目录与后续接入说明。

Android 版本的功能与协议已经完整验证，iOS 客户端应复用同一套 `dsh-mobile-gateway` HTTP/SSE 契约，而不是复制桌面端逻辑：

- 配对：`GET /health`、`POST /pair`，令牌存 Keychain（对应 Android 的 Keystore）
- 会话：`GET /workspaces`、`GET /sessions/:id`、`GET /sessions/:id/stream`
- 写入：发送、排队、停止、重命名、归档/取消归档
- 媒体：图片端点与 `POST /transcribe`
- 离线：`CacheStore` 的等价设计，详情缓存只保留最近 120 条

尚未开始 SwiftUI 工程、后台音频、TTS 与推送。接入时请先读取 [`../gateway/README.md`](../gateway/README.md) 和 [`../README.md`](../README.md)。
