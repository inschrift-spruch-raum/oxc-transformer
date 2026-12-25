# 计划术语增量

本仓库没有单独的 authoritative glossary。以下新增语义在实现时由 WP-06 合并进 `README.md` 和 `README.zh.md` 的术语/插件章节；不在计划阶段新建根级 glossary。

| 术语 | 定义、范围与关系 | 证据和状态 |
|---|---|---|
| Oxc ESTree Program | 由同版 Oxc Parser 产生、在 JS 侧可编辑的 Oxc ESTree `Program` 对象树；是本计划中 JS 插件和调用方可见的 Program 形式。它不是 Rust arena Program。 | R6；仓库当前 ParseResult 已返回 JS Program；建立。 |
| Rust Oxc Program | 由 `oxc-from-estree` 在当前 N-API 调用的 `Allocator` 中构造的 `oxc_ast::Program<'a>`；供 `SemanticBuilder`、Oxc transformer 和 `oxc_codegen` 使用。生命周期不得超出 arena/source。 | 用户指定 converter interface；0.164.0 crate/API 已核对；建立。 |
| Plugin adapter | 把一种 plugin 实现或加载来源适配成统一 run(input) contract 的薄层；JS function 与外部 WASM module 都填入 `plugins[]` 同一位置。Resolver 创建 adapter 但不排序。 | R1/R2；本计划设计选择；待 WP-03 验证。 |
| Semantic epoch / 语义轮次 | 针对某个 plugin 开始执行前当前 Program 构建的只读 semantic snapshot；AST 一经插件修改，该轮 snapshot 作废，下一项重新构建。 | R2；本计划定义；建立。 |
| Oxc transform plugin | 一项显式 `oxc_transform_*` descriptor，封装一组可分离的 Oxc Rust 官方变换和其 options；作为 WASM plugin 运行。不可独立的内部 pass 可保留为同组。 | R3；Oxc 0.164 Transformer module 与 public options；拆分边界待 WP-04 验证。 |
| Plugin ABI v1 | 外部 WASM plugin 和 host adapter 交换 AST、semantic、options、诊断的版本化 DTO 协议；不交换 arena pointers/native Rust layout。 | R1；本计划选择；待 WP-03 实现并确认 memory/import limits。 |

稳定词语 Program、Plugin、WASI、AST 使用其既有项目含义；此处只定义本计划新加的两种 Program 表示和逐插件语义轮次。

---

