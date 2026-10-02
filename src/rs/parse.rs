use std::mem;

use napi::{bindgen_prelude::AsyncTask, Task};
use napi_derive::napi;
use oxc_allocator::Allocator;
use oxc_ast_visit::utf8_to_utf16::Utf8ToUtf16;
use oxc_parser::{ParseOptions as OxcParseOptions, Parser};
use oxc_semantic::SemanticBuilder;

use crate::semantic::{
    collect_diagnostics, source_type, source_type_name, AnalyzeOptions, Diagnostic,
};

#[napi(object)]
#[derive(Default)]
pub struct ParseOptions {
    #[napi(ts_type = "'js' | 'jsx' | 'ts' | 'tsx' | 'dts'")]
    pub lang: Option<String>,
    #[napi(ts_type = "'script' | 'module' | 'commonjs' | 'unambiguous'")]
    pub source_type: Option<String>,
    #[napi(ts_type = "'js' | 'ts'")]
    pub ast_type: Option<String>,
    pub range: Option<bool>,
    pub preserve_parens: Option<bool>,
    pub allow_return_outside_function: Option<bool>,
    pub show_semantic_errors: Option<bool>,
}

#[napi(object)]
pub struct Comment {
    #[napi(ts_type = "'Line' | 'Block'")]
    pub r#type: String,
    pub value: String,
    pub start: u32,
    pub end: u32,
}

#[napi(object)]
pub struct ParseResult {
    pub ast_json: String,
    pub source_type: String,
    pub comments: Vec<Comment>,
    pub errors: Vec<Diagnostic>,
}

fn parse_impl(filename: &str, source_text: &str, options: ParseOptions) -> ParseResult {
    let allocator = Allocator::default();
    let ty = source_type(
        filename,
        &AnalyzeOptions {
            lang: options.lang,
            source_type: options.source_type,
            include_unresolved: None,
        },
    );
    let parsed = Parser::new(&allocator, source_text, ty)
        .with_options(OxcParseOptions {
            preserve_parens: options.preserve_parens.unwrap_or(true),
            allow_return_outside_function: options.allow_return_outside_function.unwrap_or(false),
            ..OxcParseOptions::default()
        })
        .parse();
    let mut program = parsed.program;
    let offsets = Utf8ToUtf16::new(source_text);
    let mut errors = collect_diagnostics(parsed.diagnostics, &offsets, filename, source_text);
    if options.show_semantic_errors.unwrap_or(false) && errors.is_empty() {
        let semantic = SemanticBuilder::new_compiler().build(&program);
        errors.extend(collect_diagnostics(
            semantic.diagnostics,
            &offsets,
            filename,
            source_text,
        ));
    }
    let comments = program
        .comments
        .iter()
        .map(|comment| {
            let mut span = comment.span;
            if let Some(mut converter) = offsets.converter() {
                converter.convert_span(&mut span);
            }
            Comment {
                r#type: if comment.is_line() { "Line" } else { "Block" }.to_owned(),
                value: comment.content_span().source_text(source_text).to_owned(),
                start: span.start,
                end: span.end,
            }
        })
        .collect();
    offsets.convert_program(&mut program);
    let include_ts = match options.ast_type.as_deref() {
        Some("js") => false,
        Some("ts") => true,
        _ => program.source_type.is_typescript(),
    };
    ParseResult {
        ast_json: program.to_estree_json_with_fixes(include_ts, options.range.unwrap_or(false)),
        source_type: source_type_name(program.source_type),
        comments,
        errors,
    }
}

#[napi]
pub fn parse_sync(
    filename: String,
    source_text: String,
    options: Option<ParseOptions>,
) -> ParseResult {
    parse_impl(&filename, &source_text, options.unwrap_or_default())
}

pub struct ParseTask {
    filename: String,
    source_text: String,
    options: ParseOptions,
}

#[napi]
impl Task for ParseTask {
    type JsValue = ParseResult;
    type Output = ParseResult;

    fn compute(&mut self) -> napi::Result<Self::Output> {
        let source_text = mem::take(&mut self.source_text);
        Ok(parse_impl(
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
pub fn parse(
    filename: String,
    source_text: String,
    options: Option<ParseOptions>,
) -> AsyncTask<ParseTask> {
    AsyncTask::new(ParseTask {
        filename,
        source_text,
        options: options.unwrap_or_default(),
    })
}
