# 总体验收

只有所有工作包通过并且本页映射全部满足，重构才算完成。自动化保留测试数量按项目 unstable 阶段及测试预算执行；以下验收范围不因测试预算而缩小。

## 需求覆盖

| 需求 | 工作包 | 完成证据 |
|---|---|---|
| R1 JS 与任意来源 WASM 插件 | WP-03、WP-06 | 版本化 ABI、caller resolver、Node/Chromium mixed plugin happy path；resolver 不改列表。 |
| R2 串行数组顺序和每插件 semantic | WP-02、WP-03、WP-04 | 一条 mixed sequence 证明顺序与更新；direct check 证明每轮 snapshot 新建、IDs 不跨轮复用。 |
| R3 Rust/WASM `oxc_transform_*` 且尽量拆分 | WP-04、WP-06 | public pass capability table、descriptor options、官方行为对照及命名/导出检查。 |
| R4 native `oxc_codegen` | WP-02、WP-05 | generated code 由 Rust Codegen；无 Web printer fallback；原生 comments/map 检查。 |
| R5 删除 global visitor 与末尾 lower stage | WP-03、WP-05、WP-06 | TransformOptions 无 visitor/semantic/lower stages，旧能力由显式 plugins 表达，README/TS declarations 对齐。 |
| R6 `oxc-from-estree` bridge | WP-01、WP-02、WP-05 | 锁定到 D7 授权的 GitHub 提交、converter same-version AST round trip、comments/UTF16/native codegen。 |
| R7 Oxc 升级 | WP-01、WP-04、WP-06 | Cargo/pnpm direct pins、lockfiles、MSRV、WASI browser runtimes 和 pack manifest 统一到 0.164.0 compatibility set。 |

## 系统级场景

1. **混合插件链：**传入 JS 插件 A、WASM 插件 B、JS 插件 C、一个 `oxc_transform_*` 插件 D；记录执行 trace 等于输入顺序，均只运行一次且不并发。
2. **semantic freshness：**A 新增/改名声明并返回 Program；B 的 semantic scopes/symbols/references 反映新的 AST；A 的 snapshot 在 B 不被沿用。
3. **native transform 与 output：**显式 TS、JSX、目标环境插件按指定顺序改变同一个 Program，最终 native codegen 输出目标代码；不放 Oxc plugin 时不发生这些改写。
4. **AST converter round-trip：**用 Oxc parser 0.164 输入带 Unicode astral chars、CRLF、comments、hashbang、BigInt、RegExp、TS/TSX、JSX、array holes/Elision 的 Program，经 converter 和 codegen 检查结构/代码/位置。
5. **source maps/comments：**原始位置 maps 适用于原始 sourceText，保留 comments 进入 native Program；零 span synthetic nodes 明确标记为没有可伪造的原始位置。
6. **plugin failures：**parse failure 不运行 plugin；bad ABI/invalid result/trap 阻断后续 plugin 并带 index/name 报错；semantic diagnostics 仍可交给 JS plugin 检查。
7. **双宿主：**Node 与有 COOP/COEP headers 的真实 Chromium 同用 WASI package；JS plugin、plugin loader 和 official built-ins 的 contract 一致。
8. **Package integrity：**pnpm frozen install、single WASI artifact、generated DTS/exports、package files、worker/loader 路径和 pack dry-run 一致。

## 必要检查入口

仓库已有脚本可作为集成命令：

```sh
pnpm run fmt:check
pnpm run lint
pnpm test
pnpm run build
pnpm pack --dry-run --json
```

Rust formatting 可用 `cargo fmt --check --manifest-path Cargo.toml`；WASI 编译由 `pnpm run build` 中现有 `build:wasm` 执行。Node 和 Chromium 必须通过项目 consumer/browser tests 或受控 smoke 验证，单靠声明检查不算。此计划撰写时没有运行实现验证命令。

## 实测记录（2026-12-25）

- 冻结安装、Rust 格式与锁定依赖检查、原生官方选择器用例、WASI/TypeScript 构建、TS 格式与严格 lint 通过。
- Node 与真实 Chromium 共通过 12 个测试文件、70 个测试；公开混合链包含 JS、真实独立 WASM、官方 TS/可选链变换和后续语义读取。
- 临时发布包冒烟覆盖 CommonJS、DTS、TSX、BOM、CRLF、astral Unicode、hashbang、数组空槽、BigInt、RegExp、普通注释、原始源码映射、错误短路和无效/循环 AST。另验证装饰器共享分组、正则隔离和 TypeScript 前置条件。
- 打包 dry-run 包含一个 WASI 二进制、匹配的 Node/浏览器加载器、worker 与声明；不包含 Web printer 或平台原生绑定。

## 总体风险和退出条件

- **Converter 不在 registry：**已获用户授权按 D7 锁定该 GitHub 仓库的完整提交。其他依赖仍走 registry。
- **Oxc pass 不可独立调用：**保留最小必要 `oxc_transform_*` grouping 并记录所需内部顺序；不得虚构独立功能或偷偷在 plugin list 外运行。
- **Semantic 与 JS node 强关联：**没有同 transaction sidecar 时只承诺 snapshot DTO；不可把 native node IDs 解释成 ESTree object identity。
- **source map 对新建节点：**合成/重置 span 没有原始映射。codegen 返回能力按真实 provenance 描述，不承诺映射精度回填。
- **WASM source platform support：**任意 source 需要 caller resolver 且必须符合支持的 ABI/host imports；“任意来源”不代表任意二进制都自动兼容 Node 和 browser。

---
