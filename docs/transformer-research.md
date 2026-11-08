# Oxc custom AST transformer: upstream capability findings

Verified on **October 2, 2026**, against registry metadata, published tarballs,
and pinned upstream source. Scope: upstream capabilities only; no baseline/build
inspection or implementation changes.

The version tables below preserve that historical snapshot. For the current
dependency pins and compatibility exceptions, see [Compatibility](../README.md#compatibility).

## Decision summary

- **Editable Oxc ESTree can be printed directly in JS**, including TS/TSX.
  `oxc-codegen-web` is a pure-JS printer, not an ESTree-to-Rust converter. [G1], [G2], [G3]
- **No supported reverse importer was found** in the inspected public Rust/NAPI
  APIs for arbitrary JS-mutated ESTree. Native codegen/transforms require native
  AST; npm transforms require source text. Print and reparse to cross back into
  native processing. A bespoke importer is possible work, not a provided API. [R4], [R5], [R6], [N3]
- The main implementation's revised **0.152.0 alignment** for Rust, parser,
  transform, types, and printer is coherent. The separate npm
  `oxc-semantic@0.1.0` still uses **Oxc 0.151.0**. Its numeric IDs do not identify
  objects in the main library's exported ESTree. [V1], [V2], [S1], [S2], [S3]

## 1. Verified versions and provenance

| Component | Observed version | Provenance / limit |
| --- | --- | --- |
| Rust parser/AST/visit/semantic/transformer/codegen/traverse crates | Registry maximum stable **0.152.0**, September 28, 2026 | Official `crates_v0.152.0`, commit `dfbc0d1ea752f021ba4a68e4703b3a9031082a46`; Rust 1.96.0 |
| `oxc-parser`, `oxc-transform`, `oxc-codegen`, `@oxc-project/types` | **0.152.0** | Official `oxc-project/oxc` |
| `oxc-codegen-web` | **0.152.0**, October 2, 2026, 11:52:12.930 UTC | Third-party **`inschrift-spruch-raum/oxc-codegen-web`**; exact types dependency 0.152.0 |
| `oxc-semantic` npm package | **0.1.0**, September 28, 2026 | Third-party **`inschrift-spruch-raum/oxc-semantic`**; Cargo dependencies 0.151.0 |

Sources: [V1], [V2], [G1], [G4], [S1], [S2]. The web-printer registry contains **only
0.152.0**: `oxc-codegen-web@0.151.0` is unavailable. Both JS printers declare
Node `^20.19.0 || >=22.12.0`; the semantic package declares
`^22.19.0 || >=24.0.0`. [G1], [G4], [S1]

Published `@oxc-project/types` 0.151.0 and 0.152.0 `types.d.ts` files are
**byte-identical** (42,840 bytes). This supports structural compatibility, not
runtime conformance or raw/native ABI compatibility. Matching 0.152.0 remains
the revised implementation choice. [V2]

**Provenance trap:** web-repository tag `v0.152.0` resolves to
`d34e85d13ee6a3db12fcb1b7b51476f3d5d21078`, whose entry still uses Node-oriented
`printSync`. The **published npm 0.152.0 payload** instead exposes async
browser-compatible `print`, consistent with inspected main commit
`56f1ed38c6bf7acb2309d7d9e0811f6a28290c39`. The registry tarball/declaration,
not that tag's entry, is the published API authority. [G1], [G2], [G3], [G5]

## 2. Rust capabilities, pinned to 0.152.0

These are public methods/fields, not proposed wrapper APIs.

### Parser and native ownership

- `Parser::new(allocator: &'a Allocator, source_text: &'a str, source_type:
  SourceType) -> Self`, `with_options(self, options: ParseOptions) -> Self`,
  `parse(self) -> ParserReturn<'a>`. Results contain `program`, `module_record`,
  **`diagnostics`**, and **`fatal_error`**. Older Rust examples using `errors`
  or `panicked` do not match this release; npm results still use `errors`. [R1], [N1]
- Native `Program<'a>` holds arena nodes and borrowed source text. Native spans
  are UTF-8 byte offsets. Parser source-length bounds are approximately 4 GiB
  on 64-bit and 2 GiB on 32-bit targets; practical WASM memory limits are lower.
  Allocator/source lifetimes must cover native AST use. [R1], [R7]
- `ParseOptions` includes `preserve_parens` and `enable_ident_hashes`.
  Identifier hashes default to enabled; keep them for semantic/transform work.
  NAPI disables them only for parse/export without semantic checks. [R1], [N2]

### Mutation and semantics

- `oxc_ast_visit::Visit<'a>` traverses immutably; `VisitMut<'a>` supports native
  mutation through methods such as `visit_program(&mut self, it: &mut
  Program<'a>)` and `visit_identifier_reference(&mut self, it: &mut
  IdentifierReference<'a>)`. Defaults delegate to walkers. `AstBuilder`
  constructs arena-backed nodes. These are Rust interfaces, not JS callback
  registration. [R8]
- `SemanticBuilder::new_compiler()` checks syntax but **does not build full
  `AstNodes`**. Add `.with_build_nodes(true)` for per-node semantic lookup.
  `build(self, program: &'a Program<'a>) -> SemanticBuilderReturn<'a>` returns
  `semantic` and `diagnostics`; `semantic.into_scoping()` extracts owned
  `Scoping` for native mutation. [R2], [S3]
- `VisitMut` alone does not promise semantic maintenance. `oxc_traverse` accepts
  a Rust traverser, allocator, native program, `Scoping`, and state, returning
  updated `Scoping`; semantic-aware operations are available in its context.
  Arbitrary edits need consistent scoping updates or fresh semantic analysis. [R8], [R9]

### Built-in lowering and native generation

```rust
Transformer::new(allocator: &'a Allocator, source_path: &Path, options: &TransformOptions) -> Self
Transformer::build_with_scoping(self, scoping: Scoping, program: &mut Program<'a>) -> TransformerReturn
Codegen::new() -> Self
Codegen::build(self, program: &Program<'a>) -> CodegenReturn<'a>
```

`TransformerReturn` contains `diagnostics` and updated `scoping`.
`TransformOptions` configures built-in TS, JSX, decorator, environment, and
named plugin transforms; `from_target(s: &str) -> Result<Self, String>` selects
environment options. This is not a JS callback interface. Native codegen
supports comments, minification, scoping, and feature-gated source maps; it
requires a native `Program`, not ESTree JSON. The normal TS transform changes
native source type to JavaScript; declaration-file lowering empties its body.
JSX lowering is separately configurable. [R4], [R5]

## 3. ESTree export, TS modes, coordinates, and reverse boundary

Native `oxc_ast` export requires its **`serialize`** feature:

```rust
Program::to_estree_json(&self, include_ts_fields: bool, ranges: bool) -> String
Program::to_estree_json_with_fixes(&self, include_ts_fields: bool, ranges: bool) -> String
```

`include_ts_fields` selects TS-ESTree fields; `ranges` adds `[start, end]`.
Neither flag lowers TypeScript. Native identifier roles collapse into ESTree
`Identifier`, directives enter ESTree `body`, and semantic IDs are absent from
published ESTree declarations. [R6], [R7], [V2]

The npm parser accepts `parseSync(filename, sourceText, options?)` and async
`parse(...)`, returning `ParseResult` with `program`, `module`, `comments`, and
`errors`. Options include `lang`, `sourceType`, `astType`, `range`,
`preserveParens`, and `showSemanticErrors`. `lang`/filename select the grammar;
`astType: 'js' | 'ts'` selects exported field dialect, defaulting to TS for
TS/TSX input. **`astType: 'js'` is not transpilation.** [N1], [N2]

**Coordinates:** native spans use zero-based, end-exclusive **UTF-8 bytes**.
Official NAPI converts them to **UTF-16 code units** before JS export.
`Utf8ToUtf16::new(source_text)` supports `convert_program`,
`convert_program_and_comments`, `convert_module_record`, and individual-span
conversion. Convert semantic/diagnostic ranges too. Keep native parse,
semantics, lowering, and native codegen in UTF-8; convert a serialization-only
tree after native work finishes. Do not reuse converted spans for native
source slicing/codegen. The web printer's source-map lookup uses UTF-16. [N2], [R7], [S3], [G7]

`to_estree_json_with_fixes` returns `{ node, fixes }`; official JS wrapping uses
the paths to restore BigInt/RegExp `Literal.value`. A custom serializer must
choose a compatible literal policy. The web printer additionally reads
`bigint` and `regex.pattern`/`regex.flags`, so preserve these fields; literal
revival matters for other AST consumers even when printing works without it.
[R6], [N4], [G6]

**Reverse API constraint:** no complementary `from_estree*`/native-`Program`
deserialization API was found in the inspected public export/feature APIs.
The npm parser's JS deserializers decode native output into JS, not JS edits
into native nodes. `oxc-transform` accepts:

```ts
transformSync(filename: string, sourceText: string, options?: TransformOptions): TransformResult
transform(filename: string, sourceText: string, options?: TransformOptions): Promise<TransformResult>
```

Neither method accepts a JS AST. Native codegen on the original native program
cannot reflect edits made only to its exported JS object graph. **Print and
reparse** when subsequent native lowering/semantic work is needed. [R5], [R6], [N3], [N4]

**Raw transfer is not a WASM escape hatch:** Rust gates experimental raw AST
transfer on **64-bit little-endian** targets and excludes wasm32. The JS
support check additionally restricts supported runtimes. Generated raw/lazy
readers are layout/version-specific export machinery, not a supported importer
of arbitrary mutated ESTree. Normal browser parsing uses its WASM binding and
JSON wrapper. [N2], [N5]

## 4. Generator choice and concrete limits

### Third-party `oxc-codegen-web@0.152.0`

The **published** public signature is:

```ts
print(node: ESTree.Program | ESTree.Statement, options?: Options): Promise<CodegenResult>
```

`CodegenResult` is `{ code: string; map: SourceMap | null }`, with standard v3
source maps. There is **no public `printSync`** in this published web entry.
It directly consumes ordinary edited/manually constructed Oxc ESTree. A bare
expression is not in the public signature; wrap it as a statement/program.
It lazily loads four JS/TS, maps/no-maps builds using dynamic `import()`, caches
them, and prints synchronously inside the selected module. No `.node` addon
or AST import into WASM is involved. [G1], [G2], [G3]

| Option | Contract |
| --- | --- |
| `ts?: boolean` | Default false; select true for TS-shaped ESTree. Prints TS; does not strip it. |
| `jsx?: boolean` | Default false; use with TS mode for TSX-safe generic syntax such as a lone type parameter's trailing comma. |
| `indent?: string` | Default tab; non-empty spaces/tabs only. |
| `startingIndentLevel?: number` | Integer 0 through 1000. |
| `sourcemap?: boolean` | Requires `sourceText: string` when true. |
| `sourceText?: string`, `sourceFilename?: string` | Original text and map filename. |

These are declaration/runtime contracts. **Comments and minification are not
supported.** Offset-free manually constructed trees can print but cannot gain
meaningful original-source mappings just by enabling maps. Preserve original
provenance for surviving nodes and choose an explicit policy for synthesized
nodes. Arbitrary malformed/custom AST shapes are not a promised compatibility
surface. Pure-JS printing is compatible with a library whose Rust bindings are
exclusively WASM; it is not itself a WASM printer. [G1], [G2], [G6], [G7]

### Official `oxc-codegen@0.152.0`

This distinct package comes from **`oxc-project/oxc/packages/codegen`**. It is
also a JS ESTree printer, not the Rust native generator. Its entry exposes
`printSync(node, options?) -> CodegenResult` and loads modules through
`node:module` / `createRequire`. It is **not the browser-ready async entry**
provided by the user-repository web fork. Audit the web fork's registry payload
and provenance separately rather than attributing it to official Oxc. [G4], [G8]

## 5. `oxc-semantic` compatibility and identity

`inschrift-spruch-raum/oxc-semantic` publishes **npm 0.1.0**, built against
**Rust Oxc 0.151.0**. API: `analyzeSync(filename, sourceText, options?) ->
AnalyzeResult` and `analyze(...) -> Promise<AnalyzeResult>`. Options include
`lang`, `sourceType`, and `includeUnresolved`. Output contains scopes, symbols,
references, diagnostics, and language/module kind; **no AST result/input or
persistent native AST handle**. Its analyzer parses independently, enables full
semantic nodes, and exports UTF-16 ranges with graph-local integer IDs. [S1], [S2], [S3]

Identity constraints, inferred from the native and exported models: [R2], [R7], [V2], [S3]

- `nodeId`/`declarationNodeId` identify that analyzer's native traversal, not
  ESTree object identity. ESTree structure and native structure differ; JS
  traversal indexes are not a supported association mechanism.
- Matching versions and identical source do not establish a public cross-result
  ID contract. Editing, cloning, lowering, reprinting, or reparsing invalidates
  previous semantic associations.
- Range/name joins are best-effort only: shorthand key/value identifiers and
  synthetic/wrapper nodes can share ranges. Include identifier role/parent
  context, or reject ambiguous associations.
- Safe renaming follows resolved symbol/reference relationships, not every
  equal spelling. Reanalyze after structural changes. Strong identity needs a
  custom sidecar exported from the **same parse/semantic/export transaction**
  with an explicit lifetime/invalidation contract.
- This source-based lexical graph is not a TypeScript project/type-checker
  program; do not promise project-wide TS type checking or cross-file identity.

The package has only a `wasm32-wasip1-threads` binding, reporting
`wasm32-wasi`. Its shared-memory browser workers require a secure context and
cross-origin isolation (`COOP: same-origin`, `COEP: require-corp`). These are
constraints of that published binding, not requirements inherent to all Oxc
parser builds. [S1], [S4]

## 6. Architecture options and implementation risks

Recommendations derived from the verified API boundaries:

1. **Editable AST core:** own WASI 0.152.0 parse/optional semantic snapshot ->
   UTF-16 ESTree -> JS/TS custom passes -> async web `print`. Retain TS syntax
   unless lowering is explicitly requested. [R1], [R2], [R6], [R7], [G2]
2. **Custom passes before lowering:** print edited TS/TSX, then reparse/rebuild
   semantics/lower inside WASI. Finish with native generation or export lowered
   JS for web printing. Costs: extra parse, lost comments, invalidated semantic
   identity, and source-map composition/provenance work. [R4], [R5], [N3], [G1]
3. **Lowering before custom passes:** native parse/semantic/lower -> JS ESTree ->
   custom passes -> web print. Passes cannot inspect erased TS syntax, and any
   modern syntax they insert afterwards is not automatically target-lowered.
   Re-lower when a target guarantee is required. [R4], [G2]
4. **Native custom passes:** Rust `VisitMut`/`Traverse` -> native codegen avoids
   the reverse boundary and can retain native comment/minification facilities,
   but does not provide arbitrary runtime JS callbacks without a bespoke bridge.
   [R5], [R8], [R9]

Priority validation cases: astral Unicode/BOM/CRLF coordinates; TS/TSX and
parenthesized nodes; BigInt/RegExp DTOs; shadowing and shorthand properties;
synthetic spans; declaration files; helper imports; browser dynamic-import and
worker packaging. Decide comments, minification, source-map fidelity, and
semantic identity explicitly. These are recommendations, not completed test
results. No project tests/build were run for this research-only task.

## Primary sources

[V1]: https://crates.io/api/v1/crates/oxc_parser
[V2]: https://registry.npmjs.org/@oxc-project%2ftypes
[R1]: https://github.com/oxc-project/oxc/blob/crates_v0.152.0/crates/oxc_parser/src/lib.rs
[R2]: https://github.com/oxc-project/oxc/blob/crates_v0.152.0/crates/oxc_semantic/src/builder.rs
[R4]: https://github.com/oxc-project/oxc/tree/crates_v0.152.0/crates/oxc_transformer/src
[R5]: https://github.com/oxc-project/oxc/tree/crates_v0.152.0/crates/oxc_codegen/src
[R6]: https://github.com/oxc-project/oxc/blob/crates_v0.152.0/crates/oxc_ast/src/serialize/mod.rs
[R7]: https://github.com/oxc-project/oxc/blob/crates_v0.152.0/crates/oxc_ast_visit/src/utf8_to_utf16/mod.rs
[R8]: https://github.com/oxc-project/oxc/tree/crates_v0.152.0/crates/oxc_ast_visit/src/generated
[R9]: https://github.com/oxc-project/oxc/blob/crates_v0.151.0/crates/oxc_traverse/src/lib.rs
[N1]: https://registry.npmjs.org/oxc-parser/0.152.0
[N2]: https://github.com/oxc-project/oxc/blob/crates_v0.152.0/napi/parser/src/lib.rs
[N3]: https://github.com/oxc-project/oxc/blob/crates_v0.152.0/napi/transform/index.d.ts
[N4]: https://github.com/oxc-project/oxc/blob/crates_v0.152.0/napi/parser/src-js/wrap.js
[N5]: https://github.com/oxc-project/oxc/blob/crates_v0.152.0/napi/parser/src-js/raw-transfer/supported.js
[G1]: https://registry.npmjs.org/oxc-codegen-web
[G2]: https://registry.npmjs.org/oxc-codegen-web/-/oxc-codegen-web-0.152.0.tgz
[G3]: https://github.com/inschrift-spruch-raum/oxc-codegen-web/blob/56f1ed38c6bf7acb2309d7d9e0811f6a28290c39/src/index.ts
[G4]: https://registry.npmjs.org/oxc-codegen/0.152.0
[G5]: https://github.com/inschrift-spruch-raum/oxc-codegen-web/blob/v0.152.0/src/index.ts
[G6]: https://github.com/inschrift-spruch-raum/oxc-codegen-web/blob/56f1ed38c6bf7acb2309d7d9e0811f6a28290c39/src/print/literal.ts
[G7]: https://github.com/inschrift-spruch-raum/oxc-codegen-web/blob/56f1ed38c6bf7acb2309d7d9e0811f6a28290c39/src/print/source_map.ts
[G8]: https://registry.npmjs.org/oxc-codegen/-/oxc-codegen-0.152.0.tgz
[S1]: https://registry.npmjs.org/oxc-semantic
[S2]: https://github.com/inschrift-spruch-raum/oxc-semantic/blob/v0.1.0/Cargo.toml
[S3]: https://github.com/inschrift-spruch-raum/oxc-semantic/blob/v0.1.0/src/rs/lib.rs
[S4]: https://github.com/inschrift-spruch-raum/oxc-semantic/blob/v0.1.0/README.md
