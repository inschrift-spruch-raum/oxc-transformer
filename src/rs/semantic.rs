use std::{mem, sync::Arc};

use napi::{bindgen_prelude::AsyncTask, Task};
use napi_derive::napi;
use oxc_allocator::Allocator;
use oxc_ast::ast::Program;
use oxc_ast_visit::utf8_to_utf16::Utf8ToUtf16;
use oxc_diagnostics::{NamedSource, OxcDiagnostic, Severity};
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_span::{SourceType, Span};
use oxc_syntax::{reference::ReferenceFlags, scope::ScopeFlags, symbol::SymbolFlags};

/// Control how Oxc parses source and returns references.
#[napi(object)]
#[derive(Default)]
pub struct AnalyzeOptions {
    /// Language override that preserves the filename's module kind.
    #[napi(ts_type = "'js' | 'jsx' | 'ts' | 'tsx' | 'dts'")]
    pub lang: Option<String>,
    /// Module kind override; otherwise inferred by Oxc.
    #[napi(ts_type = "'script' | 'module' | 'commonjs' | 'unambiguous'")]
    pub source_type: Option<String>,
    /// Include references without a resolved symbol. Defaults to true.
    pub include_unresolved: Option<bool>,
}

/// Zero-based, end-exclusive UTF-16 code-unit offsets.
#[napi(object)]
pub struct Range {
    /// Offset of the first code unit.
    pub start: u32,
    /// Offset immediately after the last code unit.
    pub end: u32,
}

/// A diagnostic label with UTF-16 offsets into the analyzed source.
#[napi(object)]
pub struct DiagnosticLabel {
    /// Explanation attached to this label, when supplied by Oxc.
    pub message: Option<String>,
    /// Zero-based start offset.
    pub start: u32,
    /// End-exclusive offset.
    pub end: u32,
}

/// Oxc diagnostic severity, projected for the WASI binding.
#[napi(string_enum)]
pub enum DiagnosticSeverity {
    Error,
    Warning,
    Advice,
}

/// Parser or semantic diagnostic in Oxc NAPI-compatible form.
#[napi(object)]
pub struct Diagnostic {
    /// Oxc diagnostic severity, exposed as its generated string-literal union.
    #[napi(ts_type = "`${DiagnosticSeverity}`")]
    pub severity: DiagnosticSeverity,
    /// Main diagnostic message.
    pub message: String,
    /// Source labels with UTF-16 offsets.
    pub labels: Vec<DiagnosticLabel>,
    /// Suggested action, when Oxc provides one.
    pub help_message: Option<String>,
    /// Rendered source excerpt, when available.
    pub codeframe: Option<String>,
}

/// One lexical scope in Oxc's semantic graph.
#[napi(object)]
pub struct Scope {
    /// Scope ID within this result.
    pub id: u32,
    /// Enclosing scope ID; absent for the root scope.
    pub parent_id: Option<u32>,
    /// AST node ID that owns this scope.
    pub node_id: u32,
    /// Oxc scope flags; empty when no bits are set.
    pub flags: Vec<String>,
    /// IDs of symbols declared in this scope.
    pub symbol_ids: Vec<u32>,
}

/// A declared symbol and its resolved references.
#[napi(object)]
pub struct Symbol {
    /// Symbol ID within this result.
    pub id: u32,
    /// Declared name.
    pub name: String,
    /// UTF-16 range of the declaration name.
    pub range: Range,
    /// Scope containing the declaration.
    pub scope_id: u32,
    /// AST node ID of the declaration.
    pub declaration_node_id: u32,
    /// Oxc symbol flags; empty when no bits are set.
    pub flags: Vec<String>,
    /// IDs of references resolved to this symbol.
    pub reference_ids: Vec<u32>,
    /// Whether a reference writes to this symbol.
    pub is_mutated: bool,
    /// Whether Oxc considers this symbol unused.
    pub is_unused: bool,
}

/// A use of an identifier in the analyzed source.
#[napi(object)]
pub struct Reference {
    /// Reference ID within this result.
    pub id: u32,
    /// Referenced name.
    pub name: String,
    /// UTF-16 range of the identifier.
    pub range: Range,
    /// AST node ID of this use.
    pub node_id: u32,
    /// Scope containing this use.
    pub scope_id: u32,
    /// Resolved symbol ID; absent when unresolved.
    pub symbol_id: Option<u32>,
    /// Oxc reference flags; empty when no bits are set.
    pub flags: Vec<String>,
    /// Whether no declaration resolved this reference.
    pub is_unresolved: bool,
}

/// JSON-compatible view of Oxc's semantic analysis.
#[napi(object)]
pub struct AnalyzeResult {
    /// Parsed language and module kind, such as ts/module; definitions report dts.
    pub source_type: String,
    /// Lexical scopes in the semantic graph.
    pub scopes: Vec<Scope>,
    /// Declared symbols.
    pub symbols: Vec<Symbol>,
    /// Identifier references, including unresolved ones by default.
    pub references: Vec<Reference>,
    /// Parser and semantic diagnostics.
    pub diagnostics: Vec<Diagnostic>,
}

/// Infer grammar from the filename and the overrides shared by all source operations.
pub(crate) fn source_type(
    filename: &str,
    lang: Option<&str>,
    module_kind: Option<&str>,
) -> SourceType {
    let inferred = SourceType::from_path(filename.replace('\\', "/")).ok();
    let ty = match lang {
        Some("js") => inferred
            .unwrap_or_else(SourceType::unambiguous)
            .with_javascript(true)
            .with_standard(true),
        Some("jsx") => inferred
            .unwrap_or_else(|| SourceType::jsx().with_unambiguous(true))
            .with_javascript(true)
            .with_jsx(true),
        Some("ts") => inferred
            .unwrap_or_else(SourceType::ts)
            .with_typescript(true)
            .with_standard(true),
        Some("tsx") => inferred
            .unwrap_or_else(SourceType::tsx)
            .with_typescript(true)
            .with_jsx(true),
        Some("dts") => inferred
            .unwrap_or_else(SourceType::d_ts)
            .with_typescript_definition(true)
            .with_standard(true),
        _ => inferred.unwrap_or_default(),
    };
    match module_kind {
        Some("script") => ty.with_script(true),
        Some("module") => ty.with_module(true),
        Some("commonjs") => ty.with_commonjs(true),
        Some("unambiguous") => ty.with_unambiguous(true),
        _ => ty,
    }
}

fn range(span: Span) -> Range {
    Range {
        start: span.start,
        end: span.end,
    }
}

fn utf16_range(source: &Utf8ToUtf16, value: Span) -> Range {
    let mut span = value;
    if let Some(mut converter) = source.converter() {
        converter.convert_span(&mut span);
    }
    range(span)
}

fn flags<T: std::fmt::Debug>(value: T) -> Vec<String> {
    let debug = format!("{value:?}");
    let contents = debug
        .split_once('(')
        .and_then(|(_, contents)| contents.strip_suffix(')'))
        .unwrap_or(&debug);
    contents
        .trim_matches('{')
        .trim_matches('}')
        .split(" | ")
        .filter(|part| !part.is_empty())
        .map(str::to_owned)
        .collect()
}

fn flag_names<T: std::fmt::Debug>(value: T, is_empty: impl FnOnce(&T) -> bool) -> Vec<String> {
    if is_empty(&value) {
        Vec::new()
    } else {
        flags(value)
    }
}

fn diagnostic(
    value: OxcDiagnostic,
    source: &Utf8ToUtf16,
    named_source: &Arc<NamedSource<String>>,
) -> Diagnostic {
    let codeframe = value
        .clone()
        .render_with_source_code(Arc::clone(named_source));
    let inner = value.inner_owned();
    let labels = inner
        .labels
        .iter()
        .map(|label| {
            let range = utf16_range(source, label.span());
            DiagnosticLabel {
                message: label.label().map(str::to_owned),
                start: range.start,
                end: range.end,
            }
        })
        .collect();
    Diagnostic {
        severity: match inner.severity {
            Severity::Error => DiagnosticSeverity::Error,
            Severity::Warning => DiagnosticSeverity::Warning,
            Severity::Advice => DiagnosticSeverity::Advice,
        },
        message: inner.message.into_owned(),
        labels,
        help_message: inner.help.map(Into::into),
        codeframe: Some(codeframe),
    }
}

pub(crate) fn collect_diagnostics(
    values: impl IntoIterator<Item = OxcDiagnostic>,
    source: &Utf8ToUtf16,
    filename: &str,
    source_text: &str,
) -> Vec<Diagnostic> {
    let mut values = values.into_iter().peekable();
    if values.peek().is_none() {
        return Vec::new();
    }
    let named_source = Arc::new(NamedSource::new(
        filename.to_owned(),
        source_text.to_owned(),
    ));
    values
        .map(|value| diagnostic(value, source, &named_source))
        .collect()
}

fn analyze_impl(filename: &str, source_text: &str, options: AnalyzeOptions) -> AnalyzeResult {
    let allocator = Allocator::default();
    let source_type = source_type(
        filename,
        options.lang.as_deref(),
        options.source_type.as_deref(),
    );
    let source = Utf8ToUtf16::new(source_text);
    let parser = Parser::new(&allocator, source_text, source_type).parse();
    let diagnostics = collect_diagnostics(parser.diagnostics, &source, filename, source_text);
    if !diagnostics.is_empty() {
        return AnalyzeResult {
            source_type: source_type_name(parser.program.source_type),
            scopes: Vec::new(),
            symbols: Vec::new(),
            references: Vec::new(),
            diagnostics,
        };
    }

    analyze_program(
        filename,
        &parser.program,
        options.include_unresolved.unwrap_or(true),
    )
}

/// Analyze an existing Rust Program without reparsing.
pub(crate) fn analyze_program(
    filename: &str,
    program: &Program<'_>,
    include_unresolved: bool,
) -> AnalyzeResult {
    let source_text = program.source_text;
    let source = Utf8ToUtf16::new(source_text);
    let semantic_return = SemanticBuilder::new_compiler()
        .with_build_nodes(true)
        .build(program);
    let diagnostics =
        collect_diagnostics(semantic_return.diagnostics, &source, filename, source_text);
    let semantic = semantic_return.semantic;
    let scoping = semantic.scoping();
    let scopes = scoping
        .scope_descendants_from_root()
        .map(|id| Scope {
            id: id.index() as u32,
            parent_id: scoping
                .scope_parent_id(id)
                .map(|parent| parent.index() as u32),
            node_id: scoping.get_node_id(id).index() as u32,
            flags: flag_names(scoping.scope_flags(id), ScopeFlags::is_empty),
            symbol_ids: scoping
                .iter_bindings_in(id)
                .map(|symbol| symbol.index() as u32)
                .collect(),
        })
        .collect::<Vec<_>>();
    let symbols = scoping
        .symbol_ids()
        .map(|id| {
            let declaration = scoping.symbol_declaration(id);
            Symbol {
                id: id.index() as u32,
                name: scoping.symbol_name(id).to_owned(),
                range: utf16_range(&source, scoping.symbol_span(id)),
                scope_id: scoping.symbol_scope_id(id).index() as u32,
                declaration_node_id: declaration.index() as u32,
                flags: flag_names(scoping.symbol_flags(id), SymbolFlags::is_empty),
                reference_ids: scoping
                    .get_resolved_reference_ids(id)
                    .iter()
                    .map(|reference| reference.index() as u32)
                    .collect(),
                is_mutated: scoping.symbol_is_mutated(id),
                is_unused: scoping.symbol_is_unused(id),
            }
        })
        .collect::<Vec<_>>();
    let references = (0..scoping.references_len())
        .map(oxc_syntax::reference::ReferenceId::from_usize)
        .filter_map(|id| {
            let reference = scoping.get_reference(id);
            if !include_unresolved && reference.symbol_id().is_none() {
                return None;
            }
            let node_id = reference.node_id();
            Some(Reference {
                id: id.index() as u32,
                name: semantic.reference_name(reference).to_owned(),
                range: utf16_range(&source, semantic.reference_span(reference)),
                node_id: node_id.index() as u32,
                scope_id: reference.scope_id().index() as u32,
                symbol_id: reference.symbol_id().map(|symbol| symbol.index() as u32),
                flags: flag_names(reference.flags(), ReferenceFlags::is_empty),
                is_unresolved: reference.symbol_id().is_none(),
            })
        })
        .collect();
    AnalyzeResult {
        source_type: source_type_name(program.source_type),
        scopes,
        symbols,
        references,
        diagnostics,
    }
}

pub(crate) fn source_type_name(value: SourceType) -> String {
    if value.is_typescript_definition() {
        return "dts".to_owned();
    }
    let language = if value.is_typescript() { "ts" } else { "js" };
    let language = if value.is_jsx() {
        format!("{language}x")
    } else {
        language.to_owned()
    };
    let module = if value.is_script() {
        "script"
    } else if value.is_commonjs() {
        "commonjs"
    } else {
        "module"
    };
    format!("{language}/{module}")
}

#[napi]
pub fn analyze_sync(
    filename: String,
    source_text: String,
    options: Option<AnalyzeOptions>,
) -> AnalyzeResult {
    analyze_impl(&filename, &source_text, options.unwrap_or_default())
}

pub struct AnalyzeTask {
    filename: String,
    source_text: String,
    options: AnalyzeOptions,
}

#[napi]
impl Task for AnalyzeTask {
    type JsValue = AnalyzeResult;
    type Output = AnalyzeResult;

    fn compute(&mut self) -> napi::Result<Self::Output> {
        let source_text = mem::take(&mut self.source_text);
        Ok(analyze_impl(
            &self.filename,
            &source_text,
            mem::take(&mut self.options),
        ))
    }

    fn resolve(&mut self, _: napi::Env, result: Self::Output) -> napi::Result<Self::JsValue> {
        Ok(result)
    }
}

#[napi]
pub fn analyze(
    filename: String,
    source_text: String,
    options: Option<AnalyzeOptions>,
) -> AsyncTask<AnalyzeTask> {
    AsyncTask::new(AnalyzeTask {
        filename,
        source_text,
        options: options.unwrap_or_default(),
    })
}

#[napi]
pub fn binding_target() -> String {
    "wasm32-wasi".to_owned()
}

#[napi]
pub fn native_platform() -> String {
    "wasm32-wasi".to_owned()
}
