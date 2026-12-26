# oxc-transformer

[English](README.md)

基于 Oxc 的 TS/JS 自定义 AST 变换库，同时支持 Node.js 和浏览器。
只发布一个包和一个 WASI 二进制，不发布平台专用的原生 .node 插件。

解析器、语义构建器、官方变换 pass 和代码生成器在 Rust/WASM 中执行；
JavaScript 插件操作普通可变 Oxc ESTree 对象。所有插件类型共用一个有序
流水线；不会隐式运行全局 visitor 或变换 pass。

## 安装

本包发布后可以执行：

~~~sh
pnpm add oxc-transformer
~~~

Node.js 要求 ^22.19.0 或 >=24.0.0。浏览器需要支持 ESM 的打包器及跨源隔离，
详见浏览器章节。本地构建不会发布 npm 包，也不会推送 Git 远端。

## 导出接口

函数和类型都从 `oxc-transformer` 根入口按名称导入。查看[完整 API 树](docs/api.zh.md)，
其中列出了函数签名、输入输出的结构，以及全部官方 Oxc 变换工厂。

| 想做什么 | 用哪个 API |
| --- | --- |
| 按指定插件顺序变换源码 | `transform` |
| 查看当前 AST、作用域、符号和引用 | JavaScript 或独立 WASM 插件中的 `program` 和 `semantic` |
| 在 JavaScript 插件中遍历或修改 AST | `traverse`、`createNode`、`isNode`、`visitorKeys` |
| 生成代码和可选的 source map | `transform` 的 `codegen` 选项 |
| 选择官方变换或查询目标环境的功能开关 | `oxc_transform_*` 工厂、`getOxcTargetFeatures` |
| 接入独立 WASM 插件 | `createWasmPlugin` |
| 确认当前加载的绑定 | `bindingTarget` |

## 自定义变换

~~~ts
import {
  oxc_transform_jsx,
  oxc_transform_optional_chaining,
  oxc_transform_typescript,
  transform,
} from 'oxc-transformer'

const result = await transform('input.tsx',
  'type Props = { user?: { name: string } }\n' +
  'export const View = (props: Props) => <p>{props.user?.name ?? "Guest"}</p>',
  {
    plugins: [
      oxc_transform_typescript(),
      oxc_transform_optional_chaining(),
      oxc_transform_jsx({ jsx: 'automatic', jsxImportSource: 'react' }),
    ],
  },
)

if (result.errors.length > 0) {
  throw new Error(result.errors.map((error) => error.message).join('\n'))
}
console.log(result.code)
~~~

流程为 **解析 → 有序插件 → 原生 Oxc 代码生成**。只运行 `plugins` 中列出的
插件，顺序严格等于数组顺序，可混合 JavaScript、调用方提供的独立 WASM 和官方
Oxc pass。`result.program` 是最终 `Program`，`result.sourceType` 是最终的
完整源码模式（例如 `ts/module`）。解析和插件诊断放在 `result.errors`；解析
出错时返回空代码且不执行插件。插件或代码生成抛出异常时，Promise 会被拒绝。

`transform` 是异步接口：解析在 WASI worker 中执行，JavaScript 回调在调用方的
JS 环境运行，并且可以是异步函数。官方 pass 和原生代码生成在调用线程同步执行。

### 迁移提示

独立的 `parse`、`parseSync`、`analyze`、`analyzeSync` 和 `generate` 不再公开，
也没有兼容导入路径。请改用 `await transform(...)`，在插件内查看或编辑 `program`、
读取 `semantic`，并从结果的 `program`、`code` 和可选的 `map` 获取最终 AST 与输出。

原先调用 `nativePlatform()` 的地方改用 `bindingTarget()`；后者在 Node.js 和浏览器中均返回 `wasm32-wasi`。

## 使用说明

重新导出 @oxc-project/types 的全部节点类型，以及 NodeOf、NodePath、Visitor、
TransformPlugin、TransformOptions 和结果类型。自有可选状态采用 undefined/
缺省属性；标准 ESTree 中的 null 子节点槽、null 字面量和 raw: null 元数据会
保留在公开 AST 中。

语义 DTO 类型复用自动生成的 WASI 声明，`SymbolRecord` 保留现有公开别名。
字段和 JSDoc 统一在 Rust 中维护；AST 节点继续复用官方 `@oxc-project/types`。

### 源码选项和位置

在 `TransformOptions` 中直接设置语法选项：`lang` 支持 `js`、`jsx`、`ts`、
`tsx`、`dts`；`sourceType` 支持 `script`、`module`、`commonjs`、
`unambiguous`。未指定时根据文件名推断，支持 Windows 路径以及 `.cts`、`.mts`、
`.d.ts` 扩展名。只有显式选用相应变换 pass 才会擦除 TypeScript 语法。

设置 `range: true` 会在解析得到的 AST 中包含 `range` 字段（默认 `false`）。
`preserveParens` 默认 `true`，决定是否在该 AST 中保留括号表达式节点。
`allowReturnOutsideFunction` 默认 `false`，控制解析时是否允许函数外的 `return`。

AST、注释、诊断、符号和引用的位置全部采用 **UTF-16 码元索引，零起点、末尾不含**，
可直接用于 `String.slice`。`BigInt` 和 `RegExp` 字面量的值与官方解析器一致。

### 遍历和修改

在 JavaScript 插件内调用 `traverse(program, visitor)`；不会隐式执行 visitor。
visitor 支持节点类型回调和 `enter`/`exit` 回调对，并按 visitor 的键收窄
`NodePath.node` 类型。

~~~ts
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
~~~

- replaceWith 更新当前位置，访问替换节点的子节点，但不重新进入替换根节点。
  根替换只能是 Program；如果替换根，应使用 traverse 返回的 Program。
  类型专用回调的 TS 视图仍采用原节点类型；更换节点类型后，直接使用替换对象。
- remove 仅用于数组元素；被删除节点不执行 exit，后续兄弟不会被跳过。
  不能删除根节点或必填的单值子字段。
- skip 跳过子节点但仍执行 exit；stop 立即终止，包括尚未执行的 exit。
- parent/parentPath/key/index 描述位置；根和非数组位置的对应字段为 undefined。
  访问结束后，NodePath 修改方法失效，不能保留路径用于后续变换。
- 遍历中的结构性列表修改使用路径方法；批量列表编辑宜在 run 钩子中、遍历前完成。
  真实子图循环会报错，不访问 parent 指针和任意附加元数据。
- visitor 必须同步。异步工作放在插件 run 中。isNode 只识别已知节点类型，
  不是完整语法验证器；替换节点必须符合所在位置的语法类别。
- createNode 默认合成 start/end 为 0，调用者仍须提供对应官方节点类型的必填字段。

### 插件和语义分析

所有插件都实现同一个 `TransformPlugin`：`{ name, kind, run(input) }`。
直接编写的 JavaScript 插件用 `kind: 'js'`；`createWasmPlugin()` 和
`oxc_transform_*()` 都返回 `kind: 'wasm'` 的 `TransformPlugin`。流水线按数组
顺序调用 `run`，等待当前结果后再运行下一项。

`input` 含文件名、原始源码、注释、当前 `program` 和为其新生成的 `semantic` 快照。
返回 `{ program?, diagnostics? }`；省略 `program` 会保留当前对象。独立 WASM
适配器通过 JSON 请求传递这些字段；内置变换可以在同一次 Rust 调用中分析并修改当前 AST。

~~~ts
import { transform } from 'oxc-transformer'

const result = await transform('input.ts', 'const value: number = 42', {
  plugins: [
    {
      kind: 'js',
      name: 'inspect',
      run({ program, semantic }) {
        console.log(program.type, semantic.symbols.map(({ name }) => name))
        return {}
      },
    },
  ],
})
if (result.errors.length > 0) {
  throw new Error(result.errors.map(({ message }) => message).join('\n'))
}
~~~

语义数据是只读快照，AST 修改后不会自动更新。node/scope/symbol/reference ID
只属于本次快照，不是 ESTree 对象 ID，也不能跨快照稳定复用。若要读取修改后的
语义，在编辑插件之后安排一个读取 `semantic` 的插件，它会收到基于编辑后 AST 的新快照。
本库不承诺自动卫生重命名、绑定修复或 Babel 式 scope 维护。

### JavaScript 与 WASM 插件

先从包中导入 createWasmPlugin，再传入独立 WASM 模块、字节或自己管理的 resolver：

~~~ts
import { createWasmPlugin, transform } from 'oxc-transformer'

const wasmPlugin = createWasmPlugin(
  { kind: 'wasm', name: 'rewrite', source: wasmBytes, options: { mode: 'safe' } },
)
const result = await transform('input.ts', source, { plugins: [wasmPlugin] })
~~~

库不会自动解析 URL、路径或 registry。resolver 是调用方代码，可按自身策略获取
模块。v1 guest 必须导出 memory、返回 1 的 oxc_plugin_abi_version()、返回 i32
指针的 oxc_plugin_alloc(byteLength)，以及返回 i64 打包响应范围的
oxc_plugin_transform(pointer, byteLength)。guest 不得导入任何 host 函数。每次
调用会创建全新实例和线性内存；adapter 复制经过校验的 JSON 请求与响应。两端
payload 上限为 16 MiB，嵌套最多 128 层、最多 1,000,000 个值；memory 必须非共享。
这些 ABI 校验和尺寸限制不构成不可信 guest 的资源隔离：运行模块前应信任其来源，
因为当前没有 fuel 或墙钟时间预算。JS 插件则拥有调用方正常的 JS 权限。

### 官方 Oxc pass

~~~ts
const result = await transform('input.tsx', source, {
  plugins: [
    oxc_transform_typescript(),
    oxc_transform_optional_chaining(),
    oxc_transform_jsx({ jsx: 'automatic', jsxImportSource: 'react' }),
  ],
  codegen: { minify: true, sourcemap: true },
})
~~~

官方工厂对应单个 Oxc pass，包括 TypeScript、optional chaining 和 JSX。
每个工厂只接受对应 pass 的选项；例如 JSX 支持 jsx（automatic/classic/
preserve）以及 runtime/pragma 选项。getOxcTargetFeatures 查询目标环境的
feature gates，不会自动添加或重排 pass。原生 pass 在当前 native Program
事务上运行，并把诊断加入 errors。

### 代码生成与 source map

在 `transform` 中设置 `codegen: { minify: true, sourcemap: true }` 可压缩输出、
生成 source map，两项默认均为 `false`。生成的代码在 `result.code`，可选的版本 3
source map 对象在 `result.map`。代码生成使用原始文件名和源码，map 对应该源码及
保留的 span；零 span 的合成节点没有有意义的原始位置，修改节点后不会自动重算坐标。

原始注释会传给原生代码生成器。没有原生所有者的普通注释会关联到相邻的原始语句或 Program；编辑后不保证行内位置不变。只在特定表达式生效的编译器注解不会移到无关节点。压缩和 source map 使用原生 Oxc 选项。

## 兼容性

Rust crates、官方 parser/transform 测试依赖和 @oxc-project/types 统一固定到
**0.164.0**。原生 Oxc Codegen 接收公开 ESTree Program、注释和源码元数据。
轻量 ESTree → native 转换器固定到精确上游修订
**3a3354dcb1258d7fbe5a643568d28eda162d2515**；这不代表对其他 converter 修订
提供兼容承诺。oxc-semantic@0.1.0 使用 Oxc 0.151.0，源码语义接口的兼容性由测试
覆盖，但不能把其 ID 当作本库 JS AST 的对象 ID。

测试对比官方 npm 绑定的 JS/TS AST、visitor keys、注释、字面量、Unicode
位置、AST 配置和已支持的原生 pass，并对比 oxc-semantic 的语义结果。
Node 和 Chromium 测试覆盖自定义修改及打印。兼容性针对 AST 结构和源码接口，
不是 raw-memory ABI，也不是把 Rust VisitMut/Traverse trait object 直接导出成 JS。
[上游调研](docs/transformer-research.md) 收录一手来源和版本/发布包溯源限制。
升级时同步更新 Oxc 版本族并重跑兼容测试。

## 浏览器

使用同一个 oxc-transformer import，由 package imports 条件选择浏览器 WASI
加载器；打包器需正确提供 WASM 和 worker 资源。服务器响应头需要：

~~~text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
~~~

要求 SharedArrayBuffer、WebAssembly threads 和 crossOriginIsolated；第三方
资源也需要符合隔离策略。Vitest/Vite 配置展示响应头，浏览器测试使用真实
Chromium，而不是 DOM shim。浏览器不会选择原生 .node 包或 Node-only 打印器。

### 变换并运行代码

[浏览器示例](examples/browser/index.html) 在浏览器内变换 TypeScript、显示生成的
JavaScript，再将它作为模块加载并调用 `double({ value: 21 })`，页面会显示结果 `42`。

安装依赖和带线程的 WASI target 后，从仓库根目录构建并启动 Vite：

~~~sh
pnpm run build
pnpm exec vite --config vitest.config.ts --host 127.0.0.1 --port 5178 --strictPort
~~~

打开 <http://127.0.0.1:5178/examples/browser/>。该服务会发送上面的跨源隔离响应头，
不要从磁盘直接打开 HTML。示例只运行页面自带的可信代码；导入 `blob:` 模块不会
隔离代码，站点的内容安全策略也可能禁止此类导入。

## 开发与发布检查

[TypeScript 根入口](src/ts/index.ts) 导出公开 API。[ast/](src/ts/ast/) 负责
节点工具与遍历，[plugins/](src/ts/plugins/) 负责插件契约与执行。
[WASI 适配层](src/ts/wasi.ts) 将流水线接到 [Rust](src/rs/) 实现，完成解析、
语义分析、内置 pass 和代码生成。

~~~sh
pnpm install --frozen-lockfile
rustup target add wasm32-wasip1-threads
pnpm exec playwright install chromium
pnpm run build
pnpm run fmt:check
pnpm run lint
pnpm test
pnpm pack --dry-run --json
~~~

Playwright 固定为支持 Ubuntu 26.04 的 1.65.0。Linux CI 使用
`pnpm exec playwright install --with-deps chromium` 安装 Chromium 及系统依赖。
升级 Playwright 后需要重新安装 Chromium。

源码构建需要 Rust >=1.98 和 threaded WASI target。JS 依赖使用 pnpm；如果
需要 Python 工具，使用 uv。JS/类型声明产物在 dist/lib；单一 WASI 二进制
及 Node/浏览器加载器、worker 在 dist/wasm。发布包只包含这些产物、文档和
LICENSE，不包含 .node、Cargo targets 或平台专用 npm 子包。
现有 CI 检查、构建、打包和显式发布流程已统一使用 oxc-transformer 名称。
