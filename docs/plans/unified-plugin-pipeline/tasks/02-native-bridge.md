# WP-02：ESTree/native Program bridge 与逐项语义

## 交付

建好同一 N-API/WASI 适配层，能从当前 JS Oxc ESTree Program、原始 sourceText 和 comments 构造 Rust Program，执行 Oxc semantic 或 native plugin，再把 Program/semantic DTO/diagnostics 安全返回 JS。

## 覆盖需求

R2、R6、R7。

## 依据

- [插件契约](../design/contracts.md#estree-与-rust-ast)、[架构](../design/architecture.md#native-bridgerustwasi) 与 [失败流程](../design/flows.md)。
- converter 的 [from_estree source](https://github.com/inschrift-spruch-raum/oxc-from-estree/blob/3a3354dcb1258d7fbe5a643568d28eda162d2515/src/convert/program.rs) 和 [Options](https://github.com/inschrift-spruch-raum/oxc-from-estree/blob/3a3354dcb1258d7fbe5a643568d28eda162d2515/src/options.rs)。
- 当前 [parse.rs](../../../../src/rs/parse.rs) 和 [semantic.rs](../../../../src/rs/semantic.rs)。

## 工作

1. 在 `src/rs` 增加 converter adapter，复用同一 0.164 native crate graph；输入 N-API Program object、原始 comments 和 UTF-16 source string，设置与 parser sourceType/语言模式相同的 Options。
2. 实现 callback 内 AST 生命周期：在同一 WASM/N-API callback 里拥有 Allocator、source、converted Program 和任何 semantic/scoping；只把 JSON/DTO/string/diagnostic 返回 JS，禁止暴露长期 arena handle。
3. 建立一个“准备当前 plugin 输入”的入口：`from_estree` → `SemanticBuilder` → 诊断收集 → 输出语义快照；Oxc native plugin 可以在同一 Rust 调用中把 scoping 交给 Oxc Transformer，避免重复 semantic build。
4. 保持 ranges/positions 一致：ESTree UTF-16 → Rust UTF-8 byte spans；处理无 ranges、astral Unicode、CRLF、BOM、合成 span、sourceType 与 comments/hashbang。comments 与 sourceText 按 converter 输入合同一起传递。
5. 明确支持节点/值往返，包括 TS/TSX、JSX、directives、null/Elision、BigInt、RegExp、literal raw。对 converter 不支持的节点、非法 fields、深度/节点超限、sourceType 冲突返回有路径的错误或 Oxc diagnostic，不 panic。
6. 将 semantic snapshot DTO 改为和当前 Oxc 0.164 native builder 兼容的类型，标明 ID 仅本轮有效。只有实现同一转换/语义 transaction 可验证 sidecar 时才宣称 JS node identity，否则只公开 scopes/symbols/references 的快照信息。
7. 迁移公开 `analyze/analyzeSync` 到同一 Oxc 0.164 bridge（或维持对现有公共 DTO 的兼容 adapter）；不再依赖 Oxc 0.151 的 npm analyzer 来为 0.164 AST 编号。

## 依赖与验收

**依赖：** WP-01 版本锁步，及 D7 中获准锁定的转换器 GitHub 提交。

**验收证据：**

- 对同版 Oxc Parser 输出 Program 调用 converter，Rust AST 可由原生 codegen 输出；comments、literal 和 TS/JSX字段保持语义。
- 当前 program 每次准备都产生新 snapshot；前序插件修改后下一次 scopes/symbols/references 反映更新，不复用旧 IDs。
- Unicode offsets、sourceText/comments、sourceType、超限或 invalid AST 走规定转换；验证涵盖 temporary cases。
- 所有 allocator/native references 只在 N-API callback 内有效；Node 和浏览器 WASI 运行不存在 napi handles/arena 生命周期错误。

**保留测试范围：**项目 unstable；最多保留一条代表性成功 round-trip happy path，沿用现有兼容测试入口。其余字段/编码/错误边界通过临时复现和 direct inspection 验收后删除临时用例。

---
