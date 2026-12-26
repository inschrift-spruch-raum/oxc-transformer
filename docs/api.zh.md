# oxc-transformer API 树

```text
oxc-transformer
|-- "."（根入口）
|   |-- 运行时具名导出（49 个）
|   |   |-- 解析
|   |   |   |-- parse
|   |   |   `-- parseSync
|   |   |-- AST 与遍历
|   |   |   |-- createNode
|   |   |   |-- isNode
|   |   |   |-- visitorKeys
|   |   |   `-- traverse
|   |   |-- 语义分析
|   |   |   |-- analyze
|   |   |   `-- analyzeSync
|   |   |-- 代码生成
|   |   |   `-- generate
|   |   |-- 变换流水线
|   |   |   `-- transform
|   |   |-- 插件
|   |   |   |-- createWasmPlugin
|   |   |   |-- getOxcTargetFeatures（查询，不是工厂）
|   |   |   `-- 官方 Oxc 工厂（35 个）
|   |   |       |-- TypeScript、装饰器与类
|   |   |       |   |-- oxc_transform_typescript
|   |   |       |   |-- oxc_transform_decorators
|   |   |       |   |-- oxc_transform_typescript_decorators
|   |   |       |   |-- oxc_transform_class_elements
|   |   |       |   |-- oxc_transform_decorators_with_class_elements
|   |   |       |   |-- oxc_transform_typescript_with_class_elements
|   |   |       |   |-- oxc_transform_typescript_decorators_with_class_elements
|   |   |       |   |-- oxc_transform_class_static_blocks
|   |   |       |   `-- oxc_transform_class_properties
|   |   |       |-- JSX 与模板
|   |   |       |   |-- oxc_transform_jsx
|   |   |       |   |-- oxc_transform_jsx_with_object_rest_spread
|   |   |       |   |-- oxc_transform_styled_components
|   |   |       |   `-- oxc_transform_tagged_template
|   |   |       |-- JavaScript 语法降级
|   |   |       |   |-- oxc_transform_arrow_functions
|   |   |       |   |-- oxc_transform_exponentiation
|   |   |       |   |-- oxc_transform_async_to_generator
|   |   |       |   |-- oxc_transform_object_rest_spread
|   |   |       |   |-- oxc_transform_async_generators
|   |   |       |   |-- oxc_transform_optional_catch_binding
|   |   |       |   |-- oxc_transform_export_namespace_from
|   |   |       |   |-- oxc_transform_nullish_coalescing
|   |   |       |   |-- oxc_transform_optional_chaining
|   |   |       |   |-- oxc_transform_logical_assignment
|   |   |       |   `-- oxc_transform_explicit_resource_management
|   |   |       |-- 目标兼容性检查
|   |   |       |   |-- oxc_transform_check_bigint
|   |   |       |   |-- oxc_transform_check_arbitrary_module_namespace_names
|   |   |       |   `-- oxc_transform_check_top_level_await
|   |   |       `-- 正则表达式
|   |   |           |-- oxc_transform_regexp_sticky_flag
|   |   |           |-- oxc_transform_regexp_unicode_flag
|   |   |           |-- oxc_transform_regexp_unicode_property_escapes
|   |   |           |-- oxc_transform_regexp_dot_all_flag
|   |   |           |-- oxc_transform_regexp_named_capture_groups
|   |   |           |-- oxc_transform_regexp_look_behind_assertions
|   |   |           |-- oxc_transform_regexp_match_indices
|   |   |           `-- oxc_transform_regexp_set_notation
|   |   `-- 运行环境
|   |       |-- bindingTarget
|   |       `-- nativePlatform
|   `-- 仅类型导出（import type）
|       |-- 解析：ParseOptions, ParseResult, Comment
|       |-- AST 与遍历：NodeOf, NodePath, Visitor, VisitorCallback, VisitorHooks
|       |-- 语义：AnalyzeOptions, AnalyzeResult, Scope, SymbolRecord, Reference, Range
|       |-- 诊断：Diagnostic, DiagnosticLabel
|       |-- 代码生成：GenerateInput, GenerateResult, SourceMap, CodegenOptions, NativeCodegenOptions
|       |-- 流水线：TransformOptions, TransformResult
|       |-- 插件：TransformPlugin, CallbackPlugin, PluginInput, PluginOutput, SemanticSnapshot
|       |-- 独立 WASM：WasmPluginDescriptor, WasmPluginArtifact, PluginSourceResolver
|       |-- 官方插件：OfficialTransformPlugin, OfficialTransformOptions, OfficialAssumptions, OfficialTargetFeatures
|       |-- 运行环境：BindingTarget, SemanticBinding
|       `-- @oxc-project/types：*（例如 Node, Program, Span, IdentifierReference）
`-- "./package.json"（包元数据）
```

分组仅用于导航，不是命名空间或 import 子路径。所有函数、常量和类型都从
`oxc-transformer` 根入口具名导入；`oxc-transformer/package.json`
只提供包元数据。依据：[包的 exports](../package.json#L61-L69)、[TypeScript 根入口](../src/ts/index.ts#L28-L76)、[构建入口](../tsdown.config.ts#L9-L24)。

## 解析：源码 → AST

```ts
parse(filename: string, sourceText: string, options?: ParseOptions): Promise<ParseResult>
parseSync(filename: string, sourceText: string, options?: ParseOptions): ParseResult
```

- `parse` 在 WASI worker 解析，`parseSync` 在当前线程解析。两者返回
  `ParseResult`：可变的
  `program: Program`、`comments: Comment[]`、`errors: Diagnostic[]` 和
  `sourceType: string`。`Comment` 有
  `type: "Line" | "Block"`、`value`、`start`、`end`。
- 解析和语义分析共用 `lang?: "js" | "jsx" | "ts" | "tsx" | "dts"` 与
  `sourceType?: "script" | "module" | "commonjs" | "unambiguous"`，默认按文件名推断。**返回值**的
  `sourceType` 是完整模式（如 `ts/module`；声明文件为
  `dts`），不是传入选项的值，也不是 `program.sourceType`。
- `ParseOptions` 另外有
  `astType?: "js" | "ts"`（选择 ESTree 的序列化形态，不是 TypeScript 降级选项）、`range?: boolean`、`preserveParens?: boolean`、`allowReturnOutsideFunction?: boolean`、`showSemanticErrors?: boolean`。其中
  `preserveParens` 默认 `true`，其余布尔项默认
  `false`。AST、注释、诊断标签和语义位置使用零起点、末尾不含的 UTF-16 码元偏移。

依据：[公开解析封装](../src/ts/parse.ts#L14-L45)、[解析选项与结果](../src/rs/parse.rs#L12-L98)、[语法推断](../src/rs/semantic.rs#L146-L183)、[完整模式](../src/rs/semantic.rs#L383-L401)。

## AST 与遍历：读写节点

```ts
createNode(type: "Identifier", fields: Fields<IdentifierReference>): IdentifierReference
createNode<Type extends Node["type"]>(type: Type, fields: Fields<NodeOf<Type>>): NodeOf<Type>
isNode(value: unknown): value is Node
const visitorKeys: Readonly<Record<string, readonly string[]>>
traverse(program: Program, visitor: Visitor): Program
```

- `NodeOf<Type>` 按 `type` 收窄上游 `Node`。`Fields`
  是内部辅助类型：调用者提供该种节点的字段，可选 `start`、`end`（均默认 `0`）和
  `range`。`type` 由第一个参数指定，`parent` 不属于该输入类型。`isNode`
  只检查是否具有已知的节点类型，不做完整的结构验证。
- `Visitor` 可提供全局 `enter` / `exit` 和以节点 `type`
  为键的回调。节点键可以是进入函数，也可以是 `{ enter?, exit? }`；该键会收窄
  `path.node`。遍历只按 `visitorKeys` 的子字段顺序访问，回调必须同步。
- `NodePath` 提供
  `node`、`parent`、`parentPath`、`key`、`index`；没有对应位置时为
  `undefined`（`node` 始终存在）。`replaceWith(node)`
  替换当前位置，根节点必须仍是 `Program`；`remove()` 只移除数组元素；`skip()`
  跳过子节点但保留退出回调；`stop()`
  立即停止。离开该路径后不要再用它修改。`traverse` 返回可能已被替换的根。

依据：[节点助手](../src/ts/ast.ts#L10-L64)、[遍历](../src/ts/traverse.ts#L8-L40)、[访问顺序与根返回值](../src/ts/traverse.ts#L99-L161)、[路径类型与修改限制](../src/ts/path.ts#L5-L25)、[路径实现](../src/ts/path.ts#L76-L121)。

## 语义分析：源码 → 作用域、符号和引用

```ts
analyze(filename: string, sourceText: string, options?: AnalyzeOptions): Promise<AnalyzeResult>
analyzeSync(filename: string, sourceText: string, options?: AnalyzeOptions): AnalyzeResult
```

- `analyze` 在 WASI worker 分析，`analyzeSync` 在当前线程分析。`AnalyzeOptions`
  为上述两个语法选项，加 `includeUnresolved?: boolean`（默认
  `true`）。入口接收的是源码，不接收 AST。
- `AnalyzeResult` 包含
  `sourceType`、`scopes: Scope[]`、`symbols: SymbolRecord[]`、`references: Reference[]`、`diagnostics: Diagnostic[]`。用
  `Scope.parentId?` 追溯父作用域，`Scope.symbolIds`
  找该作用域的符号，`Reference.symbolId?` 和 `SymbolRecord.referenceIds`
  在符号与引用间关联；`Reference.isUnresolved`
  表示引用未解析。ID 仅在本次快照内使用，不是 ESTree 对象 ID。
- `Diagnostic` 有
  `severity: "Error" | "Warning" | "Advice"`、`message`、`labels: DiagnosticLabel[]`、`helpMessage?`、`codeframe?`；每个标签是
  `start`、`end` 和可选的 `message`。`Range` 描述同一偏移约定下的
  `{ start, end }`。

依据：[公开语义签名与别名](../src/ts/types.ts)、[Rust 语义 DTO](../src/rs/semantic.rs#L14-L144)、[分析及 ID 构造](../src/rs/semantic.rs#L276-L381)。

## 代码生成：AST → 源码

```ts
generate(input: GenerateInput, options?: NativeCodegenOptions): GenerateResult
```

`GenerateInput` 需要
`filename: string`、`sourceText: string`、`program: Program`、`comments: readonly Comment[]`、`sourceType: string`。保留**原始**文件名和源码，并传入解析结果的注释和完整
`sourceType`。`generate` 同步从传入的 AST 打印，不重新解析源码。

`CodegenOptions` 是 `NativeCodegenOptions` 的别名，两项均默认
`false`：`minify?: boolean`、`sourcemap?: boolean`。返回
`{ code: string, map?: SourceMap }`；`map`
是版本 3 的对象（`version`、`sources`、`names`、`mappings`；可选
`file`、`sourceRoot`、`sourcesContent`、`ignoreList`），根据原始源码和保留的节点位置生成。

```ts
import { generate, parseSync, traverse } from 'oxc-transformer'

const filename = 'example.js'
const sourceText = 'const original = 42;'
const { program, comments, sourceType, errors } = parseSync(
  filename,
  sourceText,
)
if (errors.length)
  throw new Error(errors.map(({ message }) => message).join('\n'))

const edited = traverse(program, {
  Identifier(path) {
    if (path.node.name === 'original') path.node.name = 'answer'
  },
})
const { code, map } = generate(
  { filename, sourceText, program: edited, comments, sourceType },
  { sourcemap: true },
)
console.log(code, map?.sources)
```

依据：[公开生成 API](../src/ts/generate.ts)、[原生代码生成桥接与选项](../src/rs/bridge.rs#L77-L123)、[Oxc Codegen 配置](../src/rs/codegen.rs#L75-L92)。

## 变换：解析 → 有序插件 → 生成

```ts
transform(filename: string, sourceText: string, options?: TransformOptions): Promise<TransformResult>
```

`TransformOptions` 继承 `ParseOptions`，但不含
`astType`、`showSemanticErrors`；另有
`plugins?: readonly TransformPlugin[]`、`codegen?: NativeCodegenOptions`。插件严格按数组顺序执行；无默认插件，即便输入是 TS 也不会自动擦除类型。遍历须由调用者或插件显式调用。

`TransformResult` 合并 `ParseResult` 与
`GenerateResult`：`program`、`sourceType` 为最终 AST 和完整模式，`comments`
保留原输入注释，`errors` 收集诊断，另有 `code` 和可选
`map`。解析有诊断时不执行插件，且 `code` 为
`""`；插件报告的诊断和抛出的异常不同，后者（以及生成失败）会拒绝 Promise。

依据：[变换参数、结果和流水线](../src/ts/transform.ts#L11-L78)、[插件执行与诊断](../src/ts/plugin-dispatch.ts#L145-L214)。

### 插件类型如何组成

```ts
type TransformPlugin = CallbackPlugin | OfficialTransformPlugin
```

| 来源       | 如何构造                                                           | 执行方式                                                         |
| ---------- | ------------------------------------------------------------------ | ---------------------------------------------------------------- |
| JavaScript | `{ name, kind: "js", run }`，符合 `CallbackPlugin`                 | `run(input: PluginInput): PluginOutput \| Promise<PluginOutput>` |
| 独立 WASM  | `createWasmPlugin(...)` 返回 `CallbackPlugin`，`kind: "wasm"`      | 通过同一个 `run` 入口调用独立模块                                |
| 官方 Oxc   | `oxc_transform_*()` 返回 `OfficialTransformPlugin`，`kind: "wasm"` | 由流水线调用内部事务，在当前线程同步执行；没有公开的 `run`       |

回调的 `PluginInput` 有 `filename`、原始 `sourceText`、`comments`、当前可修改的
`program`、为本次调用重新计算的
`semantic: SemanticSnapshot`。快照在类型上深只读，编辑 AST 后不会更新。`PluginOutput`
为 `{ program?: Program; diagnostics?: readonly Diagnostic[] }`：不替换根可返回
`{}`，但不能不返回结果对象。官方插件在自己的原生事务内分析当前 AST。

依据：[插件类型](../src/ts/plugin-dispatch.ts#L7-L69)、[插件返回值校验与调度](../src/ts/plugin-dispatch.ts#L126-L199)、[官方事务](../src/rs/bridge.rs#L215-L271)。

### 独立 WASM 插件工厂

```ts
createWasmPlugin(descriptor: WasmPluginDescriptor<WasmPluginArtifact>): CallbackPlugin
createWasmPlugin<Source>(
  descriptor: WasmPluginDescriptor<Source>,
  resolve: PluginSourceResolver<Source>,
): CallbackPlugin
```

描述对象包含
`{ kind: "wasm", name: string, source: Source, options?: unknown }`，其中
`options` 会按 JSON 传给模块。不传 resolver 时，`source` 必须是
`WebAssembly.Module | Uint8Array | ArrayBuffer`；传 resolver 时，由调用者把
`source` 同步或异步解析为上述产物，库不自动读取路径或 URL。

模块必须符合独立 ABI v1：无导入，导出非共享的
`memory`、`oxc_plugin_abi_version()`、`oxc_plugin_alloc(byteLength)`、`oxc_plugin_transform(pointer, byteLength)`；每次调用重新实例化。载荷大小限制不等于运行资源隔离，只应运行信任的模块。依据：[公开重载和加载协议](../src/ts/wasm-plugin.ts)、[载荷校验](../src/ts/plugin-wire.ts)。

### 官方 Oxc 工厂与目标查询

```ts
type OfficialFactory = (options?: OfficialTransformOptions) => OfficialTransformPlugin
getOxcTargetFeatures(targets: string | readonly string[]): OfficialTargetFeatures
```

树里的 35 个工厂都使用上面的 `OfficialFactory` 签名（`OfficialFactory`
本身不是导出）。每个工厂只选择对应的单项或组合 pass。`getOxcTargetFeatures`
例如可接收 `"es2019"`，返回
`{ environment: string[]; standardDecorators: boolean }`：`environment`
列出启用的环境特性对应的工厂名，不是插件实例或推荐运行顺序。查询不会新增或重排任何插件。

| `OfficialTransformOptions`（全部可选） | 字段                                                                                                                                                                                |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JSX                                    | `jsx: "automatic" \| "classic" \| "preserve"`；字符串 `jsxImportSource`、`jsxPragma`、`jsxPragmaFrag`                                                                               |
| 装饰器                                 | 布尔值 `legacyDecorators`、`emitDecoratorMetadata`、`strictNullChecks`                                                                                                              |
| TypeScript                             | 布尔值 `removeClassFieldsWithoutInitializer`、`onlyRemoveTypeImports`                                                                                                               |
| 辅助函数                               | `helperModuleName: string`；`helperMode: "runtime" \| "external"`                                                                                                                   |
| 变换假设                               | `assumptions: OfficialAssumptions`；含可选布尔值 `ignoreFunctionLength`、`noDocumentAll`、`objectRestNoSymbols`、`privateFieldsAsProperties`、`pureGetters`、`setPublicClassFields` |

官方 pass 只采用与该 pass 相关的设置。非 TypeScript 的官方 pass 要求 JavaScript／JSX 输入；处理 TS／TSX 时先运行 TypeScript
pass，或选择需要的 TypeScript 组合工厂（组合工厂要求 TS 输入）。需要输出装饰器元数据时使用 TypeScript 装饰器组合且设置
`legacyDecorators: true`；类字段或静态块降级前，装饰器和 auto-accessor 须先降级，或者选同一事务里的组合工厂。

```ts
import {
  oxc_transform_optional_chaining,
  oxc_transform_typescript,
  transform,
} from 'oxc-transformer'

const result = await transform(
  'example.ts',
  'export function read(input?: { value: number }) { return input?.value }',
  { plugins: [oxc_transform_typescript(), oxc_transform_optional_chaining()] },
)
if (result.errors.length)
  throw new Error(result.errors.map(({ message }) => message).join('\n'))
console.log(result.code)
```

依据：[官方工厂导出与目标查询](../src/ts/official-plugins.ts#L14-L51)、[35 个工厂名](../src/ts/official-plugins.ts#L93-L136)、[Rust 特性映射](../src/rs/official.rs#L72-L119)、[官方选项](../src/rs/bridge.rs#L125-L205)、[组合与执行约束](../src/rs/official.rs#L181-L295)。

## 运行环境与内部边界

- `bindingTarget(): BindingTarget`，其中
  `BindingTarget = "wasm32-wasi"`。兼容入口 `nativePlatform(): string`
  在运行时同样返回 `"wasm32-wasi"`。`SemanticBinding`
  是仅类型接口，其中两个环境方法的返回声明均为
  `string`。Node.js 和浏览器使用同一根入口；浏览器打包及隔离要求见
  [README 的浏览器章节](../README.zh.md#浏览器)。依据：[根入口的环境方法](../src/ts/index.ts#L8-L26)、[接口](../src/ts/types.ts#L3-L24)、[Rust 返回值](../src/rs/semantic.rs#L450-L458)。
- 包的公共声明入口是 `dist/lib/index.d.ts`。`#wasm/transformer.wasi`
  是内部映射，指向自动生成的 WASI 声明和加载器；`analyzeAstSync`、`generateAstSync`、`transformAstSync`、`targetFeaturesSync`
  不是公共导出。原生结果里的 `astJson`、JSON 字符串形式的 `map`
  也不是根入口的结果字段或字段类型。公开 API 只通过根入口转出指定 DTO。依据：[内部 imports 映射](../package.json#L27-L35)、[公开 exports 映射](../package.json#L61-L69)、[原生桥接](../src/rs/bridge.rs)、[公开导出边界](../src/ts/index.ts#L28-L76)。
