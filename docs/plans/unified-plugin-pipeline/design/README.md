# 设计索引

按入口和执行契约阅读：

1. [架构](architecture.md)：解释 ESTree 与 Rust AST 的转换点、JS/WASM plugin adapters 和 WASI 产物布局。
2. [插件契约](contracts.md)：定义 descriptor、顺序、semantic、错误与跨 WASM 交接。
3. [流水线](flows.md)：说明每项插件前处理 semantic、运行和停止条件。
4. [决定与验证条件](decisions.md)：记录 Oxc 锁步版本、拆分原则及 converter registry 条件。
5. [术语](glossary.md)：记录本计划新引入或改变语义的领域词。

仓库根约定和技术边界由 [AGENTS.md](../../../../AGENTS.md) 维护；现状说明另见 [中文 README](../../../../README.zh.md) 与 [Oxc transformer 调研](../../../transformer-research.md)。

此计划不涉及持久化数据 schema、UI 或远程部署，因此不单列 data/ui/rollout 设计文件。外部 converter 是否已发布是依赖前置条件，收录在 [decisions.md](decisions.md) 与 WP-01/WP-02。

---
