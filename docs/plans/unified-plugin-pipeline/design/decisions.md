# 设计决定与待验证条件

## D1：目标 Oxc 版本选 0.164.0

**状态：已定。** 计划采样日 2026-12-25 的 Oxc 官方 `crates_v0.164.0` 是最新稳定 crates release；用户指定 converter 的 Cargo manifest 和公开示例也依赖 Oxc 0.164.0。统一锁步版本能满足 converter AST 输入契约。0.157 → 0.164 涉及 0.x breaking AST 变化，必须更新所有直接/开发/生成依赖与 lockfile，并重新核对 fields/types，而非只改 Cargo.toml 一个数字。

## D2：JS ESTree 是 plugin 间的公开交接表示

**状态：已定。** 与 JS plugin 作者暴露的现有 Oxc ESTree API 一致。每次进入 JS/WASM plugin 前转换到 Rust Program；plugin 后回到普通 JS ESTree。Rust Arena 与语义 scoping 不跨 N-API call/module 作为裸 handle 逃逸。当前 converter 的 Node-API `Object` 输入适合 WASI/emnapi 同进程交接。

## D3：plugin array 不注入默认项

**状态：已定。** 每一项均来自调用方传入的 `plugins[]`，并原位顺序串行执行。Oxc 官方变换也是 plugin factory/descriptor；没有变换时没有隐藏 TS、JSX 或 target lowering。

## D4：按 Oxc 公共选项拆分官方变换，保留不可分组

**状态：实施期用上游源码和代表性对照验证。** 0.164 transformer 源码有 TypeScript、decorator、JSX、regExp、proposals 和 ES2015/16/17/18/19/20/21/22/26 modules；对外 `Transformer` 仍将这些子模块编排在私有的一次 traverse 里。计划以可独立启停的 public options 形成 `oxc_transform_*` family；若子变换依赖共同 TraverseCtx、helper、scoping 或固定先后，就将它们留在一个名字清晰的 WASM plugin family，不复制 Oxc 私有算法。dispatcher 不改写用户数组顺序。

## D5：WASM 外部插件来源经 caller resolver + 版本化 DTO ABI

**状态：计划选择。** 位置和分发形式可以由调用方任意支持；核心 transform 不自己 fetch URL、读文件或访问 package registry。caller resolver 解析调用输入并生成统一 adapter。跨 WASM module 用版本化 JSON Oxc ESTree/semantic DTO 协议，不传 Rust 布局或指针，以便不同语言和 build source 可实现。Node/browser 提供 host adapter。具体 ABI revision、memory ownership 与 capability allowlist 属 WP-03 验收的一部分，不需要调用方在计划阶段逐字段决定。

## D6：末端 native codegen；旧末端 lowering 迁为插件

**状态：已定。** `oxc_codegen-web` 不再是 transform 输出链路；现有 `lower` 的功能由显式 Oxc plugin descriptors 承接，native `Codegen` 总是最后一个输出阶段。`traverse()` 可继续作为 JS plugin authoring helper，但移除 `TransformOptions.visitor` 全局预阶段。

## D7：converter crate 的 registry 条件

**状态：待外部条件验证，影响 WP-01/WP-02。** 当前 converter repo manifest 宣告 package `oxc-from-estree 0.1.0`、`publish = true`、Oxc crates `=0.164.0`、`napi = "=3.17.0"`、Rust 1.98。GitHub repo 近期活跃但无 GitHub Releases；registry API/index 在调研时无法读取，故没有证据确认 crate 已公开发布。项目 AGENTS 要求从 registry 解析依赖。实现前必须以 `cargo info oxc-from-estree@0.1.0` 和 registry index/package 检查其已发布，并锁定与 0.164.0 对齐的 release；如未发布，需先完成 converter 仓库的 registry publish。若发布不可行，则需用户明确授权改变依赖来源约定后才能采用 Git commit 或维护本地 importer。

---

