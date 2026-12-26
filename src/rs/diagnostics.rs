use std::sync::Arc;

use napi_derive::napi;
use oxc_ast_visit::utf8_to_utf16::Utf8ToUtf16;
use oxc_diagnostics::{NamedSource, OxcDiagnostic, Severity};

use crate::source::utf16_range;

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
