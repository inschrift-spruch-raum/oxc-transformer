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
| Inspect the current AST, scopes, symbols and references | `program` and `semantic` in a JavaScript or standalone WASM plugin |
| Visit or edit the AST in a JavaScript plugin | `traverse`, `createNode`, `isNode`, `visitorKeys` |
| Emit code and optional source maps | `transform` with `codegen` options |
| Select an official Oxc pass or inspect target feature gates | `oxc_transform_*` factories, `getOxcTargetFeatures` |
| Adapt a standalone WASM plugin | `createWasmPlugin` |
| Check the loaded binding flavor | `bindingTarget` |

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
when listed in `plugins`; order is exactly the array order, including mixtures
of JavaScript, caller-resolved WASM, and official Oxc passes. `result.program` is
the final `Program`, and `result.sourceType` is its full source mode (for example,
`ts/module`). Parser or plugin diagnostics are returned in `result.errors`;
parse errors return empty code without running plugins. Plugin and codegen
exceptions reject the promise.

`transform` is asynchronous: parsing runs on a WASI worker, and JavaScript
callbacks can be async and run in the caller’s JS realm. Official passes and
native code generation run synchronously on the calling thread.

### Migration

The standalone `parse`, `parseSync`, `analyze`, `analyzeSync`, and `generate`
functions are no longer public, and there is no compatibility import path.
Use `await transform(...)` instead. Inspect or edit `program` and read `semantic`
inside a plugin; use `result.program`, `result.code`, and optional `result.map`
for the final AST and output.

Replace `nativePlatform()` with `bindingTarget()`. The latter returns
`wasm32-wasi` in both Node.js and browsers.

## Working with the API

All node types are re-exported from @oxc-project/types. NodeOf<'Identifier'> and
other discriminator-specific unions are available, as are NodePath, Visitor,
TransformPlugin, TransformOptions and result types. Public optional state uses
undefined/absent properties. Standard ESTree null-valued child slots, literal
values, and raw: null metadata are preserved in public AST objects.

Semantic DTO types are re-exported from the generated WASI declarations, with
`SymbolRecord` retaining its public alias. Their fields and JSDoc have a single
source in Rust; Oxc AST nodes continue to use the official `@oxc-project/types`.

### Source options and offsets

Pass grammar overrides directly in `TransformOptions`: `lang` accepts `js`,
`jsx`, `ts`, `tsx`, or `dts`; `sourceType` accepts `script`, `module`,
`commonjs`, or `unambiguous`. By default, these are inferred from the filename,
including Windows paths and `.cts`, `.mts`, and `.d.ts` extensions. No TypeScript
syntax is erased unless an appropriate transform pass is selected.

Set `range: true` to include `range` fields on the parsed AST (default `false`).
`preserveParens` defaults to `true` and controls whether parentheses are
represented as nodes in that AST. `allowReturnOutsideFunction` defaults to
`false` and controls whether the parser permits `return` outside a function.

All exported AST, comment, diagnostic and semantic ranges are **zero-based,
end-exclusive UTF-16 code-unit offsets**, suitable for `String.slice`. `RegExp`
and `BigInt` literal values match the official parser.

### Traversal and mutation

Call `traverse(program, visitor)` inside a JavaScript plugin. There is no
implicit visitor. Visitors accept node-discriminator callbacks or `enter`/`exit`
pairs. `NodePath.node` is narrowed by the visitor key.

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

Every plugin implements `TransformPlugin`: `{ name, kind, run(input) }`.
Use `kind: 'js'` for a JavaScript callback. Both `createWasmPlugin()` and the
`oxc_transform_*()` factories return a `TransformPlugin` with `kind: 'wasm'`.
The pipeline calls `run` in array order and awaits each result.

`input` contains the filename, original source, comments, the current `program`,
and its fresh `semantic` snapshot. Return `{ program?, diagnostics? }`;
omitting `program` keeps the current one. The standalone WASM adapter sends
these input fields in its JSON request. Built-in Oxc passes can analyze and
transform the current program in one Rust call.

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

Semantic data is a read-only snapshot and does not update after mutation. Its
node/scope/symbol/reference IDs belong only to that snapshot; they are not ESTree
object IDs and are not stable across snapshots. If you need updated semantics,
place a plugin that reads `semantic` after the edit; it receives a fresh
snapshot of the edited program. No automatic hygienic renaming, binding repair
or Babel-style scope maintenance is promised.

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

Set `codegen: { minify: true, sourcemap: true }` in `transform` to minify output
and request a source map; both options default to `false`. Read the emitted code
from `result.code` and the optional version 3 source-map object from `result.map`.
Codegen uses the original filename and source text. Maps refer to that source
and retained spans; synthetic nodes with zero spans have no meaningful original
location. Edited spans/ranges are not recalculated.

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

The [TypeScript entry point](src/ts/index.ts) exports the public API. AST helpers
and traversal live in [ast/](src/ts/ast/), and plugin contracts and execution live
in [plugins/](src/ts/plugins/). The [WASI adapter](src/ts/wasi.ts) connects the
pipeline to [Rust](src/rs/) for parsing, semantics, built-in passes and codegen.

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
