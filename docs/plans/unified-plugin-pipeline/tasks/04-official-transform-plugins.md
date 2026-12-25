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

## Oxc 0.164 拆分能力表

下表是源码验证，不表示导出已经实现。依据 [public 入口](https://github.com/oxc-project/oxc/blob/crates_v0.164.0/crates/oxc_transformer/src/lib.rs)、[options](https://github.com/oxc-project/oxc/blob/crates_v0.164.0/crates/oxc_transformer/src/options/mod.rs) 和 [环境选项](https://github.com/oxc-project/oxc/blob/crates_v0.164.0/crates/oxc_transformer/src/options/env.rs)。

| 功能组 | 公开门控与实现约束 |
| --- | --- |
| TypeScript | `program.source_type.is_typescript()` 一律挂载 TypeScript pass，没有公开禁用开关。若某个独立 JS/JSX/ES 插件收到 TS Program，应报告前置条件不满足，而不是隐式擦除类型或篡改 source type。 |
| 标准与旧式装饰器 | `DecoratorOptions.lower` 可固定开关；标准装饰器需要当前 scoping 的装饰器/自动访问器标志。JS 可单独运行；TS 旧式装饰器元数据依赖尚未移除的类型，必须与 TS 转换同组。仅擦除 TS 类型时显式保留装饰器。 |
| JSX | JSX 配置可独立开关；其实现还接收 `env.es2018.object_rest_spread`，需要两者联动时放到同一组。核对默认 JSX 选项和投影后 source type，避免独立插件偷跑 JSX。 |
| ES 语法 | `EnvOptions` 公开 ES2015–ES2022 与 ES2026 各组选项，可按独立特性 gate 进一步拆分。类属性和装饰器共用类降级状态，组合先后必须对照上游；不得只设一个广义 `target` 就假称只跑单项。 |
| 正则 | 独立 `env.regexp`；上游在语法转换后执行。调用方需要这一语义时把正则放在相关语法插件之后。 |
| 上游集成插件 | `plugins.styled_components` 与 `plugins.tagged_template_transform` 分别有公开门控；只在明确请求对应功能时启用。 |
| Proposals | 该版本 `ProposalOptions` 无已实现的独立变换，不暴露仅执行空操作的插件。 |

各组通过公开 `Transformer::build_with_scoping` 运行，不复制私有 pass。统一 dispatcher 不替调用方调整顺序；涉及装饰器、JSX 或 ES 降级的顺序效应必须用实际 ESTree 往返样例验证。

### 已验证的 Rust 隔离边界

[内部选择器](../../../../src/rs/official.rs)从禁用 JSX 和装饰器、未选环境特性的配置开始，只投影指定的功能及其共享参数。名称目前仅是内部候选，不是已导出的 WASM API。

- **类型、JSX 与环境特性：**原生测试先擦除 TSX 类型，再单独降低可选链，最后运行 JSX。输入语言从 TSX 变为 JSX；前两项保留 JSX，三项均保留未请求的 `??`。任何非 TS pass 收到 TS Program 都会显式报前置条件错误。
- **类与装饰器：**原生对照验证静态块可独立转换而不改普通字段；带装饰器或自动访问器时，独立类元素转换会拒绝输入。需要同一遍历时使用显式组合，保留字段、静态块和装饰器共享的 Oxc 上下文。
- **异步与正则：**原生对照验证普通 `async function` 与 `async function*` 可以独立降级；启用正则 dotAll 不会降低可选链。BigInt 等目标检查只报告诊断，不假定能把语法改写为旧环境兼容代码。ES2015 箭头选项是上游显式可用、但默认未启用的实验选项。
- **JSX pragma：**源码注释不会开启已禁用的 JSX。上游仅扫描当前第一条语句之前的注释；先插入合成首语句的其他插件可能改变该范围。需稳定指定 JSX runtime、factory 或 import source 时使用显式插件参数，不依赖晚运行时重认注释。

内部目标查询 `TargetFeatures` 使用同版 Oxc 的 `from_target_list`，只返回目标选中的环境 gate 和标准装饰器标记。返回列表不是执行序列，不会自动选择组合插件、重排用户插件或追加统一 lowering 阶段。

这些检查直接对 Oxc 原生 Program 执行，不能替代最终 ESTree 往返与 WASI 入口验证。

## 依赖与验收

**依赖：** WP-02、WP-03；WP-01 Oxc 0.164 pin。

**验收证据：**

- 能从公开 exports 构造 `oxc_transform_*` 插件项，并按调用方顺序与 JS/外部 WASM plugin 交错执行。
- 每项只运行其 descriptor 配置的 family；代表性输出与同版 Oxc official `oxc-transform@0.164.0`/Rust transformer 行为一致。
- 公开 options 覆盖原 `lower` 已支持的 target、JSX、minify 和 native source map 语义；不可拆分 family 有具体 Oxc 依赖证据和对应名称。
- `plugins: []` 不运行任何 Oxc transform；源中无默认 end-stage transform。

**保留测试范围：**项目 unstable；保留一条代表性 TS/JSX/target happy-path chain。每个 family 的其余行为通过 existing official compatibility tests 或临时对照检查验证，不新增穷举 suite。

---
