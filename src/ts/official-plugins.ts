import { targetFeaturesSync, transformAstSync } from '#wasm/transformer.wasi'
import type {
  OfficialTargetFeatures,
  OfficialTransformOptions,
} from '#wasm/transformer.wasi'

import { deserializeProgram, forNativeProgram } from './ast.ts'
import { nativeTransaction } from './plugin-dispatch.ts'
import type {
  NativePluginResult,
  OfficialTransformPlugin,
} from './plugin-dispatch.ts'

type OfficialFactory = (
  options?: OfficialTransformOptions,
) => OfficialTransformPlugin

function factory(pass: string): OfficialFactory {
  const name = `oxc_transform_${pass}`
  return (options) => ({
    name,
    kind: 'wasm',
    [nativeTransaction](input): NativePluginResult {
      const { filename, sourceText, program, comments, sourceMode } = input
      const result = transformAstSync(
        filename,
        sourceText,
        forNativeProgram(program),
        comments,
        sourceMode,
        name,
        options,
      )
      return {
        program: deserializeProgram(result.astJson),
        sourceMode: result.sourceType,
        diagnostics: result.errors,
      }
    },
  })
}

/** Oxc feature gates for the requested target; not a runnable plugin sequence. */
function getOxcTargetFeatures(
  targets: string | readonly string[],
): OfficialTargetFeatures {
  if (typeof targets === 'string') {
    return targetFeaturesSync([targets])
  }
  return targetFeaturesSync([...targets])
}

const typeScript = factory('typescript')
const decorators = factory('decorators')
const typeScriptDecorators = factory('typescript_decorators')
const classElements = factory('class_elements')
const decoratorsWithClassElements = factory('decorators_with_class_elements')
const typeScriptWithClassElements = factory('typescript_with_class_elements')
const typeScriptDecoratorsWithClassElements = factory(
  'typescript_decorators_with_class_elements',
)
const jsx = factory('jsx')
const jsxWithObjectRestSpread = factory('jsx_with_object_rest_spread')
const styledComponents = factory('styled_components')
const taggedTemplate = factory('tagged_template')
const arrowFunctions = factory('arrow_functions')
const exponentiation = factory('exponentiation')
const asyncToGenerator = factory('async_to_generator')
const objectRestSpread = factory('object_rest_spread')
const asyncGenerators = factory('async_generators')
const optionalCatchBinding = factory('optional_catch_binding')
const exportNamespaceFrom = factory('export_namespace_from')
const nullishCoalescing = factory('nullish_coalescing')
const optionalChaining = factory('optional_chaining')
const checkBigInt = factory('check_bigint')
const checkArbitraryModuleNamespaceNames = factory(
  'check_arbitrary_module_namespace_names',
)
const logicalAssignment = factory('logical_assignment')
const classStaticBlocks = factory('class_static_blocks')
const classProperties = factory('class_properties')
const checkTopLevelAwait = factory('check_top_level_await')
const explicitResourceManagement = factory('explicit_resource_management')
const regExpStickyFlag = factory('regexp_sticky_flag')
const regExpUnicodeFlag = factory('regexp_unicode_flag')
const regExpUnicodePropertyEscapes = factory('regexp_unicode_property_escapes')
const regExpDotAllFlag = factory('regexp_dot_all_flag')
const regExpNamedCaptureGroups = factory('regexp_named_capture_groups')
const regExpLookBehindAssertions = factory('regexp_look_behind_assertions')
const regExpMatchIndices = factory('regexp_match_indices')
const regExpSetNotation = factory('regexp_set_notation')

export type {
  OfficialAssumptions,
  OfficialTargetFeatures,
  OfficialTransformOptions,
} from '#wasm/transformer.wasi'
export type { OfficialTransformPlugin } from './plugin-dispatch.ts'
export {
  getOxcTargetFeatures,
  typeScript as oxc_transform_typescript,
  decorators as oxc_transform_decorators,
  typeScriptDecorators as oxc_transform_typescript_decorators,
  classElements as oxc_transform_class_elements,
  decoratorsWithClassElements as oxc_transform_decorators_with_class_elements,
  typeScriptWithClassElements as oxc_transform_typescript_with_class_elements,
  typeScriptDecoratorsWithClassElements as oxc_transform_typescript_decorators_with_class_elements,
  jsx as oxc_transform_jsx,
  jsxWithObjectRestSpread as oxc_transform_jsx_with_object_rest_spread,
  styledComponents as oxc_transform_styled_components,
  taggedTemplate as oxc_transform_tagged_template,
  arrowFunctions as oxc_transform_arrow_functions,
  exponentiation as oxc_transform_exponentiation,
  asyncToGenerator as oxc_transform_async_to_generator,
  objectRestSpread as oxc_transform_object_rest_spread,
  asyncGenerators as oxc_transform_async_generators,
  optionalCatchBinding as oxc_transform_optional_catch_binding,
  exportNamespaceFrom as oxc_transform_export_namespace_from,
  nullishCoalescing as oxc_transform_nullish_coalescing,
  optionalChaining as oxc_transform_optional_chaining,
  checkBigInt as oxc_transform_check_bigint,
  checkArbitraryModuleNamespaceNames as oxc_transform_check_arbitrary_module_namespace_names,
  logicalAssignment as oxc_transform_logical_assignment,
  classStaticBlocks as oxc_transform_class_static_blocks,
  classProperties as oxc_transform_class_properties,
  checkTopLevelAwait as oxc_transform_check_top_level_await,
  explicitResourceManagement as oxc_transform_explicit_resource_management,
  regExpStickyFlag as oxc_transform_regexp_sticky_flag,
  regExpUnicodeFlag as oxc_transform_regexp_unicode_flag,
  regExpUnicodePropertyEscapes as oxc_transform_regexp_unicode_property_escapes,
  regExpDotAllFlag as oxc_transform_regexp_dot_all_flag,
  regExpNamedCaptureGroups as oxc_transform_regexp_named_capture_groups,
  regExpLookBehindAssertions as oxc_transform_regexp_look_behind_assertions,
  regExpMatchIndices as oxc_transform_regexp_match_indices,
  regExpSetNotation as oxc_transform_regexp_set_notation,
}
