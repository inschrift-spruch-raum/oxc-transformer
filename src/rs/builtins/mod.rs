use std::path::Path;

use napi::{
    bindgen_prelude::{Array, Object, Utf16String},
    Env, Error, Result,
};
use napi_derive::napi;
use oxc_allocator::Allocator;
use oxc_ast_visit::utf8_to_utf16::Utf8ToUtf16;
use oxc_semantic::SemanticBuilder;
use oxc_transformer::{JsxOptions, JsxRuntime, TransformOptions};

use crate::diagnostics::{collect_diagnostics, Diagnostic, DiagnosticSeverity};
use crate::estree::import_program;
use crate::source::source_type_name;

mod passes;

#[cfg(test)]
mod tests;

use self::passes::{OfficialPass, TargetFeatures};

#[napi(object)]
#[derive(Default)]
pub struct OfficialTransformOptions {
    #[napi(ts_type = "'automatic' | 'classic' | 'preserve'")]
    pub jsx: Option<String>,
    pub jsx_import_source: Option<String>,
    pub jsx_pragma: Option<String>,
    pub jsx_pragma_frag: Option<String>,
    pub legacy_decorators: Option<bool>,
    pub emit_decorator_metadata: Option<bool>,
    pub strict_null_checks: Option<bool>,
    pub remove_class_fields_without_initializer: Option<bool>,
    pub only_remove_type_imports: Option<bool>,
    pub helper_module_name: Option<String>,
    #[napi(ts_type = "'runtime' | 'external'")]
    pub helper_mode: Option<String>,
    pub assumptions: Option<OfficialAssumptions>,
}

#[napi(object)]
#[derive(Default)]
pub struct OfficialAssumptions {
    pub ignore_function_length: Option<bool>,
    pub no_document_all: Option<bool>,
    pub object_rest_no_symbols: Option<bool>,
    pub private_fields_as_properties: Option<bool>,
    pub pure_getters: Option<bool>,
    pub set_public_class_fields: Option<bool>,
}

impl OfficialTransformOptions {
    fn into_oxc(self) -> Result<TransformOptions> {
        let mut options = TransformOptions::default();
        options.jsx = match self.jsx.as_deref() {
            Some("preserve") => JsxOptions::disable(),
            Some("classic") => JsxOptions {
                runtime: JsxRuntime::Classic,
                ..JsxOptions::default()
            },
            None | Some("automatic") => JsxOptions::default(),
            Some(_) => return Err(Error::from_reason("Unsupported JSX runtime")),
        };
        options.jsx.import_source = self.jsx_import_source;
        options.jsx.pragma = self.jsx_pragma;
        options.jsx.pragma_frag = self.jsx_pragma_frag;
        options.decorator.legacy = self.legacy_decorators.unwrap_or(false);
        options.decorator.emit_decorator_metadata = self.emit_decorator_metadata.unwrap_or(false);
        if options.decorator.emit_decorator_metadata && !options.decorator.legacy {
            return Err(Error::from_reason(
                "Decorator metadata requires legacyDecorators",
            ));
        }
        options.decorator.strict_null_checks = self.strict_null_checks.unwrap_or(true);
        options.typescript.only_remove_type_imports =
            self.only_remove_type_imports.unwrap_or(false);
        options.typescript.remove_class_fields_without_initializer = self
            .remove_class_fields_without_initializer
            .unwrap_or(false);
        if let Some(name) = self.helper_module_name {
            options.helper_loader.module_name = name.into();
        }
        match self.helper_mode.as_deref() {
            Some("external") => {
                options.helper_loader.mode = oxc_transformer::HelperLoaderMode::External
            }
            None | Some("runtime") => {}
            Some(_) => return Err(Error::from_reason("Unsupported helper loading mode")),
        }
        let assumptions = self.assumptions.unwrap_or_default();
        options.assumptions.ignore_function_length =
            assumptions.ignore_function_length.unwrap_or(false);
        options.assumptions.no_document_all = assumptions.no_document_all.unwrap_or(false);
        options.assumptions.object_rest_no_symbols =
            assumptions.object_rest_no_symbols.unwrap_or(false);
        options.assumptions.private_fields_as_properties =
            assumptions.private_fields_as_properties.unwrap_or(false);
        options.assumptions.pure_getters = assumptions.pure_getters.unwrap_or(false);
        options.assumptions.set_public_class_fields =
            assumptions.set_public_class_fields.unwrap_or(false);
        Ok(options)
    }
}

#[napi(object)]
pub struct OfficialTransformResult {
    pub ast_json: String,
    pub source_type: String,
    pub errors: Vec<Diagnostic>,
}

#[napi]
pub fn transform_ast_sync(
    env: Env,
    filename: String,
    source_text: Utf16String,
    #[napi(ts_arg_type = "object")] program: Object<'_>,
    #[napi(ts_arg_type = "readonly Comment[]")] comments: Array<'_>,
    source_mode: String,
    pass_name: String,
    options: Option<OfficialTransformOptions>,
) -> Result<OfficialTransformResult> {
    let pass = OfficialPass::from_export_name(&pass_name)
        .ok_or_else(|| Error::from_reason(format!("Unknown official Oxc pass `{pass_name}`")))?;
    let options = options.unwrap_or_default().into_oxc()?;
    let include_ranges = program.get::<Array<'_>>("range")?.is_some();
    let allocator = Allocator::default();
    let mut program = import_program(
        &env,
        &allocator,
        source_text,
        program,
        comments,
        &source_mode,
    )?;
    let source = program.source_text;
    let offsets = Utf8ToUtf16::new(source);
    let semantic = SemanticBuilder::new_compiler().build(&program);
    let mut errors = collect_diagnostics(semantic.diagnostics, &offsets, &filename, source);
    let scoping = semantic.semantic.into_scoping();
    if !errors
        .iter()
        .any(|error| matches!(error.severity, DiagnosticSeverity::Error))
    {
        let transformed = pass
            .apply(
                &allocator,
                Path::new(&filename),
                &mut program,
                scoping,
                &options,
            )
            .map_err(Error::from_reason)?;
        errors.extend(collect_diagnostics(
            transformed.diagnostics,
            &offsets,
            &filename,
            source,
        ));
    }
    offsets.convert_program(&mut program);
    Ok(OfficialTransformResult {
        ast_json: program
            .to_estree_json_with_fixes(program.source_type.is_typescript(), include_ranges),
        source_type: source_type_name(program.source_type),
        errors,
    })
}

#[napi(object)]
pub struct OfficialTargetFeatures {
    pub environment: Vec<String>,
    pub standard_decorators: bool,
}

#[napi]
pub fn target_features_sync(targets: Vec<String>) -> Result<OfficialTargetFeatures> {
    let features = TargetFeatures::from_target_list(&targets).map_err(Error::from_reason)?;
    Ok(OfficialTargetFeatures {
        environment: features
            .environment
            .into_iter()
            .map(|pass| pass.export_name().to_owned())
            .collect(),
        standard_decorators: features.standard_decorators,
    })
}
