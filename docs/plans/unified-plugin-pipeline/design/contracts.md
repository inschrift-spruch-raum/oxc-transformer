# 插件与 AST 交接契约

## 插件列表

`TransformOptions.plugins` 是唯一的插件 sequence。dispatcher 严格按数组下标串行调用，每项一次；不自动插入 TypeScript、JSX、目标环境变换、global visitor 或 preset，不按 plugin kind 排序。插件的源解析/加载不改变所列顺序。

统一逻辑接口：

```ts
interface PluginInput {
  readonly filename: string
  readonly sourceText: string
  readonly comments: readonly Comment[]
  readonly program: Program
  readonly semantic: SemanticSnapshot
}

interface PluginOutput {
  readonly program?: Program
  readonly diagnostics?: readonly Diagnostic[]
}

interface TransformPlugin {
  readonly name: string
  readonly kind: 'js' | 'wasm'
  run(input: PluginInput): PluginOutput | Promise<PluginOutput>
}
```

JS 插件可就地修改 `input.program` 或返回替换 Program；WASM adapter 接受相同的 ESTree/semantic 逻辑输入和输出。内部 JSON wire DTO 和 WASM memory transfer 细节由版本化 ABI 定义，不允许跨模块 Rust 内存布局、Arena pointer 或 `Scoping` handle。

上文签名是 JS 与独立 WASM adapter 的回调接口。官方工厂返回同一 `plugins[]` 联合类型的内置 WASI descriptor：它在一个 N-API 回调中将当前 Program 导入、构建 fresh scoping、执行所选 Oxc pass，再序列化 Program/语言模式与诊断；不另外导出未被消费的语义 DTO。

## 任意来源与 WASM ABI

- 调用参数可携带直接 JS plugin 或 caller-resolved WASM plugin descriptor。可选注入 resolver 把 URL、`Uint8Array`、`WebAssembly.Module` 或调用方私有 registry/file locator 转成 adapter。resolver 不自行添加隐式 plugin。
- WASM module 遵循带主版本的 Oxc transformer plugin ABI：发现/校验 ABI 版本后，收取 UTF-8 JSON request（包含 plugin options、当前 Oxc ESTree DTO、sourceText、comments 与该轮 semantic DTO），返回 JSON response（Program DTO 和 diagnostics）。request/response 需设置长度/深度/节点限制；adapter 将 malformed output、unsupported ABI/import 和 guest trap 转为带 plugin 名称、序号的宿主错误。
- plugin 来源的位置和加载方式不属于 AST pipeline contract；内置 loader 不自动访问网络、文件或 registry。宿主 resolver 可按需提供。Node 与 browser adapter 必须分别在其受支持的 WASI/WASM 运行时执行同一逻辑 ABI。
- JS plugin 与 WASM plugin 在一个数组中可以混排。插件异步时 dispatcher await 后再开始下一项；拒绝的 Promise/guest trap 停止后续执行并报告当前 plugin identity/index。

### Standalone WASM ABI v1

此协议用于外部插件。插件只需要宿主的标准 `WebAssembly` API，不需要 N-API 或 WASI 系统调用。调用方 resolver 返回 WASM bytes、`ArrayBuffer` 或已编译的 `WebAssembly.Module`；宿主不自行解析文件、URL 或注册表。v1 拒绝所有 imports，包括 WASI imports。

| 导出 | 签名 / 约定 |
| --- | --- |
| `memory` | 单个导出的非共享线性内存，使用 32 位地址。 |
| `oxc_plugin_abi_version` | `() -> i32`；返回 `1`。 |
| `oxc_plugin_alloc` | `(length: i32) -> i32`；返回非零、可容纳 `length` 字节的地址。 |
| `oxc_plugin_transform` | `(pointer: i32, length: i32) -> i64`；高 32 位为响应指针，低 32 位为响应字节数，两者按无符号整数解释，指针和长度均非零。 |

```text
1. 宿主解析模块并检查 imports，创建新实例，协商 ABI 版本
2. 宿主分配请求区、写入 UTF-8 JSON、调用 transform 一次
3. 宿主从当前线性内存读取有界响应，校验并恢复 Oxc AST 字面量
4. 宿主丢弃实例，不保留 guest memory、地址或 Rust handle
```

请求对象字段：`filename`、`sourceText`、`comments`、`program`、`semantic`，以及可选 `options`。响应对象字段：可选 `program`、可选 `diagnostics`；缺少 `program` 则沿用输入 AST。响应可复用请求区；内存增长后以当前 `memory.buffer` 为准。没有 `dealloc` 导出，实例与宿主输入输出字节都不跨调用复用。

请求和响应分别受 16 MiB UTF-8 字节、128 层深度（根为第 0 层）和 100 万个 JSON 值的预算约束。显式保留 AST 的 `null` 子槽、原始字面量拼写和 UTF-16 位置；BigInt 和 RegExp 在 wire 上用 `value: null` 加对应的 `bigint` 或 `regex` 元数据表示，解码后恢复 JS 值。AST 的 `parent` 回指不进入 DTO；其他循环引用和稀疏数组无效。拒绝非法 UTF-8、无效 JSON、越界指针和不兼容模块；JavaScript 执行核心会用插件名和数组下标包装错误。线性内存边界检查与 DTO 限制不是运行时间或进程资源隔离：执行同步 guest 时没有 CPU 超时，调用方只能加载自己信任的模块。

## Semantic snapshot

- 在每一项 `plugins[i]` 开始之前，基于插件 i 收到的当前 Program 构建一次新的 semantic snapshot。snapshot 包含当前 Oxc semantic scopes/symbols/references/diagnostics 以及该输入版本的 sourceType；它是只读且仅属于这一轮的值。
- Oxc Rust `NodeId`、scope/symbol/reference id 仅在该 semantic snapshot 内有效，不保证跨 plugin 稳定，也不是 JS object identity。range/name/parent join 不构成强关联。插件若需要直接将 semantic symbol 指回某个 JS 节点，必须由 bridge 在同一次 converter+semantic transaction 中给出已验证 sidecar 映射；否则 API 明确只提供 snapshot 数据。
- 一个 JS plugin 修改 Program 后，它已有 semantic 立即失效。下一插件必须基于修改后的 Program 重新构建。若插件 i 是 Oxc native transform，SemanticBuilder 的结果可以直接作为该变换的 scoping；该变换后不复用返回的 scoping 给 plugin i+1。
- parser/converter 致命错误阻止首个 plugin。semantic diagnostics 是 snapshot 内容；JS/plugin ABI 按约定读取并决定能否继续。Oxc 官方 plugin 按 Oxc transformer 对当前输入的诊断/变换规则返回其诊断。不能把普通 semantic diagnostic 静默丢弃。

## ESTree 与 Rust AST

- source producer 为同一 Oxc 版本的 parser；保存原始 `sourceText` 与 comments，并按照 `oxc-from-estree` 契约调用 `from_estree(Env, Program, comments?, Utf16String?, Allocator, Options)`。
- 当前语言模式随 Program 传递，而不是每轮从原始扩展名重新猜测。ESTree `Program.sourceType` 表示模块类别，不包含 TS/JSX/DTS 标记；转换器的 `Options.source_type` 单独接收这些标记。原生适配器应保留 Oxc 变换后 Program 的语言模式：例如 TS 擦除后按 JS/JSX 重新导入，不能因为文件名仍是 `.ts` 就再次启用 TS pass。JS 和外部 WASM v1 沿用当前语言模式；收到超出该模式的 AST 时报告转换错误。
- JS `start`/`end`/`range` 为 UTF-16 code units；converter 借源映射生成 Rust UTF-8 byte spans。不得在 Rust codegen 或 semantic 中重用 UTF-16 offsets 作为字符串字节位置。Unicode astral chars、BOM、CRLF、无 range 模式、comments、hashbang 和原始/合成节点是明确验收项。
- AST 输入限制（converter depth/node budget）必须可配置或通过明确默认值拒绝超限输入；字段/节点不支持、sourceType 冲突、无效位置和格式错误需报告路径定位的诊断/错误。禁止 panic 或不受控递归。
- `Program` 的 JSON round-trip 需要保持 Oxc 字段形态、BigInt decimal string、RegExp pattern/flags、literal raw、TS/JSX、directives、comments、hashbang、null 子槽/Elision。不能只验证简单 JS 语法。 对于合成 literal 的 `raw: null`，仅传给转换器的按需副本省略该字段，公开 ESTree 保留原形态。默认转换器深度和节点上限分别为 512 和 1,000,000。

## Native codegen 与结果

- 每次 `transform()` 最终通过 `oxc_codegen::Codegen` 输出 code。原生 source map options 明确指向原始源；对 span=0 或插件改写/新建节点，map 精度按 Oxc Codegen 能力描述，不承诺推导不存在的原始位置。
- `TransformResult.program` 是最后插件输出的 ESTree Program，不是 Codegen 后重解析的 AST。`errors/diagnostics` 保留 parser、converter、semantic 与 plugin 诊断的来源和顺序。
- 无插件时只 parse 并 codegen。Oxc 官方变换只有显式放入 `plugins[]` 才运行。
- `generate()` 若继续公开，只接受兼容的 Oxc ESTree Program，通过相同 converter 和 Rust codegen adapter 执行，不得保留 Web printer 路径。原 `lower/lowerSync` 的能力改由 `oxc_transform_*` plugin options 提供。

---

