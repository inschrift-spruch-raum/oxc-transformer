# oxc-transformer

[中文文档](README.zh.md)

Custom JavaScript/TypeScript AST transforms backed by Oxc, for Node.js and the
web. One package, one WASI binary, no platform-specific native addons.

The parser, semantic builder and built-in lowering execute in Rust/WASM. Your
plugins edit ordinary JavaScript objects using the official Oxc ESTree types and
visitor keys. The pinned Node/web printer, **oxc-codegen-web**, prints those
objects. It is a web-compatible fork of the official JS printer, not a native
AST importer.

## Install

After this package is published:

~~~sh
pnpm add oxc-transformer
~~~

Node.js: ^22.19.0 or >=24.0.0. Browser applications need an ESM-aware bundler and
cross-origin isolation; see the browser section. This repository does not publish
or push anything as part of a local build.

## Custom transform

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

The pipeline is **parse → global visitor → ordered plugins → print → optional
native lowering**. With no lower option, TypeScript/JSX syntax is preserved.
result.program is the edited **pre-lowering** AST. Parser errors return an empty
code string without running plugins. Plugin/printer exceptions reject the
promise; native parser/transform diagnostics are returned as errors.

transform and generate are asynchronous because the web printer loads its
printing modes dynamically. There is deliberately no misleading synchronous
custom-transform API. parseSync, analyzeSync and lowerSync are synchronous;
parse, analyze and lower offload native work to WASI workers. JS callbacks always
run in the caller's JS realm, not inside Rust or the WASI workers.

## Exported interfaces

| Export | Role |
| --- | --- |
| parse / parseSync | Rust parser → mutable Oxc ESTree Program, comments, errors, sourceType |
| traverse | JS enter/exit traversal with typed mutable NodePath objects |
| createNode / isNode / visitorKeys | Typed synthetic-node construction, discriminator recognition, official child-field order |
| generate | Print an existing Oxc Program or Statement using oxc-codegen-web |
| transform | Run custom JS visitors/plugins, optionally followed by native lowering |
| lower / lowerSync | Native Oxc TS stripping, JSX and target lowering; optional minification/source map |
| analyze / analyzeSync | Source-based semantic snapshot, compatible with oxc-semantic |
| bindingTarget / nativePlatform | Always wasm32-wasi |

All node types are re-exported from @oxc-project/types. NodeOf<'Identifier'> and
other discriminator-specific unions are available, as are NodePath, Visitor,
TransformPlugin, TransformOptions and result types. Public optional state uses
undefined/absent properties. Standard ESTree null-valued child slots and literal
values are preserved because changing them would break Oxc compatibility.

Semantic DTO types are re-exported from the generated WASI declarations, with
`SymbolRecord` retaining its public alias. Their fields and JSDoc have a single
source in Rust; Oxc AST nodes continue to use the official @oxc-project/types.
Parsing, analysis and lowering share filename/grammar inference without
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

Visitors accept node-discriminator callbacks or enter/exit pairs, with optional
global enter/exit hooks. The order is global enter → type enter → children →
type exit → global exit. NodePath.node is narrowed by the visitor key.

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

Plugins run sequentially. Each plugin's run hook completes before its visitor;
only then does the next plugin start. Hooks receive the original source, filename,
comments and, with semantic: true, a semantic snapshot.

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

The analysis is **not live**. Node/scope/symbol/reference IDs are local to that
semantic result; they are not ESTree object IDs, nor stable handles across parse
calls, mutations, versions or lowering. Reprint and analyze the new source when
updated semantics are needed. No automatic hygienic renaming, binding repair or
Babel-style scope maintenance is promised. Naively changing every Identifier can
also change property names, labels, imports/exports or shadowed bindings.

### Native lowering

~~~ts
const output = lowerSync('input.tsx', source, {
  target: ['es2020', 'chrome90'],
  jsx: 'automatic',
  jsxImportSource: 'react',
  sourcemap: true,
})
~~~

Supported options are lang, sourceType, target (a string or list; default esnext),
jsx (automatic, classic, preserve; default automatic), jsxImportSource, minify,
and sourcemap. A native source map is a JSON string mapped to **the exact source
passed to lower**, not to an earlier custom-transform source. Declaration-file
lowering produces empty code. Target syntax validation errors throw/reject.
Generated helper/runtime imports still require their runtime dependencies;
choosing a target is not a polyfill guarantee.

This exposes a focused subset of oxc-transform's options, not a drop-in replacement
for its full configuration. It does not directly import JS ESTree into Rust:
transform prints edits, then reparses the printed source for native lowering.
For a custom post-lowering pass, call lower first, check its errors, then pass
its code to transform with the resulting JS/JSX grammar.

### Code generation and maps

generate accepts the web printer options: ts (defaults to true), jsx, indent,
startingIndentLevel, sourcemap, sourceText and sourceFilename. transform supplies
original sourceText/sourceFilename and infers TSX printing from the input.
With sourcemap: true, generate requires sourceText; transform supplies it.
Maps describe retained original spans; synthetic nodes with zero spans have no
meaningful original location. Edited spans/ranges are not recalculated.

**Current limitations:** the JS printer does not print the separately returned
comments and does not offer minification. Comments remain available as metadata,
but custom-transform output drops them. Use standalone native lower if native
comment handling is required. Combining a custom source map with transform's
lower stage is rejected rather than returning an incorrect, uncomposed map.
Use lower's own sourcemap when a map against the intermediate source is sufficient.

## Compatibility

Rust crates, official parser/transform test dependencies and @oxc-project/types
are pinned to **0.157.0**. The third-party oxc-codegen-web printer remains at its
latest published **0.152.0**, with its own 0.152.0 types dependency; compatibility
with the current AST is covered by the mutation/printing tests, not a shared
version or ABI guarantee. oxc-semantic@0.1.0 uses Oxc 0.151.0; the tested
source-based semantic contract remains compatible. Its IDs must not be confused
with this library's JS objects.

Tests compare JS/TS ASTs, visitor keys, comments, literals, Unicode coordinates,
AST dialect options and supported native lowering against official npm bindings,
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

For a launcher-independent smoke check, run the following and open
/tests/browser/smoke.html in an actual browser:

~~~sh
pnpm exec vite --config vitest.config.ts --host 127.0.0.1 --port 5178 --strictPort
~~~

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

Rust >=1.97 and the registered threaded WASI target are needed for source builds.
Use pnpm for JS dependencies and uv for any Python tooling. Runtime/declaration
output is built under dist/lib; the single threaded WASI artifact and its
Node/browser loaders/workers are under dist/wasm. Only those release files,
documentation and LICENSE are packed; no .node binaries, Cargo targets or
platform-specific npm subpackages are published. CI's existing check/build/pack
and explicit publish workflows use the oxc-transformer package identity.
