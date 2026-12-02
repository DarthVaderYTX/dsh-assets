# 采集数据

这里存放从即梦探索页（[jimeng.jianying.com/ai-tool/explore](https://jimeng.jianying.com/ai-tool/explore)）公开接口采集的作品，用于创作参考。

## 目录格式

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

## 当前样例（8 个）

| 作品 ID | 模型 | 比例 | 尺寸 | 作者 |
| --- | --- | --- | --- | --- |
| 7699869386383002905 | Seedream 4.7 | 9:16 | 1440×2560 | 爱笑的师离渊 |
| 7697614271261183257 | 图片美学模型 V8.2 | 9:16 | 1648×2944 | 设计学者有影有迹 |
| 7694599637403012377 | 图片美学模型 V8.2 | 9:16 | 1648×2944 | 大涛 |
| 7681887736021732633 | Seedream 4.7 | 9:16 | 2880×5120 | A竹香书屋 |
| 7679494784482053401 | Seedream 3.1 | 9:16 | 936×1664 | 用户180335201174 |
| 7678899401284144411 | Seedream 4.7 | 9:16 | 1440×2560 | AI李博士aidrlicom |
| 7677519437003541806 | Seedream 4.7 | 9:16 | 1440×2560 | 呀呀呀呀牙 |
| 7673469780032015666 | Seedream 5.0 Pro | 9:16 | 768×1366 | 国学苑 |

（原图约 51 MB，本地保存；上表来自 `index.json`。）

## 重新采集

```bash
cd skills/ai-creator

# 采集 8 张平面设计原图
node scripts/collect-images.mjs --category 平面设计 --screens 1 --limit 8

# 全部 6 个分类，各滚动 2 屏
node scripts/collect-images.mjs --category all --screens 2

# 只看不下载
node scripts/collect-images.mjs --category 影视作品 --dry-run
```

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `--category` | 平面设计 | 分类名或 id：短剧漫剧 / 影视作品 / 动画动漫 / 广告营销 / 平面设计 / 电商；`all` 为全部 |
| `--screens` | 1 | 每个分类滚动几屏（一屏约 20 条，最多 10 屏）；`--pages` 为旧别名 |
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
