use napi::{Error, Result};
use napi_derive::napi;
use oxc_ast_visit::utf8_to_utf16::Utf8ToUtf16;
use oxc_span::{SourceType, Span};

/// Zero-based, end-exclusive UTF-16 code-unit offsets.
#[napi(object)]
pub struct Range {
    /// Offset of the first code unit.
    pub start: u32,
    /// Offset immediately after the last code unit.
    pub end: u32,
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

pub(crate) fn source_type_from_name(source_mode: &str) -> Result<SourceType> {
    let ts = if source_mode == "dts" {
        SourceType::d_ts().with_unambiguous(true)
    } else {
        let (language, module) = source_mode
            .split_once('/')
            .filter(|(language, module)| {
                matches!(*language, "js" | "jsx" | "ts" | "tsx" | "dts")
                    && matches!(*module, "script" | "module" | "commonjs")
            })
            .ok_or_else(|| Error::from_reason("Invalid Oxc Program source mode"))?;
        source_type("", Some(language), Some(module))
    };
    Ok(ts)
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

fn range(span: Span) -> Range {
    Range {
        start: span.start,
        end: span.end,
    }
}

pub(crate) fn utf16_range(source: &Utf8ToUtf16, value: Span) -> Range {
    let mut span = value;
    if let Some(mut converter) = source.converter() {
        converter.convert_span(&mut span);
    }
    range(span)
}
