---
name: code-style
description: 任何需要写代码、改代码、写脚本或做代码评审的场景都适用：先侦察仓库既有配置，再按任务规模选基线——项目/团队代码按 Google / Microsoft / Meta / Amazon 的官方规范（先问用户选哪家，未覆盖时告知并给替代）；一次性脚本、自动化小工具按轻量脚本基线，不打断用户；存量代码跟随仓库与邻近风格。优先服从仓库既有配置，偏离需说明。
whenToUse: 写或改任何代码（含一次性脚本、自动化小工具、数据处理、迁移、CI 配置）、评审代码、统一风格，或仓库没有既有规范需要一套可核查的业界基线时；用户点名 Google / Microsoft / Meta / Amazon 风格时按其指定执行。
---

# 按规范写代码

本 skill 把「按规范写代码」变成可执行、可核查的动作：先按任务规模分级（项目代码 / 脚本 / 存量代码），再按对应基线写、验证，并在交付说明里写清依据。项目/团队代码会先问用户选哪家公司并做覆盖检查；一次性脚本走轻量脚本基线，不打断用户。

## 一、什么时候用

适用于**任何需要写代码的场景**，不只是「按大厂风格做项目」：

- 写新功能、修 bug、重构、写测试、改 CI/CD 配置。
- 写一次性脚本、自动化小工具、数据清洗、批处理、迁移脚本、CLI 辅助命令。
- 代码评审、统一既有代码风格、仓库没有规范需要一套可核查的基线。
- 用户点名按 Google / Microsoft / Meta / Amazon 风格写或审。

不适用：

- 只需要格式化：直接运行仓库的 formatter，不要手改。
- 纯架构决策（选型、容量、协议）：先按 `how-to-write-document` 的技术方案/技术选型流程，再回到本 skill 写代码。
- 仓库已有明确 lint/format 配置或团队规范：以仓库为准，本 skill 只用来解释与补缺。

## 二、先分级：按任务规模选基线

不要所有场景都先问公司。按下面三档处理，流程长度不同，质量要求相同：

| 档位 | 判定 | 是否问公司 | 基线 |
| --- | --- | --- | --- |
| **A 项目 / 团队代码** | 新项目、生产服务、公开库、多人协作、会被他人 import | 是（第三节） | 用户选定的公司官方规范 |
| **B 脚本 / 自动化** | 单文件或小目录、一次性或工具脚本、数据清洗/迁移/批处理、不被业务代码 import，通常 <300 行 | 默认不问；用户点名公司时才走 A | 脚本基线（[references/scripts/README.md](references/scripts/README.md)） |
| **C 存量代码** | 在已有仓库里改 bug、加小功能、重构 | 默认不问 | 仓库既有配置 + 邻近文件真实风格 |

- 判不准就问一句：「这是项目代码还是一次性脚本？」——不要默认按 A 档打断用户。
- 用户已在请求里点名公司：直接按该公司走 A 档流程。
- B 档脚本如果会长期维护、被多人引用或变成团队工具，升级为 A 档，按公司规范补齐测试与文档。
- 无法交互（CI、批处理）：A 档按语言映射执行并标注「未能确认公司」；B/C 档直接按基线执行。
- 同一任务里既有脚本又有项目代码：分别按各自档位处理，在交付说明里写清。

## 三、项目代码先问：选哪家公司

**仅 A 档（项目 / 团队代码）执行本节；B 档脚本与 C 档存量代码按第二节跳过，不要打断用户。** 不要先读代码、不要默认 Google。

用会话里的提问工具（没有就用普通消息问并等待），提问话术：

> 这次按哪家公司的规范来写？
>
> - **Google**：C++ / Java / Python / Go / JavaScript / TypeScript / Shell，附代码评审与测试规范
> - **Microsoft**：C# / .NET（F#、VB）、TypeScript、REST API 设计，附工程手册与单元测试
> - **Meta**：React / React Native / Jest / Flow / Hack（只有项目级规范）
> - **Amazon**：AWS SDK for Java v2、AWS CDK、Smithy，附 AWS 架构与运维实践
> - **不限**：按语言自动选，我会说明选了哪家

例外与处理：

- **用户已在请求里点名公司**：不再重复提问，复述确认「按你指定的 X 规范」，然后做覆盖检查。
- **用户说「随便 / 你定 / 不限」**：按第六节的映射选一家，并在交付说明里写明「用户未指定，按 X 规范」。
- **无法与用户交互**（批处理、CI 场景）：按语言映射执行，在输出中标明「未能确认公司，按 X 规范」。
- 用户选定后**全程不换公司**：命名、格式、错误处理、测试、评审、API 都按同一家；需要补充另一家时按第四节处理并说明。

## 四、覆盖检查：所选公司是否覆盖这个任务

选定公司后，先判断它有没有覆盖当前语言/框架。**不覆盖时必须告知用户，不能静默改用别家，也不能编造该公司的规则。**

| 公司 | 覆盖 | 不覆盖（常见） |
| --- | --- | --- |
| Google | C++、Java、Python、Go、JavaScript、TypeScript、Shell、HTML/CSS；代码评审、测试尺寸 | 本 skill 未收入：C#/F#、Rust、Kotlin、PHP、Ruby（Swift/ObjC 有 Google 指南，但未归档）；具体框架与业务约定 |
| Microsoft | C#、.NET（含 F#/VB）、TypeScript、REST API 设计、.NET 单元测试、工程手册 | Python、Java、C++、Go、React、非 Azure 的云架构 |
| Meta | React、React Native、Jest、Flow、Hack | 后端语言（Python/Java/Go/C++）、通用工程流程、非 React 前端 |
| Amazon | AWS SDK for Java v2、AWS CDK（TypeScript）、Smithy、AWS 架构与运维 | 非 AWS 场景的通用语言风格（Java/Python/前端等）、非 AWS 项目流程 |

**未覆盖时的处理**（必须按顺序做）：

1. **明确告知**：「你选的是 <公司>，但 <语言/框架> 不在它的公开规范里；它的规范只覆盖 <范围>，这部分没有可引用的官方依据。」
2. **给出三个选项让用户选**（同样用提问工具）：
   - **A 换成覆盖该栈的公司**：Python/Java/C++/Go/Shell → Google；C#/.NET/TypeScript → Microsoft；React → Meta；AWS SDK/CDK/Smithy → Amazon。
   - **B 保留所选公司**：只用它的通用工程实践（评审、测试、CI 等）+ 该语言社区惯例；哪些结论没有官方依据要写清。
   - **C 以语言映射的公司为主、所选公司作补充**：说明各自适用的部分，不混用同一类规则。
3. **用户不选就停下来等**；不得自行替换公司，也不得把「通用做法」写成「该公司的规范」。

**四家在本 skill 里都覆盖不到**（Rust、Kotlin、PHP、Ruby 等；Swift / Objective-C 另有 Google 指南，可按需补充）：

- 告知「这四家都没有该语言的公开规范」；
- 按仓库配置 + 语言社区惯例执行，输出标注「无公司规范依据」；
- 或请用户指定一份官方规范，再按它执行。

## 五、规范优先级

冲突时按下列顺序，不能跳级：

1. **仓库既有配置与约定**：`.editorconfig`、`prettier`、`eslint`、`.clang-format`、`gofmt`、`dotnet format`、`ruff`/`pylint`、邻近文件的真实风格。
2. **用户在第三节选定的公司**。
3. **语言/技术栈映射**（第六节，仅在用户选「不限」或按第四节选项 C 时使用）。
4. **通用工程实践**（第九、十节与 `references/README.md`）。

不混用两套风格：一套为主，另一套只在主规范未覆盖的部分补充，并在交付说明中写清补了哪一条、为什么。

## 六、语言到公司映射（仅在「不限」或补充时使用）

| 语言 / 技术栈 | 基准 | 官方依据 |
| --- | --- | --- |
| C#、.NET、ASP.NET、Azure SDK | Microsoft | C# 编码约定、.NET 设计准则 |
| F#、VB.NET | Microsoft | F# 风格指南、VB 编码约定 |
| TypeScript（业务代码、库、Node 服务，非 React） | Microsoft | TypeScript Coding Guidelines |
| React、React Native、Jest、Flow、Hack | Meta（项目级官方规范） | React 规则、React 仓库 Prettier/ESLint 配置、Jest、Flow、Hack 文档 |
| Python、Java、C++、Go、Shell、HTML/CSS、JavaScript（非 React） | Google | Google Style Guides |
| AWS SDK（Java v2）、AWS CDK、Smithy、AWS 架构与运维 | Amazon（项目级约定 + 工程指南） | SDK v2 开发指南、CDK 贡献指南、Smithy 风格指南、Builders' Library、Well-Architected、DevOps Guidance |
| HTTP / REST API 设计 | Microsoft | Microsoft REST API Guidelines |
| 代码评审、变更拆分与提交描述 | Google | Google Engineering Practices |

说明：

- 这张表只在用户选「不限」、或按第四节选项 C 时使用；用户点名公司时以用户为准。
- **Meta 没有公开的公司级通用编码规范**，只有 React、React Native、Jest、Flow、Hack 等项目级官方规范；不要把社区文章当成 Meta 规范，也不要把 React 规则外推到后端代码。
- **Amazon 同样没有公开全公司统一的编码规范**；AWS 相关代码按 SDK for Java v2、CDK、Smithy 的项目约定，架构与交付按 Builders' Library、Well-Architected 与 DevOps Guidance。
- TypeScript 与 React 同时出现时：语言层用 Microsoft TS 约定，React 层用 Meta 规则；冲突时以仓库配置为准。

## 七、工作流

1. **分级**：按第二节判定 A/B/C；判不准就问一句「项目代码还是一次性脚本」。
2. **侦察仓库**：读配置与 3–5 个邻近文件（脚本则看同目录脚本的写法与依赖），确认格式器、linter、测试框架、目录约定。
3. **定基线**：A 档按第三节问公司并做第四节覆盖检查；B 档用脚本基线（第九节）；C 档跟随仓库。写下一行判断：「本次按 X，因为……」。
4. **先定命名与格式**：变量、函数、类型、文件、测试的命名方式先统一，再写逻辑；格式交给工具。
5. **写实现**：错误路径、边界、资源释放与日志和主逻辑一起写，不留 TODO 式空洞。
6. **同批补测试与自检**：项目代码写测试；脚本至少给可运行的 smoke 命令或 `--self-test`。
7. **用工具验证**：运行仓库的 formatter、linter、类型检查与测试；没有工具时按清单人工核对，脚本要分别跑成功与失败路径。
8. **交付说明**：写明档位与基线、遵循的规范、覆盖结论、验证命令，以及有意偏离的地方与原因。

## 八、代码层清单

写每段代码前过一遍，按所选规范取具体值（见 `references/`）：

- **命名**：类型/接口/枚举、函数/方法、变量/参数、常量、私有成员各自的大小写规则；不用缩写和单字母（循环下标除外）；名字不靠大小写区分。
- **格式**：缩进宽度与字符、行宽、大括号风格、空行分组；这些优先由 formatter 决定，不手写争论。
- **导入**：分组顺序（标准库、第三方、本项目）、组内排序、禁止通配导入、禁止未使用导入；语言有强制规则时（Go 的 gofmt、TS 的模块）按语言规则。
- **注释与文档**：公开 API 必须有文档注释，说明用途、参数、返回、错误；注释解释「为什么」，不复述代码；注释与代码同批更新。
- **错误处理**：不吞异常；错误信息包含可诊断上下文（操作、对象、原因）；区分可重试与不可重试；不用异常做流程控制；错误类型/错误码稳定。
- **类型**：优先精确类型而非 `any`/`Object`/`interface{}`；可空性显式表达；避免双重断言与类型逃逸。
- **资源与并发**：`using`/`defer`/`try-with-resources`/`context` 保证释放；共享状态有明确归属；并发代码说明顺序与取消语义。
- **日志与安全**：日志分级、结构化、带关联 ID；不记录密钥、令牌、个人敏感信息；不把用户输入直接拼进查询、命令或 HTML。
- **测试**：测试名描述「场景 + 预期」；一个测试一个行为；不依赖执行顺序与真实网络/时间；断言具体值而不是「不抛异常」。

## 九、脚本层清单（B 档）

所有脚本——包括一次性脚本、自动化小工具、数据清洗、迁移、CI 辅助命令——都要过一遍。详细规则、语言速查与骨架见 [references/scripts/README.md](references/scripts/README.md)。

- **形态**：单文件可直接运行（`node x.mjs` / `python x.py` / `bash x.sh` / `pwsh x.ps1`）；优先零依赖，标准库够用就不引包；必须引依赖时写清安装命令与版本。
- **入口与参数**：提供 `--help`、参数校验、合理默认值；危险或不可逆操作提供 `--dry-run`；参数从命令行/环境变量来，不写死。
- **路径**：用语言标准路径 API（`path` / `pathlib`），不假设当前目录，不写死本机绝对路径；Windows / macOS / Linux 都能跑。
- **输出与退出码**：正常结果写 stdout，诊断写 stderr；成功返回 0，失败返回非 0；错误信息带上下文（文件、步骤、原因）。
- **安全**：不硬编码密钥/令牌；不拼接 shell 命令（用参数数组）；删除、覆盖、批量修改前先确认或备份；默认不做递归删除。
- **幂等与确定性**：重复运行结果一致；输出可复现；不依赖上一次运行的残留状态。
- **网络与外部资源**：设置超时；可重试的加重试上限与退避；失败能定位到具体请求。
- **编码与大文件**：显式 UTF-8；大文件流式处理，不整块读入内存。
- **可验证**：写清运行示例；自带 `--self-test`/最小断言，或给出 smoke 命令；成功与失败路径都跑一遍。
- **交付**：脚本 + 一行运行示例 + 依赖与权限说明；放进仓库时登记到 README 或脚本目录说明。

## 十、工程层清单

- **变更粒度**：一个变更只做一件事；Google 的经验值是约 100 行较易评审，1000 行过大；重构与行为变更分开。
- **提交与描述**：首行是完整的祈使句，说明做了什么；正文说明为什么、影响面与验证方式；不写「fix bug」这类无信息描述。
- **测试**：实现与测试同一个变更；测试能在代码被破坏时失败；按 Google 的测试尺寸选择最小可行测试（小测试不碰网络、磁盘、sleep）。
- **评审**：评审意见具体、可执行，可选的润色标 `Nit:`；作者对每条意见回复或修改；Google 要求评审在一个工作日内响应，Microsoft 要求 CI 通过后再请评审。
- **CI**：提交前本地跑通格式、lint、类型检查、单测；CI 失败不请求评审、不合并。
- **文档**：README 写清运行与测试命令；公开 API 有接口文档；重要决策记录背景、选项与理由。
- **API**：资源用复数名词、路径用小写短横线或 camelCase、状态码语义正确、错误体稳定、版本与分页显式（Microsoft REST 指南）。
- **可观测性**：日志、指标、追踪三件套；跨服务传递关联 ID（Microsoft 工程手册）。

## 十一、关键差异速查

| 维度 | Google | Microsoft | Meta |
| --- | --- | --- | --- |
| 缩进 | C++/Java/JS/Shell 2 空格，Python 4 空格 | C#/TS 4 空格 | 交给 Prettier（React 仓库默认 2 空格） |
| 行宽 | C++/JS/Python/Shell 80，Java 100，TS 未规定 | 官方约定未规定统一行宽 | React 仓库 `printWidth: 80` |
| 引号 | JS/TS 单引号 | TS 双引号 | React 仓库 `singleQuote: true` |
| 命名 | 类型/函数 PascalCase，C++ 变量 snake_case，Java 变量 camelCase | 公开成员 PascalCase，参数/局部变量 camelCase | 组件 PascalCase；变量/函数 camelCase |
| 错误处理 | Go 错误字符串小写、Java 不忽略异常、Python 不裸 `except` | 捕获具体异常、异步方法 `Async` 后缀 | React 渲染必须纯；Jest 测试确定性 |
| 测试 | `FooTest` / `testX_whenY_doesZ` | 单元测试 AAA、隔离、命名描述行为 | `*.test.js`、`describe`/`it`、快照入库 |

**Amazon（AWS）速查**

| 场景 | 规则 |
| --- | --- |
| AWS SDK for Java v2 | Javadoc、参数 ≤3、公开 API 不抛受检异常、POJO 三件套、测试命名 `method_when_behavior` |
| AWS CDK | ESLint / pkglint / awslint、每个 PR 带测试、Codecov 覆盖率门禁 |
| Smithy | 4 空格、UpperCamel shape、lowerCamel member、列表复数、操作 VerbNoun |
| 交付与运维 | trunk-based、评审后自动流水线、waves 控爆炸半径、自动回滚、operations as code |

## 十二、偏离与例外

- 允许偏离：遗留代码兼容、性能热点、框架强制写法、仓库既有约定。偏离必须写「哪条规则、为什么、影响是什么、何时复评」。
- 不允许：为了「像大厂」引入无意义抽象、照搬与语言不匹配的规则（例如把 Go 的错误处理套到 Java）、用风格争议掩盖设计问题。
- 规范没有覆盖的地方按语言社区主流做法，并在说明里标注「规范未覆盖」；这类情况在第四节就先告知用户，不要留到交付时才说。

## 十三、参考

- [Google 官方规范](references/google/README.md)：C++/Java/Python/Go/JS/TS/Shell 要点、工程实践、测试。
- [Microsoft 官方规范](references/microsoft/README.md)：C#/.NET、REST API、TypeScript、F#、工程手册、测试。
- [Meta 官方规范](references/meta/README.md)：React/React Native、Jest、Flow、Hack，以及「没有公司级通用规范」的边界。
- [Amazon（AWS）官方规范](references/amazon/README.md)：SDK for Java v2、CDK、Smithy 约定，以及 Builders' Library、运营卓越、DevOps Guidance。
- [脚本与自动化基线](references/scripts/README.md)：小脚本、CLI、数据处理、迁移、批处理的轻量规范与骨架。
- [规范索引与跨公司实践](references/README.md)：变更、评审、测试、CI、文档、API、可观测性的取舍。

四家的官方原文（含本文件引用的每个链接）都已下载到 `references/<公司>/sources/`，每家公司 `sources/INDEX.md` 有清单，断网可查。所有链接均为官方域名（google.github.io、abseil.io、learn.microsoft.com、github.com/microsoft、github.com/facebook、github.com/jestjs、react.dev、reactnative.dev、jestjs.io、flow.org、docs.hhvm.com、prettier.io、builder.aws.com、docs.aws.amazon.com、smithy.io、github.com/aws），检索日期 2026-11-28；规范会更新，引用具体条文前先打开链接核对版本。
