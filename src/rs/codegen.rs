use std::path::Path;

use oxc_ast::{ast::Program, CommentPlacement, CommentPosition};
use oxc_codegen::{Codegen, CodegenOptions};
use oxc_span::GetSpan;
use oxc_syntax::node::NodeId;

pub(crate) struct GeneratedCode {
    pub(crate) code: String,
    pub(crate) map: Option<String>,
}

#[derive(Default)]
pub(crate) struct OutputOptions {
    pub(crate) minify: bool,
    pub(crate) sourcemap: bool,
}

/// Connect the converter's source-offset trivia to Codegen's node owners.
///
/// Converter v0.1 records an offset but no owning NodeId. Reuse any original
/// owner; otherwise use the surrounding source-backed statement (never a
/// generated zero-span node). Comments without a surviving statement fall
/// back to the Program. Do not move expression-scoped compiler annotations.
pub(crate) fn attach_output_comments(program: &mut Program<'_>) {
    if program.comments.is_empty() {
        return;
    }
    let mut owners = program
        .directives
        .iter()
        .map(|directive| (directive.span, directive.node_id()))
        .chain(
            program
                .body
                .iter()
                .map(|statement| (statement.span(), statement.node_id())),
        )
        .filter(|(span, _)| !span.is_empty())
        .collect::<Vec<_>>();
    owners.sort_by_key(|(span, _)| (span.start, span.end));

    for comment in &mut program.comments {
        if comment.node_id.get().is_some() || comment.is_annotation() {
            continue;
        }
        let at = owners.partition_point(|(span, _)| span.start < comment.span.end);
        let previous = at.checked_sub(1).and_then(|index| owners.get(index));
        let next = owners.get(at);
        let adjacent = previous.and_then(|(span, owner)| {
            if span.end >= comment.span.end {
                Some((*owner, CommentPlacement::Leading))
            } else if comment.position == CommentPosition::Trailing
                && span.end == comment.attached_to
            {
                Some((*owner, CommentPlacement::Trailing))
            } else {
                None
            }
        });
        let (owner, placement) = adjacent.unwrap_or_else(|| {
            if let Some((_, owner)) = next {
                (*owner, CommentPlacement::Leading)
            } else if owners.is_empty() {
                (NodeId::ROOT, CommentPlacement::Dangling)
            } else {
                (NodeId::ROOT, CommentPlacement::Trailing)
            }
        });
        comment.node_id.set(Some(owner));
        comment.placement = placement;
    }
}

/// Generate code and an optional source map directly from an arena-backed program.
pub(crate) fn generate_program(
    program: &Program<'_>,
    filename: &Path,
    options: OutputOptions,
) -> GeneratedCode {
    let generated = Codegen::new()
        .with_options(CodegenOptions {
            minify: options.minify,
            source_map_path: options.sourcemap.then(|| filename.to_owned()),
            ..CodegenOptions::default()
        })
        .build(program);
    GeneratedCode {
        code: generated.code,
        map: generated.map.map(|map| map.to_json_string()),
    }
}
