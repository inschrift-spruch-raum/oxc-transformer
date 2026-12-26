use std::path::Path;

use oxc_allocator::Allocator;
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_span::SourceType;
use oxc_transformer::TransformOptions;

use super::passes::{EnvironmentPass, OfficialPass, TargetFeatures};
use crate::codegen::{generate_program, OutputOptions};

#[test]
fn applies_only_the_requested_passes_to_the_current_program() {
    let allocator = Allocator::default();
    let filename = Path::new("example.tsx");
    let source =
        "/* @jsxRuntime classic @jsx h */ export const view: unknown = <div>{x?.y ?? 2}</div>;";
    let parsed = Parser::new(&allocator, source, SourceType::tsx()).parse();
    assert!(parsed.diagnostics.is_empty());
    let mut program = parsed.program;

    // Ensure environment and JSX settings outside the requested pass are ignored.
    let features = TargetFeatures::from_target_list(&["es2019".to_owned()]).unwrap();
    assert!(features
        .environment
        .contains(&EnvironmentPass::OptionalChaining));
    assert!(features
        .environment
        .contains(&EnvironmentPass::NullishCoalescing));
    assert!(!features
        .environment
        .contains(&EnvironmentPass::Exponentiation));
    let mut options = TransformOptions::from_target("es2019").unwrap();
    options.jsx.runtime = oxc_transformer::JsxRuntime::Classic;
    options.jsx.pragma = Some("h".to_owned());
    let optional_chaining = OfficialPass::Environment(EnvironmentPass::OptionalChaining);
    assert!(optional_chaining
        .configure(program.source_type, &options)
        .is_err());
    let scoping = SemanticBuilder::new_compiler()
        .build(&program)
        .semantic
        .into_scoping();
    let ts = OfficialPass::from_export_name("oxc_transform_typescript").unwrap();
    let output = ts
        .apply(&allocator, filename, &mut program, scoping, &options)
        .unwrap();
    assert!(output.diagnostics.is_empty());
    assert!(!program.source_type.is_typescript());
    assert!(program.source_type.is_jsx());
    let ts_output = generate_program(&program, filename, OutputOptions::default()).code;
    assert!(ts_output.contains("<div>"), "{ts_output}");
    assert!(ts_output.contains("x?.y ?? 2"), "{ts_output}");
    assert!(!ts_output.contains(": unknown"), "{ts_output}");

    let scoping = SemanticBuilder::new_compiler()
        .build(&program)
        .semantic
        .into_scoping();
    let output = optional_chaining
        .apply(&allocator, filename, &mut program, scoping, &options)
        .unwrap();
    assert!(output.diagnostics.is_empty());
    let es_output = generate_program(&program, filename, OutputOptions::default()).code;
    assert!(es_output.contains("<div>"), "{es_output}");
    assert!(es_output.contains("?? 2"), "{es_output}");
    assert!(!es_output.contains("?."), "{es_output}");

    let scoping = SemanticBuilder::new_compiler()
        .build(&program)
        .semantic
        .into_scoping();
    let output = OfficialPass::Jsx
        .apply(&allocator, filename, &mut program, scoping, &options)
        .unwrap();
    assert!(output.diagnostics.is_empty());
    let final_output = generate_program(&program, filename, OutputOptions::default()).code;
    assert!(final_output.contains(r#"h("div""#), "{final_output}");
    assert!(!final_output.contains("<div>"), "{final_output}");
    assert!(final_output.contains("?? 2"), "{final_output}");
}
