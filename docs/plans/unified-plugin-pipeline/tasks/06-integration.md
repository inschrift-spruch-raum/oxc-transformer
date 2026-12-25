# WP-06：文档、跨端集成与发布验证

## 交付

完成 TypeScript/Rust/WASM/API、依赖、文档、声明、包清单和 CI 的最终集成，并证明 Node 与 Chromium 消费者使用同一统一流水线。

## 覆盖需求

R1–R7。

## 依据

- 全计划 [acceptance.md](../acceptance.md)、[流程](../design/flows.md) 与 repo [AGENTS.md](../../../../AGENTS.md)。
- 当前 [README.md](../../../../README.md)、[README.zh.md](../../../../README.zh.md)、[transformer-research.md](../../../transformer-research.md)、[package.json](../../../../package.json)、[tsdown.config.ts](../../../../tsdown.config.ts) 和 [CI check](../../../../.github/workflows/check.yml)。

## 工作

1. 更新 `README.md` 和 `README.zh.md`：统一流水线和编号步骤、插件混排、显式 `oxc_transform_*` 用法、semantic 按轮失效、plugin source resolver、WASM ABI/host 要求、迁移破坏项和 source-map/comment 行为。
2. 更新 `docs/transformer-research.md` 的历史结论：清楚分开 2026-10 的旧快照和 2026-12 0.164 converter 后状态；补 primary source、版本耦合、reverse importer 新能力和限制，避免继续声称无公开 importer。
3. 更新 generated N-API `.d.cts`/TS declarations、`tsdown.config.ts` 与 exports；package files 只包含需要的单 WASI artifact、workers、声明与 docs，确保外部插件 source 不被误打包。
4. 在 Node 下构建/运行；在真实 Chromium cross-origin-isolated 配置下加载 host WASM、执行 mixed plugins 和内置 transform，验证 plugin sources/worker/loaders。
5. 执行 `cargo fmt --check`、`pnpm run fmt:check`、`pnpm run lint`、`pnpm test`、`pnpm run build` 及 `pnpm pack --dry-run --json`；以现有 [.github/workflows/check.yml](../../../../.github/workflows/check.yml) 为 CI 入口。不得以仅 TypeScript build 代替 WASI 构建。
6. 检查 single WASM package 内容、no `.node` artifacts、Rust 1.98 toolchain、pnpm frozen lock、package exports 和 N-API runtime peer ranges。
7. 根据不稳定代码测试政策审查 test code ratio：优先复用/迁移现有代表性成功用例，所有新增持久化测试共用整个项目预算；不为完成验收删 unrelated tests。若基线已超 30%，记录基线且不添加超预算 tests。
8. 形成接口迁移说明：替代 `TransformOptions.visitor` / `semantic` / `lower`、plugin visitor hook、`lower/lowerSync` 的示例；本计划不发布 npm，不创建 tag。

## 依赖与验收

**依赖：**WP-01 到 WP-05 全部完成。

**验收证据：**

- root package 与类型声明中的新接口一致；README 中无旧流水线陈述或旧调用方式作为推荐示例。
- Node 和 Chromium 使用相同顺序/semantic contract，并通过 CI build 与 mixed-plugin smoke。
- 所有仓库要求的 fmt/lint/test/build/pack checks 全过；新增 artifact 没破坏 N-API WASI-only 发布边界。
- converter version 和 package provenance 可在 Cargo.lock/registry metadata 中追溯。

**保留测试范围：**不新增 release/manifest 负向测试；复用现有 consumer/release/browser seams。跨端完整验收中其余条件由工作包验收脚本、CI 和临时复现覆盖。

---
