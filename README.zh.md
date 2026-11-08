# oxc-transformer

[English](README.md)

基于 Oxc 的 TS/JS 自定义 AST 变换库，同时支持 Node.js 和浏览器。
只发布一个包和一个 WASI 二进制，不发布平台专用的原生 .node 插件。

解析器、语义构建器和内置 lowering 在 Rust/WASM 中执行；自定义插件在
JavaScript 中操作普通 Oxc ESTree 对象。节点类型和访问顺序与官方 Oxc
保持一致，修改后的 AST 交给 **oxc-codegen-web** 打印。它是官方 JS
打印器的 Web 兼容分支，不是 ESTree → Rust AST 导入器。

## 安装

本包发布后可以执行：

~~~sh
pnpm add oxc-transformer
~~~

Node.js 要求 ^22.19.0 或 >=24.0.0。浏览器需要支持 ESM 的打包器及跨源隔离，
详见浏览器章节。本地构建不会发布 npm 包，也不会推送 Git 远端。

## 自定义变换

~~~ts
import { createNode, transform } from 'oxc-transformer'

const result = await transform(
  'config.ts',
  'export const mode: string = "__BUILD_MODE__"',
  {
    visitor: {
      Literal(path) {
        if (path.node.value === '__BUILD_MODE__') {
          path.replaceWith(
            createNode('Literal', {
              value: 'production',
              raw: '"production"',
            }),
          )
        }
      },
    },
    lower: { target: 'es2020' },
  },
)

if (result.errors.length > 0) {
  throw new Error(result.errors.map((error) => error.message).join('\n'))
}
console.log(result.code)
~~~

流程为 **解析 → 全局 visitor → 顺序插件 → 打印 → 可选原生 lowering**。
未指定 lower 时保留 TS/JSX 语法。result.program 是修改后的、lowering
之前的 AST，而不是最终输出重新解析后的 AST。解析失败时 code 为空，
不执行插件；插件和打印器异常会拒绝 Promise；Oxc 诊断通过 errors 返回。

transform/generate 是异步接口，因为 Web 打印器按模式动态加载模块。
不提供名不副实的同步自定义变换接口。parseSync/analyzeSync/lowerSync
同步运行；parse/analyze/lower 将原生工作交给 WASI worker。插件始终
在调用方 JS 环境执行，不会把 JS 闭包传进 Rust arena 或 WASI worker。

## 导出接口

| 导出 | 用途 |
| --- | --- |
| parse / parseSync | Rust 解析器导出可修改的 Program、comments、errors、sourceType |
| traverse | 支持 enter/exit 的 JS AST 遍历及强类型 NodePath |
| createNode / isNode / visitorKeys | 创建合成节点、识别节点类型、官方子字段访问顺序 |
| generate | 使用 oxc-codegen-web 打印现有 Oxc Program 或 Statement |
| transform | 执行 TS/JS 自定义插件，再按需调用原生 lowering |
| lower / lowerSync | 原生 TS 擦除、JSX 和目标环境 lowering，可选压缩空白/source map |
| analyze / analyzeSync | 与 oxc-semantic 兼容的源码语义快照 |
| bindingTarget / nativePlatform | 始终返回 wasm32-wasi |

重新导出 @oxc-project/types 的全部节点类型，以及 NodeOf、NodePath、Visitor、
TransformPlugin、TransformOptions 和结果类型。自有可选状态采用 undefined/
缺省属性；标准 ESTree 中的 null 子节点槽和 null 字面量不做转换，以免破坏
官方 AST 兼容性。

语义 DTO 类型复用自动生成的 WASI 声明，`SymbolRecord` 保留现有公开别名。
字段和 JSDoc 统一在 Rust 中维护；AST 节点继续复用官方 @oxc-project/types。
解析、语义分析和 lowering 共用文件名/语法推断，不依赖 includeUnresolved
等分析专用选项。

### 解析

~~~ts
const { program, comments, errors, sourceType } = parseSync('input.ts', source, {
  lang: 'ts',
  sourceType: 'module',
  astType: 'ts',
  range: true,
  preserveParens: true,
  showSemanticErrors: true,
})
~~~

lang 支持 js/jsx/ts/tsx/dts；sourceType 支持 script/module/commonjs/unambiguous。
未指定时根据文件名推断，支持 Windows 路径及 .cts/.mts/.d.ts。
astType 只控制 JS/TS **字段形态**，不是 TS 擦除开关。range 默认 false，
preserveParens 默认 true，showSemanticErrors 默认 false；也支持
allowReturnOutsideFunction。

AST、注释、诊断、符号和引用的位置全部采用 **UTF-16 码元索引，零起点、末尾不含**，
可直接用于 String.slice。BigInt/RegExp 的 Literal.value 还原为与官方解析器一致
的 JS 值。本结果不提供官方解析结果的 module record、raw-transfer 内存或
Rust arena 句柄。

### 遍历和修改

visitor 支持节点类型函数、类型专用 enter/exit 和全局 enter/exit。
执行顺序是全局 enter → 类型 enter → 子节点 → 类型 exit → 全局 exit。
按 visitor 键自动收窄 path.node 的类型。

~~~ts
const edited = traverse(program, {
  ExpressionStatement: {
    enter(path) {
      if (path.node.expression.type === 'Identifier') {
        path.remove()
      }
    },
    exit(path) {
      console.log(path.node.type)
    },
  },
})

const printed = await generate(edited)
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

每个插件先等待 run 完成，再遍历该插件的 visitor，最后进入下一个插件。
run 收到原始文件名、源码、注释；semantic: true 时还收到原始语义快照。

~~~ts
const result = await transform('input.ts', source, {
  semantic: true,
  plugins: [
    {
      name: 'inspect-and-edit',
      async run(program, context) {
        const symbols = await Promise.resolve(context.semantic?.symbols)
        console.log(symbols)
        traverse(program, {
          Identifier(path) {
            console.log(path.node.name, path.node.start)
          },
        })
      },
    },
  ],
})
~~~

语义结果 **不会随 JS AST 修改自动更新**。node/scope/symbol/reference ID
只属于本次语义结果，不是 ESTree 对象 ID，也不是跨解析、变换或版本稳定的句柄。
需要新语义结果时先打印，再分析新源码。本库不承诺自动卫生重命名、绑定修复或
Babel 式实时 scope 维护。简单修改所有 Identifier 还可能影响属性名、标签、
导入导出和被遮蔽的局部绑定。

### 原生 lowering

~~~ts
const output = lowerSync('input.tsx', source, {
  target: ['es2020', 'chrome90'],
  jsx: 'automatic',
  jsxImportSource: 'react',
  sourcemap: true,
})
~~~

支持 lang、sourceType、target（字符串或数组，默认 esnext）、jsx
（automatic/classic/preserve，默认 automatic）、jsxImportSource、minify、sourcemap。
原生 map 为 JSON 字符串，只映射到 **传给 lower 的具体源码**，不会自动追溯到
更早的自定义变换输入。声明文件 lowering 输出空代码。无效目标配置会抛出/拒绝。
生成的 helper/JSX runtime 导入仍需要安装对应运行时依赖，target 不是 polyfill 承诺。

这里暴露 oxc-transform 的精简选项集，不是其全部配置的直接替代品。
不存在直接把任意 JS ESTree 灌入 Rust AST 的接口：transform 在修改后先打印，
再由原生解析器重新解析。需要 lowering 后的自定义 pass 时，先执行 lower、
检查 errors，再以最终 JS/JSX 的语法配置调用 transform。

### 代码生成与 source map

generate 接收 Web 打印器的 ts（默认 true）、jsx、indent、startingIndentLevel、
sourcemap、sourceText、sourceFilename。transform 自动提供原始源码和文件名，
并根据输入推断 TSX 打印方式。generate 开启 sourcemap 时必须提供 sourceText。
位置来自保留的原始 span；零 span 的合成节点没有有意义的原始位置。修改后不会
自动重算所有节点的 start/end/range。

**当前限制：** JS 打印器不打印单独返回的 comments，也不提供压缩选项，
因此自定义变换输出会丢弃注释，但 comments 元数据仍可使用。
需要原生注释处理时单独使用 lower。自定义 source map 与 transform.lower
的跨阶段组合尚未实现；遇到该组合会报错，不返回误导性 map。
只需映射到中间源码时，可直接使用 lower 的 sourcemap。

## 兼容性

Rust crates、官方 parser/transform 测试依赖和 @oxc-project/types 统一固定到
**0.157.0**。第三方打印器 oxc-codegen-web 保留其最新发布的 **0.152.0**，并使用
自身依赖的 0.152.0 类型；与当前 AST 的兼容性由修改/打印测试覆盖，不代表版本
或 ABI 一致。oxc-semantic@0.1.0 使用 Oxc 0.151.0，源码语义接口的兼容性由测试
覆盖，但不能把它的 ID 当作本库 JS AST 的对象 ID。

测试对比官方 npm 绑定的 JS/TS AST、visitor keys、注释、字面量、Unicode
位置、AST 配置和已支持的原生 lowering，并对比 oxc-semantic 的语义结果。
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

不依赖自动启动器的 smoke 检查可执行以下命令，再用真实浏览器打开
/tests/browser/smoke.html：

~~~sh
pnpm exec vite --config vitest.config.ts --host 127.0.0.1 --port 5178 --strictPort
~~~

## 开发与发布检查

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

源码构建需要 Rust >=1.97 和 threaded WASI target。JS 依赖使用 pnpm；如果
需要 Python 工具，使用 uv。JS/类型声明产物在 dist/lib；单一 WASI 二进制
及 Node/浏览器加载器、worker 在 dist/wasm。发布包只包含这些产物、文档和
LICENSE，不包含 .node、Cargo targets 或平台专用 npm 子包。
现有 CI 检查、构建、打包和显式发布流程已统一使用 oxc-transformer 名称。
