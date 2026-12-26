use napi_derive::napi;

mod builtins;
mod codegen;
mod diagnostics;
mod estree;
mod parse;
mod semantic;
mod source;

#[napi]
pub fn binding_target() -> String {
    "wasm32-wasi".to_owned()
}
