# oxc-transformer API 树

```text
oxc-transformer
|-- "."（根入口）
|   |-- 运行时具名导出（43 个）
|   |   |-- 变换流水线
|   |   |   `-- transform
|   |   |-- AST 与遍历
|   |   |   |-- createNode
|   |   |   |-- isNode
|   |   |   |-- visitorKeys
|   |   |   `-- traverse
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
|   |       `-- bindingTarget
|   `-- 仅类型导出（import type）
|       |-- 变换流水线：TransformOptions, TransformResult, Comment
|       |-- AST 与遍历：NodeOf, NodePath, Visitor, VisitorCallback, VisitorHooks
|       |-- 语义快照：SemanticSnapshot, Scope, SymbolRecord, Reference, Range
|       |-- 诊断：Diagnostic, DiagnosticLabel
|       |-- 代码生成选项与映射：CodegenOptions, SourceMap
|       |-- 插件：TransformPlugin, CallbackPlugin, PluginInput, PluginOutput
|       |-- 独立 WASM：WasmPluginDescriptor, WasmPluginArtifact, PluginSourceResolver
|       |-- 官方插件：OfficialTransformPlugin, OfficialTransformOptions, OfficialAssumptions, OfficialTargetFeatures
|       |-- 运行环境：BindingTarget
|       `-- @oxc-project/types：*（例如 Node, Program, Span, IdentifierReference）
`-- "./package.json"（包元数据）
```

分组仅用于导航，不是命名空间或 import 子路径。所有函数、常量和类型都从
`oxc-transformer` 根入口具名导入；`oxc-transformer/package.json`
只提供包元数据。依据：[包的 exports](../package.json#L62-L68)、[TypeScript 根入口](../src/ts/index.ts)、[构建入口](../tsdown.config.ts#L9-L24)。

## 变换：解析 → 有序插件 → 代码生成

```ts
transform(filename: string, sourceText: string, options?: TransformOptions): Promise<TransformResult>
```

`transform`
接收源码，负责解析、按数组顺序执行插件，再用原生 Oxc 生成代码。没有默认插件，即使输入是 TypeScript 也不会自动擦除类型。解析在 WASI
worker 中执行；JavaScript 回调在调用方的 JS 环境运行，官方 pass 和代码生成在调用线程同步执行。

```ts
interface TransformOptions {
  lang?: 'js' | 'jsx' | 'ts' | 'tsx' | 'dts'
  sourceType?: 'script' | 'module' | 'commonjs' | 'unambiguous'
  range?: boolean
  preserveParens?: boolean
  allowReturnOutsideFunction?: boolean
  plugins?: readonly TransformPlugin[]
  codegen?: CodegenOptions
}

interface TransformResult {
  program: Program
  comments: Comment[]
  sourceType: string
  errors: Diagnostic[]
  code: string
  map?: SourceMap
}
```

- `lang` 和 `sourceType` 默认按文件名推断，支持 Windows 路径和
  `.cts`、`.mts`、`.d.ts`。设置 `range: true` 会为初始解析 AST 加上 `range`
  字段（默认 `false`）。 `preserveParens` 默认
  `true`，决定是否保留括号表达式节点； `allowReturnOutsideFunction` 默认
  `false`，控制解析时是否允许函数外的 `return`。
- `program` 是最终 AST，不是从输出代码重新解析得到的。结果的 `sourceType`
  是完整的源码模式（例如 `ts/module`；声明文件为 `dts`），不同于
  `options.sourceType` 或 `program.sourceType`。`comments`
  保留原始注释；`Comment` 包含
  `type: "Line" | "Block"`、`value`、`start`、`end`。
- 有解析诊断时不运行插件，`code` 为 `""`，也没有
  `map`。插件及其语义分析的诊断收集在
  `errors`；插件或代码生成抛出异常时，Promise 会被拒绝。
- `Diagnostic` 包含 `severity: "Error" | "Warning" | "Advice"`、`message`、
  `labels: DiagnosticLabel[]`、`helpMessage?`、`codeframe?`。每个标签有
  `start`、 `end` 和可选的 `message`，`Range` 则是
  `{ start, end }`。AST、注释、诊断标签和语义位置均使用零起点、末尾不含的 UTF-16 码元偏移，可直接用于
  `String.slice`。

依据：[变换参数、结果和流水线](../src/ts/transform.ts)、[执行与诊断](../src/ts/plugin-dispatch.ts#L145-L214)、[解析选项](../src/rs/parse.rs#L12-L25)、[语法推断](../src/rs/semantic.rs#L146-L183)、[完整源码模式](../src/rs/semantic.rs#L383-L401)、[诊断与位置 DTO](../src/rs/semantic.rs#L28-L70)。

### 代码生成与 source map

`CodegenOptions` 包含 `minify?: boolean` 和 `sourcemap?: boolean`，两项默认
`false`。向 `transform` 传入 `codegen: { minify: true, sourcemap: true }`
可压缩输出并请求 source map。通过 `result.code` 读取生成的代码，`result.map`
是可选的版本 3 `SourceMap` 对象（`version`、`sources`、`names`、`mappings`；可选
`file`、`sourceRoot`、`sourcesContent`、`ignoreList`）。映射使用原始文件名、源码和保留的节点位置；合成节点的零 span 没有有意义的原始位置，修改 AST 也不重算坐标。

依据：[SourceMap 对象](../src/ts/generate.ts#L9-L21)、[代码生成选项与源文件名](../src/rs/bridge.rs#L77-L123)、[Oxc Codegen 配置](../src/rs/codegen.rs#L75-L92)。

### 迁移提示

独立的 `parse`、`parseSync`、`analyze`、`analyzeSync` 和 `generate`
不再公开，也没有兼容导入路径。改用 `await transform(...)`，在插件内查看或修改
`program`、读取 `semantic`，再从结果的 `program`、`code` 和可选的 `map`
获取最终 AST 与输出。

旧的 `nativePlatform()` 已移除，改用 `bindingTarget()`。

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
  `path.node`。在 JavaScript 插件内显式调用 `traverse`，它只按 `visitorKeys`
  的子字段顺序访问，visitor 回调必须同步。
- `NodePath` 提供
  `node`、`parent`、`parentPath`、`key`、`index`；没有对应位置时为
  `undefined`（`node` 始终存在）。`replaceWith(node)`
  替换当前位置，根节点必须仍是 `Program`；`remove()` 只移除数组元素；`skip()`
  跳过子节点但保留退出回调；`stop()`
  立即停止。离开该路径后不要再用它修改。`traverse` 返回可能已被替换的根。

依据：[节点助手](../src/ts/ast.ts#L10-L64)、[遍历](../src/ts/traverse.ts#L8-L40)、[访问顺序与根返回值](../src/ts/traverse.ts#L99-L161)、[路径类型与修改限制](../src/ts/path.ts#L5-L25)、[路径实现](../src/ts/path.ts#L76-L121)。

下面在插件内遍历当前 `Program`，删除仅有标识符的表达式语句，并请求输出 source
map。

```ts
import { transform, traverse } from 'oxc-transformer'

const result = await transform('input.js', 'const answer = (42); answer;', {
  range: true,
  preserveParens: false,
  plugins: [
    {
      kind: 'js',
      name: 'remove-bare-identifiers',
      run({ program }) {
        const edited = traverse(program, {
          ExpressionStatement(path) {
            if (path.node.expression.type === 'Identifier') {
              path.remove()
            }
          },
        })
        return { program: edited }
      },
    },
  ],
  codegen: { sourcemap: true },
})

if (result.errors.length > 0) {
  throw new Error(result.errors.map(({ message }) => message).join('\n'))
}
console.log(result.code, result.map?.sources)
```

## 插件与语义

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
`program` 以及为本次调用重新计算的 `semantic: SemanticSnapshot`。`PluginOutput`
为
`{ program?: Program; diagnostics?: readonly Diagnostic[] }`：不替换根的 JS 插件可以返回
`{}`，但不能不返回结果对象。官方插件在自己的原生事务内分析当前 AST。

依据：[插件类型](../src/ts/plugin-dispatch.ts#L7-L69)、[插件返回值校验与调度](../src/ts/plugin-dispatch.ts#L126-L199)、[官方事务](../src/rs/bridge.rs#L215-L271)。

### 读取语义快照

在 JavaScript 的 `run({ program, semantic })`
中或独立 WASM 插件的 JSON 请求中查看当前 `program` 与对应的
`semantic`。`SemanticSnapshot` 包含 `sourceType`、
`scopes`（`Scope`）、`symbols`（`SymbolRecord`）、`references`（`Reference`）以及
`diagnostics`（`Diagnostic`）。用 `Scope.parentId?`
追溯父作用域，`Scope.symbolIds` 查找该作用域的符号，用 `Reference.symbolId?` 和
`SymbolRecord.referenceIds` 关联符号和引用；`Reference.isUnresolved`
表示未解析的引用。

快照的类型是深只读的，不会随 AST 编辑而更新；其中的 ID 不是 ESTree 对象 ID，也不能跨快照使用。要读取更新后的语义，请在修改 AST 的插件之后安排另一个回调插件，它会收到基于编辑后 AST 的新快照。

依据：[回调参数与快照](../src/ts/plugin-dispatch.ts#L7-L45)、[Rust 语义 DTO](../src/rs/semantic.rs#L72-L144)、[语义 ID 的构造](../src/rs/semantic.rs#L303-L381)。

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
`memory`、`oxc_plugin_abi_version()`、`oxc_plugin_alloc(byteLength)`、
`oxc_plugin_transform(pointer, byteLength)`；每次调用重新实例化。JSON 请求携带
`PluginInput` 数据及可选的
`options`；要将 WASM 内的 AST 修改传回流水线，须在响应中返回
`program`。载荷大小限制不等于运行资源隔离，只应运行信任的模块。依据：[公开重载和加载协议](../src/ts/wasm-plugin.ts)、[请求字段和载荷校验](../src/ts/plugin-wire.ts#L302-L335)。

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

- `bindingTarget(): BindingTarget` 在 Node.js 和浏览器中均返回
  `"wasm32-wasi"`。浏览器打包和隔离要求见
  [README 的浏览器章节](../README.zh.md#浏览器)。依据：[环境方法](../src/ts/index.ts#L5-L12)、[BindingTarget](../src/ts/types.ts#L1-L2)、[Rust 返回值](../src/rs/semantic.rs#L450-L453)。
- 包的公共声明入口是 `dist/lib/index.d.ts`。`#wasm/transformer.wasi`
  是内部映射，指向自动生成的 WASI 声明和加载器，不是使用者入口。原生中间结果中的
  `astJson`、JSON 字符串形式的 `map`
  不会从根入口公开。依据：[内部 imports 映射](../package.json#L27-L35)、[公开 exports 映射](../package.json#L62-L68)、[原生桥接](../src/rs/bridge.rs)、[公开导出边界](../src/ts/index.ts)。
