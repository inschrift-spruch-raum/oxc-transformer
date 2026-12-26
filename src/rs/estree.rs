use napi::{
    bindgen_prelude::{Array, Object, Utf16String},
    Env, Result,
};
use oxc_allocator::Allocator;
use oxc_ast::ast::Program;
use oxc_from_estree::{from_estree, Options};

use crate::source::source_type_from_name;

pub(crate) fn import_program<'arena>(
    env: &Env,
    allocator: &'arena Allocator,
    source_text: Utf16String,
    program: Object<'_>,
    comments: Array<'_>,
    source_mode: &str,
) -> Result<Program<'arena>> {
    let ts = source_type_from_name(source_mode)?;
    from_estree(
        env,
        program,
        Some(comments),
        Some(source_text),
        allocator,
        &Options {
            source_type: ts,
            ..Options::default()
        },
    )
}
