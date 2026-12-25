# 架构与模块职责

## 当前实现

- [parse.ts](../../../../src/ts/parse.ts) 调用 N-API WASI parse，取回 AST JSON 后在 JS 中恢复 Program；[parse.rs](../../../../src/rs/parse.rs) 在 arena 中解析，导出 UTF-16 ESTree JSON 和 comments。
- [transform.ts](../../../../src/ts/transform.ts) 先跑全局 visitor，随后依次执行 JS `run` 与 plugin visitor，打印到 JS 源码，再可选调用 [transform.rs](../../../../src/rs/transform.rs) 的 `lower_impl`。Rust `lower_impl` 重新 parse/semantic/transform/codegen。
- [generate.ts](../../../../src/ts/generate.ts) 使用 `oxc-codegen-web`；当前 Rust crate 已依赖 `oxc_codegen`。
- Rust 依赖族与 `@oxc-project/types`/parser/transform 当前 pin 0.157.0，JS printer 和语义分析器另有版本差异。

## 目标模块

### Host dispatcher（TypeScript）

唯一负责解析调用参数、按输入顺序执行 plugin descriptor、等待 async JS 插件、交付当前 Program 和上下文、应用插件结果、累计诊断，并在所有插件后调用 native codegen。dispatcher 不注入默认变换、不按插件类型重排、不单独跑全局 visitor 或结尾 lower。

`plugins[]` 中的 JS adapter 直接调用插件的一个 `run` 方法；WASM adapter 由调用方提供的 source resolver 将源加载成支持的模块并通过版本化 ABI 调用。来源可以是调用方能解析的 URL、字节、预编译 module 或其他 registry/file/source scheme；核心 dispatcher 只关心已解析的 adapter。resolver 只能解析和实例化给定条目，不得扩充或重排数组。

### Native bridge（Rust/WASI）

Rust N-API bridge 对每个插件的当前 JS Program 使用 `oxc-from-estree::from_estree` 创建 arena-backed `oxc_ast::Program<'a>`。`sourceText` 与单独的 comments 对象传入 converter；N-API callback 内保持 arena、source 和 AST 同寿命。语义构建和 Oxc 变换都在同一个 native Program 上操作。不得把 arena 指针或 Rust 引用持有到 callback 返回之后。

对于 JS 插件，bridge 在一次准备调用中构建并序列化当前语义快照。对于原生 Oxc plugin，bridge 可以把 semantic build 与该 plugin 的 native transform 融合在一次 N-API 调用，并把同一 `Scoping` 交给 `Transformer::build_with_scoping`，避免无意义地计算后丢弃。逻辑顺序仍为先分析当前 Program，再进入该项 plugin。

### 官方 Oxc plugin exports（Rust/WASI）

Oxc 0.164 `oxc_transformer` 的公开 `Transformer` 将 TypeScript、decorator、JSX、proposals、regexp 和多个 ECMAScript 年份 passes 组织成一趟 traverse，内部子模块大多是私有模块。计划在现有 Rust/WASI binding 中导出多个逻辑独立的 `oxc_transform_*` 插件操作；每项操作只启用对应公共 options 可隔离的 feature family。若有必须共用上下文或依赖 Oxc 固定顺序的子变换，合并在一个有文档说明的 plugin family 内，不复制上游 private implementation，不在 dispatcher 中暗排顺序。

每个逻辑 plugin 通过 N-API/WASM bridge 运行；它们可共处项目当前单一 WASM artifact，并由 TS adapter 映射为 `plugins[]` 中的单项 descriptor。此布局保持发布包的单 WASM 策略；第三方 WASM 不打包进该 artifact。

### Final native codegen

最后的 JS ESTree Program 交由同版 converter 建成 Rust Program，调用 `oxc_codegen::Codegen`，以原始 sourceText 生成输出和按需 source map。Rust 结果只作为字符串/map/diagnostics 返回，`TransformResult.program` 保持 JS ESTree。普通 comments 通过 converter 参数进入 Rust Program，按 Oxc codegen 规则打印。

## 目标数据流

```text
TypeScript caller: filename + sourceText + plugins[] + source resolver
  -> Rust/WASI Oxc parser 0.164 -> UTF-16 Oxc ESTree Program + comments
  -> for plugin[i], in caller order:
       ESTree -> from_estree -> Rust Program in scoped arena
       SemanticBuilder on exactly this Program
       -> JS run(Program, context.semantic) OR WASM ABI run(Program, semantic)
       -> plugin result becomes next JS ESTree Program
  -> final ESTree -> from_estree -> Rust Program -> oxc_codegen
  -> code / map / errors + final JS Program
```

## 版本耦合

`oxc-from-estree` 的根依赖 `oxc_ast`/`oxc_span` 等与 project native AST 必须是相同版本的 crate 实例；输入 ESTree producer 应为同版 `oxc-parser`。升级时同步 Cargo Oxc crates、Cargo.lock、npm `oxc-parser`、`oxc-transform`、`@oxc-project/types`、pnpm-lock 和 N-API/WASM runtime。当前 `oxc-codegen-web` 可移除；当前 `oxc-semantic` npm 绑定也可由 Rust native semantic bridge 替换，前提是 public `analyze` 行为被迁移。

---
