# 脚本与自动化基线（B 档）

适用于一次性脚本、自动化小工具、数据清洗、批处理、迁移脚本、CLI 辅助命令，以及 CI 里的临时脚本。目标是：**能跑、能读、能重跑、出错能定位**，而不是把脚本写成小型框架。

项目/团队代码（A 档）仍按用户选定的公司规范；本基线只补公司规范通常不覆盖的脚本工程细节。用户明确点名公司时，语言的官方规则优先，本文件补缺。

## 一、形态与依赖

- 单文件优先，可直接运行：`node x.mjs`、`python x.py`、`bash x.sh`、`pwsh x.ps1`。
- 标准库够用就不引入第三方包；必须引入时，在文件头注释写安装命令与版本范围。
- 不把脚本藏进 notebook cell 或聊天记录；需要复用的脚本落进仓库，并登记到 README 或脚本目录说明。
- 文件头写清：用途、用法、输入、输出、依赖、作者/日期（可选）。

## 二、参数与入口

- 必须支持 `--help`，说明每个参数的默认值与影响。
- 参数校验失败时打印用法并以非 0 退出；不要带着空值继续跑。
- 危险或不可逆操作提供 `--dry-run`，默认先打印将要做什么。
- 参数从命令行或环境变量读取：不写死路径、账号、 bucket、表名、日期。
- 布尔开关用 `--flag` 与 `--no-flag` 两种形式，避免 `--flag false` 的歧义。

## 三、输出与退出码

- 正常结果写 `stdout`；进度、警告、错误写 `stderr`，方便管道消费。
- 成功返回 0；可预期的失败返回非 0；不同失败原因用不同退出码或有明确错误行。
- 错误信息写清「哪一步、哪个对象、什么原因、下一步怎么办」，不要只抛 `KeyError`。
- 日志分级：`info` 过程、`warn` 可恢复异常、`error` 失败；不要用 `print` 打错误。

## 四、路径与跨平台

- 用语言标准路径 API：Node `node:path`、Python `pathlib`、PowerShell `Join-Path`；不要手拼 `/` 或 `\`。
- 不假设当前工作目录：脚本用自己的位置（`import.meta.url` / `__file__` / `$PSScriptRoot`）推导资源路径。
- 文件读写显式 UTF-8；换行交给运行时，不手工写 `\r\n`。
- 平台差异：可执行文件名（`python` vs `python3`）、PATH 分隔符、大小写敏感、shell 语法；需要时按 `process.platform` / `sys.platform` / `$IsWindows` 分支。
- 临时文件用系统临时目录并确保清理（`try/finally`、`trap`、`try` 块）。

## 五、安全

- 不硬编码密钥、令牌、密码、个人路径；从环境变量或密钥管理读取，缺了就报错退出。
- 不拼接 shell 命令：Node 用 `spawn(cmd, argsArray)`，Python 用 `subprocess.run([...])`，避免注入与引号问题。
- 删除/覆盖/批量修改前：打印目标、要求确认或提供 `--force`、必要时先备份；禁止默认递归删除。
- 网络请求设置超时；重试有上限与退避；下载校验大小或哈希。
- 不把用户输入直接拼进 SQL、HTML、正则或命令。

## 六、幂等、确定性与可观测性

- 重复运行结果一致；已完成的步骤可跳过（记录状态文件或检查输出是否存在）。
- 输出确定：不依赖当前时间/随机数/遍历顺序；需要时排序。
- 长时间任务打印阶段进度与耗时；失败时保留中间产物便于排查。
- 大文件流式处理（逐行/分块），不整块读入内存；批量操作分批提交。

## 七、语言速查

| 语言 | 要点 |
| --- | --- |
| Node.js | ESM + `node:` 前缀导入；`process.exitCode` 代替直接 `process.exit`；`fs/promises`；`fetch` 配 `AbortSignal.timeout(ms)`；参数解析可手写 `--key value`，不引包 |
| Python | `argparse`；`pathlib.Path`；`if __name__ == "__main__":`；`except Exception as e:` 不用裸 `except`；`open(..., encoding="utf-8")`；`subprocess.run([...], check=True)` |
| Bash | `set -euo pipefail`；变量全部加引号；`mktemp` + `trap` 清理；`[[ ]]`；不用 `ls` 解析输出；`shellcheck` 自检 |
| PowerShell | `param()` 开头；`$ErrorActionPreference = "Stop"`；`Join-Path`/`-LiteralPath`；跨平台判断 `$IsWindows`；避免 `Invoke-Expression` |

## 八、骨架

### Node.js

```js
#!/usr/bin/env node
/**
 * 用途：<一句话>
 * 用法：node script.mjs --input <file> [--dry-run]
 */
import fs from "node:fs";
import path from "node:path";

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith("--")) continue;
    const key = argv[i].slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) { out[key] = next; i += 1; } else out[key] = true;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) { console.log("用法: node script.mjs --input <file> [--dry-run]"); process.exit(0); }
const input = path.resolve(String(args.input ?? ""));
if (!fs.existsSync(input)) { console.error(`输入不存在: ${input}`); process.exit(2); }

try {
  if (args["dry-run"]) { console.log(`will process ${input}`); process.exit(0); }
  // ... 主逻辑
  console.log("done");
} catch (error) {
  console.error(`失败: ${error.message}`);
  process.exitCode = 1;
}
```

### Python

```python
#!/usr/bin/env python3
"""用途：<一句话>；用法：python script.py --input <file> [--dry-run]"""
import argparse
import sys
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser(description="<一句话>")
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    if not args.input.exists():
        print(f"输入不存在: {args.input}", file=sys.stderr)
        return 2
    if args.dry_run:
        print(f"will process {args.input}")
        return 0
    # ... 主逻辑
    print("done")
    return 0


if __name__ == "__main__":
    sys.exit(main())
```

## 九、自检清单

- [ ] `--help` 能跑，参数缺失有明确报错
- [ ] 成功与失败路径都手动跑过，退出码正确
- [ ] 在空目录、含空格路径、Windows/macOS/Linux 之一以外的平台也验证过（至少路径用标准 API）
- [ ] `--dry-run` 不产生副作用
- [ ] 重复运行结果一致
- [ ] 无硬编码密钥/本机路径
- [ ] 大文件/大批量不会撑爆内存
- [ ] 失败时日志能定位到具体对象
- [ ] 文件头有用途与用法，仓库有运行示例

## 十、反模式

| 反模式 | 后果 | 改法 |
| --- | --- | --- |
| 脚本里写死 `C:\Users\...` | 换机器/换平台就挂 | 参数或脚本自身位置推导 |
| 裸 `except:` / 空 `catch` | 错误被吞，排查困难 | 捕获具体异常并带上下文退出 |
| `os.system` / 字符串拼 shell | 注入、引号、跨平台问题 | 参数数组调用 |
| 默认递归删除/覆盖 | 误删数据 | 打印目标 + `--force` + 备份 |
| 无超时网络请求 | 卡死 CI | 超时 + 重试上限 |
| 一次性读入大文件 | OOM | 流式/分块 |
| 把一次性脚本留在临时目录 | 无法复现、他人不可用 | 落进仓库并登记 |
