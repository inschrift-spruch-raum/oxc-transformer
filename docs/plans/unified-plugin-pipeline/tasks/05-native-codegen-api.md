# WP-05：原生 codegen 与旧 API 迁移

## 交付

删除 JS printer 与末端 standalone lowering 两条流水线，把最终生成统一到 Rust `oxc_codegen`；明确迁移 generate/lower 和 TransformResult 的外部语义。

## 覆盖需求

R4、R5、R6。

## 依据

- [native codegen contract](../design/contracts.md#native-codegen-与结果)、[dataflow](../design/architecture.md#final-native-codegen)。
- 现有 [generate.ts](../../../../src/ts/generate.ts)、[lower.ts](../../../../src/ts/lower.ts)、[transform.ts](../../../../src/ts/transform.ts)。

## 工作

1. 在 native bridge 中提供从任意有效 Oxc ESTree Program + sourceText/comments 到 Rust Program、再到 `oxc_codegen::Codegen` 的统一操作。
2. `transform()` 的 final step 无条件调用上述 native codegen；移除 `options.codegen` 中仅 `oxc-codegen-web` 支持的行为，映射 native `CodegenOptions` 并明确不可等价选项的迁移方式。
3. 如保留 `generate()`，更换实现为相同 converter/codegen adapter，类型声明和 `index.ts` 同步；不得用 `oxc-codegen-web` 作 fallback。
4. 移除 transform 的 `options.lower` 与 lower end-stage。原 `lower/lowerSync` 当前接受源文本的接口不再执行独立流程；将所有能力迁到 `oxc_transform_*` plugin factories，README 示例改为显式 `plugins: [...]`。
5. `TransformResult.program` 保持最终 plugin 产生的 JS Program，code/map 从它转换后的 native Program 生成；不返回 Rust handle或重新 parse code 伪造与输出同步的 AST。
6. native comments、hashbang、minification/source map 和原始 span 进入 Rust Codegen；清理 `oxc-codegen-web` 依赖与类型。source map 用原始 sourceText，synthetic spans 的有限精度写进文档。
7. 保留并汇总 parse/converter/plugin/codegen diagnostics；禁止把 map composition 失败静默回退到旧打印器。

## 依赖与验收

**依赖：**WP-02 converter/native AST；WP-03 dispatcher；WP-04 plugin exports 对接。

**验收证据：**

- 打印结果由 native `oxc_codegen` 生成；无 `oxc-codegen-web` runtime import，也无 transform→print source→lower reparse 链。
- 保留 generate 能力则通过原生 bridge；TS/JSX 注释、literal、hashbang、source map 和 native formatting 由 direct acceptance 验证。
- 旧 lowering 能力通过按序显式插件表达；无隐式 Oxc official pass。
- `result.program` 是最后 plugin Program，source map/diagnostics 与 codegen 实际 input 一致。

**保留测试范围：**保持一条代表性 plugin-to-native-codegen 成功路径；对 source map、comments、BigInt/RegExp、诊断和合成 span 做临时 direct cases。

---
