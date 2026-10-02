use std::{mem, path::Path};

use napi::{bindgen_prelude::AsyncTask, Task};
use napi_derive::napi;
use oxc_allocator::Allocator;
use oxc_ast_visit::utf8_to_utf16::Utf8ToUtf16;
use oxc_codegen::{Codegen, CodegenOptions};
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_transformer::{JsxOptions, JsxRuntime, TransformOptions, Transformer};

use crate::semantic::{collect_diagnostics, source_type, AnalyzeOptions, Diagnostic};

#[napi(object)]
#[derive(Default)]
pub struct LowerOptions {
    #[napi(ts_type = "'js' | 'jsx' | 'ts' | 'tsx' | 'dts'")]
    pub lang: Option<String>,
    #[napi(ts_type = "'script' | 'module' | 'commonjs' | 'unambiguous'")]
    pub source_type: Option<String>,
    pub target: Option<Vec<String>>,
    #[napi(ts_type = "'automatic' | 'classic' | 'preserve'")]
    pub jsx: Option<String>,
    pub jsx_import_source: Option<String>,
    pub minify: Option<bool>,
    pub sourcemap: Option<bool>,
}

#[napi(object)]
pub struct LowerResult {
    pub code: String,
    pub map: Option<String>,
    pub errors: Vec<Diagnostic>,
}

fn lower_impl(
    filename: &str,
    source_text: &str,
    options: LowerOptions,
) -> napi::Result<LowerResult> {
    let mut transform_options = TransformOptions::from_target_list(
        &options.target.unwrap_or_else(|| vec!["esnext".to_owned()]),
    )
    .map_err(napi::Error::from_reason)?;
    transform_options.jsx = match options.jsx.as_deref() {
        Some("preserve") => JsxOptions::disable(),
        Some("classic") => JsxOptions {
            runtime: JsxRuntime::Classic,
            ..JsxOptions::default()
        },
        _ => JsxOptions::default(),
    };
    transform_options.jsx.import_source = options.jsx_import_source;
    let allocator = Allocator::default();
    let ty = source_type(
        filename,
        &AnalyzeOptions {
            lang: options.lang,
            source_type: options.source_type,
            include_unresolved: None,
        },
    );
    let parsed = Parser::new(&allocator, source_text, ty).parse();
    let offsets = Utf8ToUtf16::new(source_text);
    let mut errors = collect_diagnostics(parsed.diagnostics, &offsets, filename, source_text);
    if !errors.is_empty() {
        return Ok(LowerResult {
            code: String::new(),
            map: None,
            errors,
        });
    }
    let mut program = parsed.program;
    let semantic = SemanticBuilder::new_compiler()
        .with_check_syntax_error(true)
        .build(&program);
    errors.extend(collect_diagnostics(
        semantic.diagnostics,
        &offsets,
        filename,
        source_text,
    ));
    if !errors.is_empty() {
        return Ok(LowerResult {
            code: String::new(),
            map: None,
            errors,
        });
    }
    let transformed = Transformer::new(&allocator, Path::new(filename), &transform_options)
        .build_with_scoping(semantic.semantic.into_scoping(), &mut program);
    errors.extend(collect_diagnostics(
        transformed.diagnostics,
        &offsets,
        filename,
        source_text,
    ));
    let generated = Codegen::new()
        .with_options(CodegenOptions {
            minify: options.minify.unwrap_or(false),
            source_map_path: options.sourcemap.unwrap_or(false).then(|| filename.into()),
            ..CodegenOptions::default()
        })
        .build(&program);
    Ok(LowerResult {
        code: generated.code,
        map: generated.map.map(|map| map.to_json_string()),
        errors,
    })
}

#[napi]
pub fn lower_sync(
    filename: String,
    source_text: String,
    options: Option<LowerOptions>,
) -> napi::Result<LowerResult> {
    lower_impl(&filename, &source_text, options.unwrap_or_default())
}

pub struct LowerTask {
    filename: String,
    source_text: String,
    options: LowerOptions,
}

#[napi]
impl Task for LowerTask {
    type JsValue = LowerResult;
    type Output = LowerResult;

    fn compute(&mut self) -> napi::Result<Self::Output> {
        let source_text = mem::take(&mut self.source_text);
        lower_impl(&self.filename, &source_text, mem::take(&mut self.options))
    }

    fn resolve(&mut self, _: napi::Env, result: Self::Output) -> napi::Result<Self::JsValue> {
        Ok(result)
    }
}

#[napi]
pub fn lower(
    filename: String,
    source_text: String,
    options: Option<LowerOptions>,
) -> AsyncTask<LowerTask> {
    AsyncTask::new(LowerTask {
        filename,
        source_text,
        options: options.unwrap_or_default(),
    })
}
