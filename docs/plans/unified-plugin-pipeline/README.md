# 统一插件流水线与原生 Oxc AST 重构计划

-> 设计和实施安排见 [设计索引](design/README.md)，具体任务见 [tasks/](tasks/)，总体验收见 [acceptance.md](acceptance.md)。

## 目标

把 `transform()` 重构为一个顺序插件执行器：调用参数中的 `plugins[]` 决定全部变换及其顺序。JS 插件、可从调用方任意来源加载的 WASM 插件，以及按功能拆分的 Oxc 官方 Rust/WASM 变换都遵循同一执行协议。每个插件开始前，流水线针对当前 AST 构建新的 Oxc 语义快照。最后把当前 ESTree Program 转成 Oxc Rust Program，由 Rust `oxc_codegen` 原生生成代码。

## 需求与来源

| ID | 原始需求含义 | 计划覆盖 |
|---|---|---|
| R1 | JS 插件和 WASM 插件进入同一插件列表；插件来源可由调用方任意提供。 | 插件来源解析器、统一版本化 ABI、两种插件 adapter。 |
| R2 | 唯一顺序来自 `plugins[]`，插件逐个串行执行；执行每项前都处理 semantic。 | 有序 dispatcher、逐插件语义快照和失效规则。 |
| R3 | Oxc 官方变换作为 Rust 编译的 WASM 插件，按功能尽量拆分，命名 `oxc_transform_*`。 | 分类、隔离选项、顺序约束与 WASM 导出。 |
| R4 | 代码生成在 Rust 中用原生 `oxc_codegen` 完成。 | 删除 Web printer 的 transform 路径并统一原生输出。 |
| R5 | 删除原流水线中的全局 visitor 阶段和结尾 lower 阶段。 | `transform` 只负责 parse、按序 plugins、native codegen；旧能力迁为显式插件。 |
| R6 | 采用 `oxc-from-estree`，将 JS Oxc ESTree Program 转成 Rust Oxc Program。 | 同版 parser/converter/crates、N-API/WASI bridge、arena 生命周期和 round-trip。 |
| R7 | 升级 Oxc 版本。 | Oxc Rust crate、npm parser/types/transform、bindings、WASM toolchain 与锁文件对齐。 |

## 已核实基线与版本决定

- 本地仓库当前直接 Oxc 版本是 **0.157.0**：Rust crates 在 [Cargo.toml](../../../Cargo.toml)，npm parser、transform 和 types 在 [package.json](../../../package.json)。`transform()` 目前在 [src/ts/transform.ts](../../../src/ts/transform.ts) 运行 JS 全局 visitor 和 plugins，再调用 Web printer，最后可选调用 Rust `lower()`。
- 截至 **2026-12-25**，Oxc 官方最新稳定 crates release 是 **0.164.0**，发布日期为 2026-12-21，MSRV 为 Rust 1.98。用户指定的 `oxc-from-estree` 当前主分支 Cargo manifest 将 AST crate 固定到 0.164.0、N-API 固定到 3.17.0；浏览器 WASM 示例使用 parser → converter → native codegen。计划因此选 **0.164.0** 作为锁步升级目标，而不是只升级 parser 或单一 crate。
- 该 converter 的 registry 可用版本未能从 crates.io/index 端点确认；GitHub 仓库 Cargo.toml 写 `publish = true`，GitHub Releases API 为空。仓库约定要求从 registry 解析依赖。**依赖接入任务以 `oxc-from-estree` 0.1.0（或其同一 Oxc 0.164.0 的已发布版本）能从 crates.io 获取为前置条件；如果尚未发布，先由 converter 仓库发布。计划不加入 Git/path 依赖。**在该前置条件满足前，native bridge 任务不可开始。
- `oxc-from-estree` 输入契约针对同版 Oxc Parser 输出，并非承诺支持 Babel/Acorn 或任意版本 ESTree。保留原始 sourceText/comments；其 `Options` 有默认递归深度 512、节点上限 1,000,000。
- 项目代码阶段按测试政策默认为 **unstable**。新增保留自动化测试仅覆盖代表性成功路径，并以项目总测试代码占比 15% 为理想上限、30% 为硬上限；所有显式要求仍必须在验收中验证，超出保留测试范围的检查使用临时复现或直接检查。基线占比由 WP-01 实测记录。

## 执行图

```text
[01] 输入 filename + sourceText + plugins[] + host resolver
  -> [02] Oxc Parser 0.164.0 解析 -> JS Oxc ESTree Program
  -> [03] 依次取 plugins[i]，不添加、排序或重排任何插件
       -> [03.1] 将当前 ESTree 转为 Rust Program；构建本插件的 semantic
       -> [03.2] 运行一个 JS / WASM / oxc_transform_* 插件
       -> [03.3] 收集结果与诊断；更新 ESTree Program
       -> 回到 [03.1]，以更新后的 Program 为下一插件重新构建 semantic
  -> [04] 最终 ESTree -> Rust Program -> oxc_codegen
  -> [05] 返回原生生成代码、最终 ESTree Program 与诊断
```

## 变更范围和迁移

- `TransformOptions.visitor` 删除；`plugins[]` 成为唯一变换序列。JS 插件只有统一的 `run` 操作，需要节点遍历时可在插件内部显式调用保留的 `traverse()` 工具。
- `TransformOptions.semantic` 删除。每个插件都收到对应当前 Program 的只读语义快照；该快照在本插件改 AST 后失效，不向下一个插件复用。
- `TransformOptions.lower` 及末尾单独 lowering 阶段删除。原 `lower`/`lowerSync` 的 TS、JSX、目标环境功能迁移为显式 `oxc_transform_*` 插件；不保留绕过插件 dispatcher 的另一套 native 变换路径。
- `generate()` 若保留公开导出，也必须通过同一 converter/native codegen 适配层实现。`transform()` 最后始终走 native `oxc_codegen`。
- `result.program` 继续是插件处理后的 Oxc ESTree JS 对象；末尾 native codegen 使用转换得到的 arena Program，不把 Rust arena handle 暴露到 JS。
- Node 和浏览器继续使用 WASI-only 包。官方 `oxc_transform_*` 可作为同一个已发布 WASM artifact 中的独立导出/插件描述符，避免每个 Oxc 变换都增加一个包级 wasm 文件；外部 WASM 由调用方 resolver 加载。

## 路线与依赖

| 顺序 | 工作包 | 依赖 |
|---|---|---|
| 1 | [WP-01 版本与 converter 前置条件](tasks/01-version-and-converter.md) | 需要 converter crate registry 发布可用性。 |
| 2 | [WP-02 ESTree/native bridge 与 semantic](tasks/02-native-bridge.md) | WP-01。 |
| 3 | [WP-03 插件 ABI 与串行 dispatcher](tasks/03-plugin-runtime.md) | WP-02。 |
| 4 | [WP-04 Oxc 官方变换插件](tasks/04-official-transform-plugins.md) | WP-02、WP-03。 |
| 5 | [WP-05 原生 codegen 与 API 迁移](tasks/05-native-codegen-api.md) | WP-02、WP-03；与 WP-04 的插件出口对接后完成。 |
| 6 | [WP-06 文档、集成与发布检查](tasks/06-integration.md) | WP-01 至 WP-05。 |

WP-02 的 converter registry 前置条件是当前唯一外部阻塞；其余路线和设计已确定。

## 设计导航

- [架构与模块职责](design/architecture.md)：数据表示、模块切面、单 WASM 交付方案。
- [插件和 AST 契约](design/contracts.md)：统一 descriptor、语义快照、ABI、错误与兼容行为。
- [流水线与失败路径](design/flows.md)：执行、diagnostics、插件来源解析和资源生命周期。
- [已定选择与条件](design/decisions.md)：Oxc 0.164、插件拆分边界、converter 发布前置条件。
- [新增术语](design/glossary.md)：本重构中的 ESTree/native Program、plugin adapter、semantic epoch 与 WASM ABI。

## 完成条件

交付以 [acceptance.md](acceptance.md) 的需求映射为准。所有插件按输入顺序各执行一次，逐项收到最新语义；JS/WASM 插件可混合；Oxc 官方插件以 `oxc_transform_*` 名称显式出现且没有隐藏默认变换；变换后的 Program 经 converter 转为 Rust AST，并由原生 codegen 返回代码。Oxc 依赖及 lockfile 对齐，Node/Chromium WASI 构建、包内容、README 和 CI 验证全部通过。

## 资料来源

- 本地现状：[transform.ts](../../../src/ts/transform.ts)、[parse.ts](../../../src/ts/parse.ts)、[generate.ts](../../../src/ts/generate.ts)、[lower.ts](../../../src/ts/lower.ts)、[Rust transformer](../../../src/rs/transform.rs)、[Cargo.toml](../../../Cargo.toml)、[package.json](../../../package.json)、[README.zh.md](../../../README.zh.md)、[transformer-research.md](../../transformer-research.md)。
- 用户指定的 converter：[仓库](https://github.com/inschrift-spruch-raum/oxc-from-estree)、[0.164.0 manifest](https://github.com/inschrift-spruch-raum/oxc-from-estree/blob/3a3354dcb1258d7fbe5a643568d28eda162d2515/Cargo.toml)、[公共转换入口](https://github.com/inschrift-spruch-raum/oxc-from-estree/blob/3a3354dcb1258d7fbe5a643568d28eda162d2515/src/convert/program.rs)、[WASM 示例](https://github.com/inschrift-spruch-raum/oxc-from-estree/tree/main/examples/wasm)。
- Oxc：[0.164.0 官方 release](https://github.com/oxc-project/oxc/releases/tag/crates_v0.164.0)、[Rust transformer 实现](https://github.com/oxc-project/oxc/tree/crates_v0.164.0/crates/oxc_transformer/src)、[crates.io oxc_transformer 0.164.0](https://crates.io/crates/oxc_transformer/0.164.0)、[npm parser 0.164.0](https://registry.npmjs.org/oxc-parser/0.164.0)、[@oxc-project/types 0.164.0](https://registry.npmjs.org/@oxc-project%2Ftypes/0.164.0)。

---
