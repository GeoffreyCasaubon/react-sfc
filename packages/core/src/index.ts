// @g-casau/rsfc-core — public API

export type {
  RsfcBlockKind,
  RsfcBlock,
  RsfcParseError,
  RsfcDescriptor,
  RawSourceMap,
  VirtualModule,
  GeneratedOutput,
  SourcePosition,
  SourceLocation,
  StyleBlock,
  CustomBlock,
  CssModuleClassLocation,
} from "./types.js";

export { parse } from "./parser.js";
export { generate, scopeCss, getCssModules, cssModuleClassMapExpression } from "./generator.js";
export type { CssModule, GenerateOptions } from "./generator.js";
export { compileCss, buildStyleIIFE } from "./css-compile.js";
