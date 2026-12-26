# oxc-transformer

[中文文档](README.zh.md)

Custom JavaScript/TypeScript AST transforms backed by Oxc, for Node.js and the
web. One package, one WASI binary, no platform-specific native addons.

The parser, semantic builder, official transform passes and code generator execute
in Rust/WASM. JavaScript plugins receive ordinary mutable objects using the
official Oxc ESTree types. Every plugin kind participates in one ordered pipeline;
there is no implicit global visitor or transform pass.

## Install

After this package is published:

~~~sh
pnpm add oxc-transformer
~~~

Node.js: ^22.19.0 or >=24.0.0. Browser applications need an ESM-aware bundler and
cross-origin isolation; see the browser section. This repository does not publish
or push anything as part of a local build.

## Exported interfaces

All functions and types are named exports from `oxc-transformer`. See the
[complete API tree (中文)](docs/api.zh.md) for signatures, result shapes and every
official Oxc pass factory.

| What you want to do | Use |
| --- | --- |
| Transform source with an explicit plugin sequence | `transform` |
| Parse source into a mutable ESTree `Program` | `parse` / `parseSync` |
| Visit or edit the AST | `traverse`, `createNode`, `isNode`, `visitorKeys` |
| Print an existing AST with native Oxc codegen | `generate` |
| Inspect scopes, symbols and references in source | `analyze` / `analyzeSync` |
| Select an official Oxc pass or inspect target feature gates | `oxc_transform_*` factories, `getOxcTargetFeatures` |
| Adapt a standalone WASM plugin | `createWasmPlugin` |
| Check the loaded binding flavor | `bindingTarget` / `nativePlatform` |

## Custom transform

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

The pipeline is **parse → ordered plugins → native Oxc codegen**. Passes run only
when listed in plugins; order is exactly the array order, including mixtures
of JavaScript, caller-resolved WASM, and official Oxc passes. result.program is
the final Program and result.sourceType is its final source mode. Parser or
plugin diagnostics are returned in errors; parse errors return empty code
without running plugins. Plugin and codegen exceptions reject the promise.

transform is asynchronous because JavaScript plugins may be async. generate and
official WASM passes run synchronously on the current thread; parse and analyze
also have worker-backed async and synchronous variants. JavaScript callbacks
run in the caller's JS realm.

## Working with the API

All node types are re-exported from @oxc-project/types. NodeOf<'Identifier'> and
other discriminator-specific unions are available, as are NodePath, Visitor,
TransformPlugin, TransformOptions and result types. Public optional state uses
undefined/absent properties. Standard ESTree null-valued child slots, literal
values, and raw: null metadata are preserved in public AST objects.

Semantic DTO types are re-exported from the generated WASI declarations, with
`SymbolRecord` retaining its public alias. Their fields and JSDoc have a single
source in Rust; Oxc AST nodes continue to use the official @oxc-project/types.
Parsing, analysis and native passes share filename/grammar inference without
depending on analysis-only options such as includeUnresolved.

### Parsing

parseSync(filename, sourceText, options?) returns:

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

Language options: js, jsx, ts, tsx, dts. Module-kind options: script, module,
commonjs, unambiguous. The filename supplies defaults, including Windows paths
and .cts/.mts/.d.ts. astType selects the JS/TS **field dialect**, not transpilation.
range defaults to false; preserveParens defaults to true. Optional semantic
syntax checking defaults to false. allowReturnOutsideFunction is also supported.

All exported AST, comment, diagnostic and semantic ranges are **zero-based,
end-exclusive UTF-16 code-unit offsets**, suitable for String.slice. RegExp and
BigInt Literal.value fields are reconstructed to match the official parser.
Unlike the official parser result, this result does not expose its module record,
raw-transfer buffer or native arena handles.

### Traversal and mutation

traverse(program, visitor) is an explicit helper for JavaScript plugins. It is
not a transform option, and no visitor runs unless the plugin calls it. Visitors
accept node-discriminator callbacks or enter/exit pairs. NodePath.node is
narrowed by the visitor key.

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

const printed = generate({
  filename: 'input.js',
  sourceText,
  program: edited,
  comments,
  sourceType,
})
~~~

- replaceWith(node) updates the location; the replacement's children are visited
  without re-entering its root. Root replacement must remain a Program. Always
  use traverse's returned Program if replacing the root.
  A typed callback's TypeScript view retains its original discriminator; use the
  replacement object directly after replacing it with a different node type.
- remove() is limited to array elements. Removed nodes do not receive exit hooks;
  subsequent siblings are not skipped. Required scalar fields/root cannot be removed.
- skip() skips children but retains exit hooks. stop() suppresses further work,
  including pending exit hooks.
- parent, parentPath, key and index identify the location; root/scalar metadata
  is undefined as appropriate. Mutation methods expire when the path's visit ends.
- During traversal, use path methods for structural edits to the currently walked
  lists. Perform bulk list editing in a plugin run hook before walking that list.
- Actual child cycles are rejected. Parent pointers and arbitrary metadata are
  not traversed. Do not treat isNode as a full grammar/schema validator.
- Visitors must be synchronous. Use an async plugin run hook for asynchronous work.
  Plugins must construct valid node categories; replacement is not a Rust grammar
  validator. createNode defaults synthetic start/end to zero, but callers still
  supply the required fields of that node's official type.

### Plugins and semantics

Plugins run sequentially in array order. A JS plugin has the shape
{ kind: 'js', name, run(input) }; input contains filename, original source,
comments, the current Program and a fresh semantic snapshot of that Program.
Return { program?, diagnostics? }; omitting program keeps the current one.
Semantic analysis is prepared for each JS/WASM callback invocation against the
exact Program it receives. Official native passes perform their own analysis.

~~~ts
const result = await transform('input.ts', source, {
  plugins: [{
    kind: 'js',
    name: 'inspect-and-edit',
    run({ program, semantic }) {
      console.log(semantic.symbols)
      traverse(program, {
        Identifier(path) { console.log(path.node.name, path.node.start) },
      })
      return { program }
    },
  }],
})
~~~

Semantic data is a read-only snapshot and does not update after mutation. Its
node/scope/symbol/reference IDs belong only to that snapshot; they are not ESTree
object IDs and are not stable across snapshots. Reprint and analyze the changed
source when updated semantics are needed. No automatic hygienic renaming,
binding repair or Babel-style scope maintenance is promised.

### JavaScript and WASM plugins

Import createWasmPlugin, then pass a standalone module, bytes, or a resolver you own:

~~~ts
import { createWasmPlugin, transform } from 'oxc-transformer'

const wasmPlugin = createWasmPlugin(
  { kind: 'wasm', name: 'rewrite', source: wasmBytes, options: { mode: 'safe' } },
)
const result = await transform('input.ts', source, { plugins: [wasmPlugin] })
~~~

No URL, path, or registry resolution is performed by the package. A resolver is
ordinary caller code and may fetch or read artifacts according to your policy.
The v1 guest exports memory, oxc_plugin_abi_version() returning 1,
oxc_plugin_alloc(byteLength) returning an i32 pointer, and
oxc_plugin_transform(pointer, byteLength) returning an i64 packed response range.
The guest imports nothing. Each invocation gets a fresh instance and linear
memory; the adapter copies a validated JSON request and response. Both payloads
are limited to 16 MiB, nesting to 128 levels, and values to 1,000,000. Memory
must be unshared. These ABI checks and limits do not make untrusted guest code
resource-safe: only run modules you trust, since there is no fuel or wall-clock
budget. JavaScript plugins execute with the caller's normal JS privileges.

### Official Oxc passes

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

Official factories correspond to individual Oxc passes, including TypeScript,
optional chaining and JSX. Configure each factory with its supported pass options;
for example JSX accepts jsx (automatic, classic, or preserve) plus documented
runtime/pragma options. getOxcTargetFeatures reports feature gates for target
names; it does not add or reorder passes. Native passes operate on the current
native Program transaction and return diagnostics through errors.

### Code generation and maps

generate({ filename, sourceText, program, comments, sourceType }, options?) uses
native Oxc Codegen synchronously. Options are minify and sourcemap (both default
false). It returns { code, map? }; the map is a parsed source-map object.
transform passes the original source and filename through the pipeline to codegen.
Maps refer to that source and retained spans; synthetic nodes with zero spans
have no meaningful original location. Edited spans/ranges are not recalculated.

Original comments are passed to native codegen. Ordinary comments without a native owner are attached to the surrounding source-backed statement or the Program; inline placement can change after edits. Expression-scoped compiler annotations are not reassigned to unrelated nodes. Minification and source maps use native Oxc options.

## Compatibility

Rust crates, official parser/transform test dependencies and @oxc-project/types
are pinned to **0.164.0**. Native Oxc Codegen imports the public ESTree Program
with its comments and source metadata. The small ESTree-to-native converter is
pinned to the exact upstream revision
**3a3354dcb1258d7fbe5a643568d28eda162d2515**; this source pin is not a promise
about other converter revisions. oxc-semantic@0.1.0 uses Oxc 0.151.0; the tested
source-based semantic contract remains compatible. Its IDs must not be confused
with this library's JS objects.

Tests compare JS/TS ASTs, visitor keys, comments, literals, Unicode coordinates,
AST dialect options and supported native passes against official npm bindings,
and semantic results against oxc-semantic. Node and Chromium tests cover custom
mutation/printing. This is structural/source-interface compatibility, not a
raw-memory ABI or an exposure of Rust VisitMut/Traverse trait objects. See
[upstream findings](docs/transformer-research.md) for primary-source evidence and
version/provenance constraints. Update the pinned Oxc family together and rerun
these tests when upgrading.

## Browser

Use the same import from oxc-transformer. The generated browser loader selects
the WASI artifact through package imports conditions. Serve WASM/worker assets
through your bundler and set:

~~~text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
~~~

SharedArrayBuffer, WebAssembly threads and crossOriginIsolated are required;
third-party resources must also meet your isolation policy. The Vitest/Vite
configuration demonstrates these headers and tests real Chromium, not a DOM shim.
No separate native package or Node-only code generator is selected in browsers.

### Transform and run code

The [browser example](examples/browser/index.html) transforms its TypeScript
source in the browser, displays the generated JavaScript, then loads it as a
module and calls `double({ value: 21 })`. The result shown on the page is `42`.

From the repository root, after installing dependencies and the threaded WASI
target, build the package and start Vite:

~~~sh
pnpm run build
pnpm exec vite --config vitest.config.ts --host 127.0.0.1 --port 5178 --strictPort
~~~

Open <http://127.0.0.1:5178/examples/browser/>. This server supplies the
isolation headers above; opening the HTML directly from disk does not.
The example executes only its bundled, trusted source. Importing a `blob:`
module does not sandbox it, and a site’s Content Security Policy may block it.

## Development and release checks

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

Playwright is pinned to 1.65.0 for Ubuntu 26.04 support. Linux CI installs Chromium
and its system dependencies with `pnpm exec playwright install --with-deps chromium`.
Reinstall Chromium after upgrading Playwright.

Rust >=1.98 and the registered threaded WASI target are needed for source builds.
Use pnpm for JS dependencies and uv for any Python tooling. Runtime/declaration
output is built under dist/lib; the single threaded WASI artifact and its
Node/browser loaders/workers are under dist/wasm. Only those release files,
documentation and LICENSE are packed; no .node binaries, Cargo targets or
platform-specific npm subpackages are published. CI's existing check/build/pack
and explicit publish workflows use the oxc-transformer package identity.
