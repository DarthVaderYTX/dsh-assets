# 脚本

本 skill 的**所有可执行代码都放在这个目录**，不依赖仓库外的临时脚本或全局工具。每个脚本只使用 Node.js 内置模块（`fs`、`path`、`url`、`fetch`），要求 Node 18+。

| 脚本 | 用途 |
| --- | --- |
| `collect-images.mjs` | 从即梦探索页的 5 个图片子 tab 采集原图 + 提示词 + 参数，按作品一文件夹存放，默认每个子 tab 1 屏、自动去重 |
| `check-source.mjs` | 检查数据源：列出分类与图片子 tab，抽样一页确认提示词/模型/原图链接仍可用 |
| `check-docs.mjs` | 校验 skill 内 Markdown 的相对链接 |
| `verify-data.mjs` | 校验 `data/images`：索引重复、文件夹缺失、meta 不一致、原图缺失 |

## collect-images.mjs

```bash
# 默认：全部图片子 tab，各 1 屏
node scripts/collect-images.mjs

# 指定子 tab / 屏数 / 总量
node scripts/collect-images.mjs --scene 海报 --screens 3 --limit 20

# 只看不下载
node scripts/collect-images.mjs --limit 10 --dry-run
```

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `--scene` | 全部 | 图片子 tab 名称或 id（海报、品牌设计、视觉设定、电商头图） |
| `--category` | 全部 | 分类名称或 id |
| `--screens` | 1 | 每个子 tab 滚动屏数，1–10 |
| `--concurrency` | 3 | 原图并发下载数，1–6 |
| `--limit` | 0 | 单次运行下载上限，0 不限 |
| `--out` | `data/images` | 输出目录 |
| `--delay` | 400 | 每张图完成后的随机等待基准（毫秒） |
| `--force` | 关 | 忽略已有数据，强制重下 |

风控保护：分页 API 串行（≥0.9s + 抖动），图片全局限速 ≥0.35s，429 退避重试，403/412 立即停止。

## check-source.mjs

```bash
node scripts/check-source.mjs                  # 列出分类与图片子 tab
node scripts/check-source.mjs --scene 海报     # 抽样一页，检查提示词/模型/原图
node scripts/check-source.mjs --json           # 机器可读
```

站点改版或采集报错时先跑它：确认 5 个图片子 tab 仍能被识别、列表接口仍返回 `prompt`、`model`、`large_images`。

## check-docs.mjs

```bash
node scripts/check-docs.mjs
```

扫描 skill 内所有 Markdown 的相对链接（忽略 http/https 与纯锚点），断链时打印并退出 1。

## verify-data.mjs

```bash
node scripts/verify-data.mjs          # 缺原图只警告
node scripts/verify-data.mjs --strict # 缺原图也算失败
```

检查索引重复 id、作品文件夹缺失、`meta.json` 解析与 id 一致、原图文件缺失、索引与文件夹是否对应。退出码：`0` 一致（可能有警告），`2` 存在问题。

## 约定

- 新增脚本放在本目录，并在本文件登记用途与命令。
- 脚本内的路径必须由 `import.meta.url` 推导，禁止写死本机绝对路径。
- 不在仓库外保存一次性执行脚本；需要复用就落在这里。
