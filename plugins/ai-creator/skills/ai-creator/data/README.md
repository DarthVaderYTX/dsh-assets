# 采集数据

这里存放从即梦探索页（[jimeng.jianying.com/ai-tool/explore](https://jimeng.jianying.com/ai-tool/explore)）公开接口采集的作品，用于创作参考。

## 目录格式

数据源是即梦探索页的图片子 tab（影视作品/视觉设定、动画动漫/视觉设定、平面设计/海报、平面设计/品牌设计、电商/电商头图）。默认每个子 tab 滚动 1 屏（可用 `--screens` 最多到 10 屏）。

**去重**：按作品 ID 记录在 `index.json`，ID 已在索引且原图存在时跳过；同一作品出现在多个子 tab 也只下载一次；`--force` 强制重下。

每个作品一个独立文件夹，文件夹名是作品 ID：

```text
data/images/
├── index.json                 # 所有作品的索引（id、模型、比例、尺寸、作者、提示词摘要）
├── .gitignore                 # 忽略原图二进制
└── <作品ID>/
    ├── image.png | image.jpg | image.webp   # 原图（原始上传文件，不缩放、不转码）
    ├── meta.json              # 完整元数据
    └── README.md              # 人读版：提示词 + 参数表 + 来源与版权
```

**只采集原图。** 采集器使用接口 `image.large_images[0].image_url`（即 `0:0` 的原始文件）；没有原始地址的作品直接跳过，不会用封面缩略图顶替。

原图单张通常 1–20 MB，因此 `data/images/*/image.*` 已在 `.gitignore` 中忽略：仓库里保留元数据与说明，原图保存在本地。克隆后运行采集器即可补齐。

## meta.json 字段

| 字段 | 说明 |
| --- | --- |
| `id` | 作品 ID |
| `source_page` / `source_url` | 来源探索页与作品链接 |
| `created_at` | 发布时间（ISO 8601） |
| `title` | 标题，接口可能为空 |
| `prompt` | 用户输入的提示词（原样） |
| `reference_prompt` | 平台改写后的参考提示词，用于理解提示结构 |
| `model` | `name` / `req_key` / `tip`，例如 Seedream 4.7 |
| `params` | `ratio_code`、`ratio`、`width`、`height`、`steps`、`sample_strength`、`format` |
| `author` | 昵称、uid、主页链接 |
| `stats` | 收藏 `favorites`、使用 `uses`、点赞 `likes` |
| `image` | 原始字节数、原图 URL、各尺寸缩略图 URL、本地下载信息 |
| `references` | 参考图（存在时）：封面 URL、作者 |
| `categories` | 分类 ID 列表 |

## 当前数据（106 个）

| 来源 | 数量 |
| --- | --- |
| 平面设计 / 品牌设计 | 20 |
| 影视作品 / 视觉设定 | 20 |
| 动画动漫 / 视觉设定 | 20 |
| 平面设计 / 海报 | 19 |
| 电商 / 电商头图 | 19 |
| 早期采集（未记录子 tab） | 8 |

模型分布：Seedream 4.7（24）、5.0 Pro（19）、4.0（19）、5.0 Lite（13）、3.1（9）、3.0（8），其余为 4.5 / 4.1 / 5.0 与图片美学模型。原图约 469 MB，本地保存；上表来自 `index.json`。

早期 8 条是在采集器加入子 tab 记录前采集的，`index.json` 里没有 `scene` 字段；不影响图片、提示词与参数，重新采集也不会重复下载。

## 重新采集

```bash
cd plugins/ai-creator/skills/ai-creator

# 全部图片子 tab，每个 1 屏（默认）
node scripts/collect-images.mjs

# 只采「海报」，滚动 3 屏
node scripts/collect-images.mjs --scene 海报 --screens 3

# 只看前 20 条，不下载
node scripts/collect-images.mjs --limit 20 --dry-run
```

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `--scene` | 全部 | 只采指定图片子 tab（名称或 id），如「海报」「视觉设定」 |
| `--category` | 全部 | 只采指定分类（名称或 id），如「平面设计」 |
| `--screens` | 1 | 每个图片子 tab 滚动几屏（一屏约 20 条，最多 10 屏） |
| `--concurrency` | 3 | 同时下载几张原图（1–6）；API 分页仍串行 |
| `--limit` | 0 | 最多采集多少张，0 为不限 |
| `--out` | `data/images` | 输出目录 |
| `--delay` | 400 | 请求间隔（毫秒），别调太低 |
| `--force` | 关 | 已存在的作品也重新下载 |
| `--dry-run` | 关 | 只打印将要采集的作品，不写文件 |

## 并发与风控

- API 分页**始终串行**，间隔至少 0.9s 并加 ±20% 抖动：翻页是最容易被风控的动作，不并行。
- 原图下载用 `--concurrency`（默认 3，最大 6）的小线程池，全局每张间隔 ≥0.35s，彼此错开。
- 每张图完成后再追加 `--delay`（默认 400ms）的随机等待，避免整齐的请求节奏。
- 429/403/412 或 5xx 自动指数退避重试（最多 3 次）；API 返回风控类错误时**立即停止**并提示，不继续硬撞。
- 想更保守就降 `--concurrency 1`、加大 `--delay`；不要靠提高并发提速。

## 版权与合规

- 图片与提示词版权归原作者，采集仅用于**学习与创作参考**；转载、商用、二次分发前需获得授权。
- 每个 `README.md` 都保留来源链接与作者昵称，便于回溯。
- 不要把采集数据整体打包发布；也不要用于训练或批量再分发。
- 采集频率保持克制（默认 400ms 间隔），仅访问公开探索接口。
