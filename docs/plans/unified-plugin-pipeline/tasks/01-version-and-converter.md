# WP-01：版本锁步与 converter 前置条件

## 交付

把项目依赖族从 Oxc 0.157.0 升到与 `oxc-from-estree` 配套的 Oxc 0.164.0，并确认 converter 能从 crates.io 解析。同步 Rust MSRV、N-API 版本、npm 包、工具运行时和 lockfile。

## 覆盖需求

R6、R7。

## 依据

- [架构](../design/architecture.md#版本耦合) 说明跨语言版本耦合。
- [决定 D1/D7](../design/decisions.md#d1目标-oxc-版本选-01640) 定目标与 registry 条件。
- 根 [Cargo.toml](../../../../Cargo.toml)、[package.json](../../../../package.json)、[pnpm-lock.yaml](../../../../pnpm-lock.yaml)、[Cargo.lock](../../../../Cargo.lock)。

## 工作

1. 在 crates.io index/`cargo info` 和 npm registry 确认 `oxc-from-estree` 0.1.0（或等价 0.164.0 release）、`oxc-parser`、`oxc-transform`、`@oxc-project/types` 0.164.0 可解析。记录实际发布时间/版本、依赖树与包校验值。converter 未发布时，本包标为 blocked；先在它自己的仓库准备已授权的发布，不添加 git/path/workspace/file dependency。
2. 以 Oxc 官方 0.164.0 为一致版本：更新 Cargo Oxc crate、`@oxc-project/types`、npm parser/transform 与兼容性 fixtures。保留官方源生成的 bindings 与 tests 所需 `oxc-transform@0.164.0`。
3. 加入 converter registry dependency，保证 `napi::Env/Object/Array/Utf16String` 使用兼容的 napi-rs 3.17.0；对齐 `napi` 和 `napi-derive`。为 0.164.0 所需 Rust 1.98 声明仓库 MSRV，并核对 build-toolchain workflow。
4. 评估和锁定 0.164 N-API WASI loader 需要的 `@emnapi/core`, `@emnapi/runtime`, `@napi-rs/wasm-runtime` 与 `@napi-rs/cli` 组合，使用 registry 元数据和真实 Node/Chromium build 证明匹配；不要仅按 parser binding 的版本猜测。
5. 移除后续已不再需要的 `oxc-codegen-web`、`oxc-semantic` npm runtime dependency 及 unused browser-specific bindings；若它们仍支撑公开独立入口，则由相应迁移包负责逐项替换，删除前先检查调用点。
6. 更新 `Cargo.lock`、`pnpm-lock.yaml`，确保 Oxc 0.157/0.152 或重复 napi major 版本不会遗留在 runtime tree；检查 `package.json` engine 与实际 Oxc 0.164 Node 要求兼容。
7. 记录并适配 0.160、0.161、0.162、0.164 的 AST breakages：Number/BigInt literal fields、ObjectMethodProperty、array Elision、NodeId/Comment/AstBuilder 等实际被本项目和 converter 触及的类型。
8. 先对现状统计产品与测试有效行基线，保存 `T/(P+T)` 比率。项目为 unstable；后续只保留有限成功路径自动化测试，理想总比率不超过 15%，绝不超过 30%。

## 依赖与验收

**依赖：** converter crate registry release 是外部前置条件；它未满足前 WP-02 至 WP-06 不进入依赖集成实现。

**验收证据：**

- Oxc Rust crates、JS parser/transform/types 和 converter 均解析为 0.164.0 对应版本；napi 共享兼容版本 3.17.0，MSRV 设为 1.98。
- 两个 lockfile 均可 frozen/offline reproduce dependency graph；没有被仓库约定禁止的本地或 Git dependency。
- WASI release build 能通过 N-API 3.17 绑定和 browser loader 链接。
- converter registry 条件若不成立，明确记录 crates.io publish 外部 blocker，而不是虚报任务已完成。

**保留测试范围：**不新增测试。版本和锁文件使用 metadata、build 与 pack 检查验证。

---
