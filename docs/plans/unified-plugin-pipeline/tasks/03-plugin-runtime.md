# WP-03：统一 plugin ABI 与有序 dispatcher

## 交付

公开并实现单一 plugin descriptor 与执行接口，支持 JS/WASM 混排和 caller-controlled arbitrary-source resolution；保证 semantic 每次在插件前新建、且严格按 `plugins[]` 顺序串行执行。

## 覆盖需求

R1、R2、R5。

## 依据

- [插件契约](../design/contracts.md)、[执行流程](../design/flows.md)、[决定 D3/D5](../design/decisions.md)。
- 当前 [TransformPlugin](../../../../src/ts/transform.ts) 同时包含 `run` 与 `visitor`，其 run/hook 排序需收敛为单操作。

## 工作

1. 定义公开 JS `TransformPlugin`/descriptor，单次 `run(input)` 接收 filename、原始 sourceText、comments、当前 Program、该轮只读 semantic snapshot；插件可改写/返回 Program 与 diagnostics。
2. 定义 WASM Plugin ABI v1：serialize/validate JSON DTO，不跨模块传递 native Rust layout、arena pointer 或 N-API handle；覆盖 capabilities/imports、payload/resource limits、version negotiation、guest trap 和 diagnostics。
3. 增加 caller-supplied `PluginSourceResolver`/adapter seam。resolver 可按 caller 支持的 URL、bytes/module、文件或私有 registry source 解析；执行数组固定不变，core transform 不隐式联网/读文件。
4. 在 `transform()` 中删除 global `visitor` pre-pass、`semantic` 可选开关及每个 plugin 的第二个 visitor hook。把原 traversal 功能保留为 JS plugin 内可调用的 `traverse()` utility。
5. 按数组原顺序 `await` 每个 plugin。进入每个条目前准备当前 Program 的语义；JS plugin 直接取得 DTO，WASM adapter 在 request 里收到同一输入状态和 semantic DTO。上一项返回的新 Program 成为下一项输入。
6. 定义 hard parse/conversion errors、ordinary semantic diagnostics、plugin diagnostics 和 JS/guest exceptions 的不同返回路径。plugin exception、非法 Program、ABI mismatch 停止剩余序列，并包含 plugin name/index。
7. 提供无隐式 plugin 的空序列：`plugins: []` 只解析并进行最后 native codegen。让调用方显式把 official `oxc_transform_*` descriptors 放进数组。
8. 迁移 TS public types、tsdown declarations、`index.ts` exports 和错误/diagnostic DTO；根据项目 0.1 unstable 状态明确移除 global visitor/semantic option 与 plugin visitor hook。

## 依赖与验收

**依赖：** WP-02 native bridge。

**验收证据：**

- 同一调用含 JS→WASM→JS plugin 时，各项只运行一次，顺序与输入数组一致，async plugin 完成后下一项才开始。
- 第二、第三项取得的是前序 AST 修改后的 semantic snapshot；旧 snapshot 不在 context 里被重用。
- 两种 plugin 的 errors、diagnostics、malformed AST 和 WASM source resolution 失败按契约处理；失败时后续 plugin 不运行。
- 任何 resolver 不会自动插入、并行执行或排序 plugin；Node/browser host 可执行同一 ABI adapter。

**保留测试范围：**只新增/保留一个能表达 mixed JS/WASM 顺序和 semantic 刷新的 happy path；异常/ABI/资源限制用临时模块与 direct checks 作为验收证据。

---
