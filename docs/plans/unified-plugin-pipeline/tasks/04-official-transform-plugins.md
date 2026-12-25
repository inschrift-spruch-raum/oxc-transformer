# WP-04：Oxc 官方变换作为 `oxc_transform_*` WASM plugins

## 交付

把当前 `lower()` 里的 Oxc 官方 TS、JSX、decorator 和 ECMAScript target transforms 变成显式 Rust/WASM plugin descriptors/export；按 0.164 public options 能独立配置的最小功能 family 拆分，并纳入用户 plugins[] 顺序。

## 覆盖需求

R2、R3、R5、R7。

## 依据

- [Oxc 官方 transformer 架构](../design/architecture.md#官方-oxc-plugin-exportsrustwasi)、[D4](../design/decisions.md#d4按-oxc-公共选项拆分官方变换保留不可分组)。
- [Oxc 0.164 transformer modules](https://github.com/oxc-project/oxc/tree/crates_v0.164.0/crates/oxc_transformer/src) 与当前 [transform.rs](../../../../src/rs/transform.rs)。

## 工作

1. 对 Oxc 0.164 `TransformOptions`、`EnvOptions` 和 `TransformerImpl` 的 public options/内部遍历顺序做一次 pass 能力表：哪些 family 可禁用其他 pass 单独执行，哪些必须共享 context/scoping/ordered visitor。此表是拆分验收依据。
2. 设计调用者可显式放进数组的 descriptor 名称，使用 `oxc_transform_*` 前缀。至少覆盖 TS、decorator、JSX、regexp/proposals，以及 Oxc 有独立 public feature gate 的 ES target family；具体 family 按实测隔离度定，不复制 Oxc private modules。
3. 用 Rust/WASI exports 封装每个可独立 family 的 options；每项输入当前 ESTree、sourceText/comments 和前置 semantic 状态，转成 Rust Program 后执行官方变换并返回 Program/diagnostics。共享依赖 pass 以单个有文档解释的 family 暴露。
4. 确保每个 plugin 自身不暗跑未请求 family；若调用 Oxc monolithic public Transformer，逐 family 构造只启用目标选项的 `TransformOptions` 并用输出对照确认。
5. 记录每个 plugin 的 syntax prerequisites、output stage、重复调用特性和组合约束。外层不自动修正传入顺序；例如 TypeScript、decorator、JSX 与 ES target 的先后由调用者通过插件数组表达。
6. 将 target/JSX runtime/import source、decorator、assumptions/helper 及 diagnostics options 暴露成每项 plugin 参数。任何旧 `lower` 行为必须能以显式 plugin 列表表达，不留隐藏统一 pass。
7. 在同一项目 WASI artifact 中按独立导出组织内置 plugins，避免引入多个必须分发的官方 .wasm 文件；manifest/declarations 同步导出 TS plugin factories。

## 依赖与验收

**依赖：** WP-02、WP-03；WP-01 Oxc 0.164 pin。

**验收证据：**

- 能从公开 exports 构造 `oxc_transform_*` 插件项，并按调用方顺序与 JS/外部 WASM plugin 交错执行。
- 每项只运行其 descriptor 配置的 family；代表性输出与同版 Oxc official `oxc-transform@0.164.0`/Rust transformer 行为一致。
- 公开 options 覆盖原 `lower` 已支持的 target、JSX、minify 和 native source map 语义；不可拆分 family 有具体 Oxc 依赖证据和对应名称。
- `plugins: []` 不运行任何 Oxc transform；源中无默认 end-stage transform。

**保留测试范围：**项目 unstable；保留一条代表性 TS/JSX/target happy-path chain。每个 family 的其余行为通过 existing official compatibility tests 或临时对照检查验证，不新增穷举 suite。

---
