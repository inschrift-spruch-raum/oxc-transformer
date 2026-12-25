//! Selection of isolated official Oxc transforms.
//!
//! The caller owns the Program and must carry its updated SourceType between passes.
//! This module does not parse, change plugin order, or expose an N-API entry point.

use std::path::Path;

use oxc_allocator::Allocator;
use oxc_ast::ast::Program;
use oxc_semantic::Scoping;
use oxc_span::SourceType;
use oxc_transformer::{
    DecoratorOptions, EnvOptions, JsxOptions, TransformOptions, Transformer, TransformerReturn,
};

/// Only project the requested feature into a neutral environment.
macro_rules! enable_feature {
    ($env:ident, $request:ident, $group:ident.$flag:ident, on) => {
        $env.$group.$flag = true
    };
    ($env:ident, $request:ident, $group:ident.$flag:ident, configured) => {
        $env.$group.$flag = Some($request.$group.$flag.unwrap_or_default())
    };
}

macro_rules! feature_selected {
    ($env:ident, $group:ident.$flag:ident, on) => {
        $env.$group.$flag
    };
    ($env:ident, $group:ident.$flag:ident, configured) => {
        $env.$group.$flag.is_some()
    };
}

macro_rules! environment_passes {
    ($( $kind:ident => $name:literal, $group:ident.$flag:ident, $enable:ident; )+) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        pub enum EnvironmentPass {
            $( $kind, )+
        }

        impl EnvironmentPass {
            const ALL: &[Self] = &[$( Self::$kind, )+];
            pub fn from_export_name(name: &str) -> Option<Self> {
                match name {
                    $( concat!("oxc_transform_", $name) => Some(Self::$kind), )+
                    _ => None,
                }
            }

            pub const fn export_name(self) -> &'static str {
                match self {
                    $( Self::$kind => concat!("oxc_transform_", $name), )+
                }
            }

            fn selected_by(self, env: &EnvOptions) -> bool {
                match self {
                    $( Self::$kind => feature_selected!(env, $group.$flag, $enable), )+
                }
            }

            fn enable(self, env: &mut EnvOptions, request: &EnvOptions) {
                match self {
                    $( Self::$kind => enable_feature!(env, request, $group.$flag, $enable), )+
                }
            }
        }
    };
}

environment_passes! {
    ArrowFunctions => "arrow_functions", es2015.arrow_function, configured;
    Exponentiation => "exponentiation", es2016.exponentiation_operator, on;
    AsyncToGenerator => "async_to_generator", es2017.async_to_generator, on;
    ObjectRestSpread => "object_rest_spread", es2018.object_rest_spread, configured;
    AsyncGenerators => "async_generators", es2018.async_generator_functions, on;
    OptionalCatchBinding => "optional_catch_binding", es2019.optional_catch_binding, on;
    ExportNamespaceFrom => "export_namespace_from", es2020.export_namespace_from, on;
    NullishCoalescing => "nullish_coalescing", es2020.nullish_coalescing_operator, on;
    OptionalChaining => "optional_chaining", es2020.optional_chaining, on;
    CheckBigInt => "check_bigint", es2020.big_int, on;
    CheckArbitraryModuleNamespaceNames => "check_arbitrary_module_namespace_names", es2020.arbitrary_module_namespace_names, on;
    LogicalAssignment => "logical_assignment", es2021.logical_assignment_operators, on;
    ClassStaticBlocks => "class_static_blocks", es2022.class_static_block, on;
    ClassProperties => "class_properties", es2022.class_properties, configured;
    CheckTopLevelAwait => "check_top_level_await", es2022.top_level_await, on;
    ExplicitResourceManagement => "explicit_resource_management", es2026.explicit_resource_management, on;
    RegExpStickyFlag => "regexp_sticky_flag", regexp.sticky_flag, on;
    RegExpUnicodeFlag => "regexp_unicode_flag", regexp.unicode_flag, on;
    RegExpUnicodePropertyEscapes => "regexp_unicode_property_escapes", regexp.unicode_property_escapes, on;
    RegExpDotAllFlag => "regexp_dot_all_flag", regexp.dot_all_flag, on;
    RegExpNamedCaptureGroups => "regexp_named_capture_groups", regexp.named_capture_groups, on;
    RegExpLookBehindAssertions => "regexp_look_behind_assertions", regexp.look_behind_assertions, on;
    RegExpMatchIndices => "regexp_match_indices", regexp.match_indices, on;
    RegExpSetNotation => "regexp_set_notation", regexp.set_notation, on;
}

/// Feature gates selected by Oxc for a target, not a runnable plugin sequence.
pub struct TargetFeatures {
    pub standard_decorators: bool,
    pub environment: Vec<EnvironmentPass>,
}

impl TargetFeatures {
    /// Return the enabled Oxc gates without activating any transform.
    /// Shared class/decorator/JSX passes still need an explicitly chosen grouping.
    pub fn from_target_list(targets: &[String]) -> Result<Self, String> {
        let env = TransformOptions::from_target_list(targets)?.env;
        Ok(Self {
            standard_decorators: env.standard_decorators,
            environment: EnvironmentPass::ALL
                .iter()
                .copied()
                .filter(|pass| pass.selected_by(&env))
                .collect(),
        })
    }
}

/// Families whose options can be isolated through Oxc's public Transformer API.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OfficialPass {
    TypeScript,
    Decorators,
    TypeScriptDecorators,
    ClassElements,
    DecoratorsWithClassElements,
    TypeScriptWithClassElements,
    TypeScriptDecoratorsWithClassElements,
    Jsx,
    JsxWithObjectRestSpread,
    StyledComponents,
    TaggedTemplate,
    Environment(EnvironmentPass),
}

impl OfficialPass {
    pub fn from_export_name(name: &str) -> Option<Self> {
        match name {
            "oxc_transform_typescript" => Some(Self::TypeScript),
            "oxc_transform_decorators" => Some(Self::Decorators),
            "oxc_transform_typescript_decorators" => Some(Self::TypeScriptDecorators),
            "oxc_transform_class_elements" => Some(Self::ClassElements),
            "oxc_transform_decorators_with_class_elements" => {
                Some(Self::DecoratorsWithClassElements)
            }
            "oxc_transform_typescript_with_class_elements" => {
                Some(Self::TypeScriptWithClassElements)
            }
            "oxc_transform_typescript_decorators_with_class_elements" => {
                Some(Self::TypeScriptDecoratorsWithClassElements)
            }
            "oxc_transform_jsx" => Some(Self::Jsx),
            "oxc_transform_jsx_with_object_rest_spread" => Some(Self::JsxWithObjectRestSpread),
            "oxc_transform_styled_components" => Some(Self::StyledComponents),
            "oxc_transform_tagged_template" => Some(Self::TaggedTemplate),
            _ => EnvironmentPass::from_export_name(name).map(Self::Environment),
        }
    }

    pub const fn export_name(self) -> &'static str {
        match self {
            Self::TypeScript => "oxc_transform_typescript",
            Self::Decorators => "oxc_transform_decorators",
            Self::TypeScriptDecorators => "oxc_transform_typescript_decorators",
            Self::ClassElements => "oxc_transform_class_elements",
            Self::DecoratorsWithClassElements => "oxc_transform_decorators_with_class_elements",
            Self::TypeScriptWithClassElements => "oxc_transform_typescript_with_class_elements",
            Self::TypeScriptDecoratorsWithClassElements => {
                "oxc_transform_typescript_decorators_with_class_elements"
            }
            Self::Jsx => "oxc_transform_jsx",
            Self::JsxWithObjectRestSpread => "oxc_transform_jsx_with_object_rest_spread",
            Self::StyledComponents => "oxc_transform_styled_components",
            Self::TaggedTemplate => "oxc_transform_tagged_template",
            Self::Environment(pass) => pass.export_name(),
        }
    }

    /// Project only this pass and its shared options from the caller's configuration.
    ///
    /// Oxc unconditionally attaches its TypeScript pass to TS source types. Reject
    /// other passes on TS instead of hiding the additional transform or changing the AST mode.
    pub fn configure(
        self,
        source_type: SourceType,
        requested: &TransformOptions,
    ) -> Result<TransformOptions, String> {
        let is_typescript_pass = matches!(
            self,
            Self::TypeScript
                | Self::TypeScriptDecorators
                | Self::TypeScriptWithClassElements
                | Self::TypeScriptDecoratorsWithClassElements
        );
        if source_type.is_typescript() && !is_typescript_pass {
            return Err(format!(
                "{} requires JavaScript input; run a TypeScript pass first",
                self.export_name(),
            ));
        }
        if is_typescript_pass && self != Self::TypeScript && !source_type.is_typescript() {
            return Err(format!("{} requires TypeScript input", self.export_name()));
        }

        let mut selected = TransformOptions {
            cwd: requested.cwd.clone(),
            assumptions: requested.assumptions,
            helper_loader: requested.helper_loader.clone(),
            jsx: JsxOptions::disable(),
            decorator: DecoratorOptions {
                lower: Some(false),
                ..DecoratorOptions::default()
            },
            ..TransformOptions::default()
        };

        if is_typescript_pass {
            selected.typescript = requested.typescript.clone();
            selected.env.module = requested.env.module;
        }
        if matches!(
            self,
            Self::ClassElements
                | Self::DecoratorsWithClassElements
                | Self::TypeScriptWithClassElements
                | Self::TypeScriptDecoratorsWithClassElements
        ) {
            EnvironmentPass::ClassProperties.enable(&mut selected.env, &requested.env);
            EnvironmentPass::ClassStaticBlocks.enable(&mut selected.env, &requested.env);
        }
        match self {
            Self::TypeScript | Self::ClassElements | Self::TypeScriptWithClassElements => {}
            Self::Decorators
            | Self::TypeScriptDecorators
            | Self::DecoratorsWithClassElements
            | Self::TypeScriptDecoratorsWithClassElements => {
                if !is_typescript_pass && requested.decorator.emit_decorator_metadata {
                    return Err(
                        "decorator metadata emission requires a TypeScript decorator pass"
                            .to_owned(),
                    );
                }
                selected.decorator = DecoratorOptions {
                    lower: Some(true),
                    ..requested.decorator
                };
            }
            Self::Jsx | Self::JsxWithObjectRestSpread => {
                selected.jsx = requested.jsx.clone();
                if self == Self::JsxWithObjectRestSpread {
                    EnvironmentPass::ObjectRestSpread.enable(&mut selected.env, &requested.env);
                }
            }
            Self::StyledComponents => {
                selected.plugins.styled_components = Some(
                    requested
                        .plugins
                        .styled_components
                        .clone()
                        .unwrap_or_default(),
                );
            }
            Self::TaggedTemplate => selected.plugins.tagged_template_transform = true,
            Self::Environment(pass) => pass.enable(&mut selected.env, &requested.env),
        }
        Ok(selected)
    }

    /// Run one selected transform on the supplied AST, using its own fresh scoping.
    pub fn apply<'arena>(
        self,
        allocator: &'arena Allocator,
        filename: &Path,
        program: &mut Program<'arena>,
        scoping: Scoping,
        requested: &TransformOptions,
    ) -> Result<TransformerReturn, String> {
        if scoping.has_decorators_or_auto_accessors()
            && matches!(
                self,
                Self::ClassElements
                    | Self::TypeScriptWithClassElements
                    | Self::Environment(
                        EnvironmentPass::ClassProperties | EnvironmentPass::ClassStaticBlocks
                    )
            )
        {
            return Err(format!("{} requires decorators and auto-accessors to be lowered first or together with class elements", self.export_name()));
        }
        let selected = self.configure(program.source_type, requested)?;
        Ok(Transformer::new(allocator, filename, &selected).build_with_scoping(scoping, program))
    }
}

#[cfg(test)]
#[path = "official_test.rs"]
mod tests;
