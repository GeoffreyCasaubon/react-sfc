// Next's Webpack HMR recognizes CSS dependencies by the extension at the end
// of their resolved path. A query string for the style index would hide it.
const webpackStyleSuffix = /\.__rsfc-(0|[1-9]\d*)\.css$/;

export function webpackStylePath(filename: string, index: number): string {
  return `${filename}.__rsfc-${index}.css`;
}

export function parseWebpackStylePath(resource: string): { filename: string; index: string } | undefined {
  const match = webpackStyleSuffix.exec(resource);
  if (match && resource.slice(0, match.index).endsWith(".rsfc")) {
    return { filename: resource.slice(0, match.index), index: match[1]! };
  }
  return undefined;
}
