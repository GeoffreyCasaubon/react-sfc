# RSFC with Oxlint

Install `@g-casau/rsfc-oxlint` and Oxlint 1.98 or newer in the 1.x series. Run:

```sh
npx rsfc-oxlint --config .oxlintrc.json src/Card.rsfc
```

Pass explicit `.rsfc` files and use ordinary `oxlint` separately for ordinary
source files. Warnings are printed; errors exit 1 and command failures exit 2.
The RSFC command uses the real Oxlint CLI to lint a temporary adjacent TSX
projection and reports verified authored locations. It removes the temporary
file on completion and does not lint CSS or write fixes. Normal project configuration
can be discovered, or supplied explicitly; filename-based overrides see a TSX
projection, not `.rsfc`, and selection/ignores must be handled by the caller.
Unmapped generated output, including synthesized macro code, is not reported.
Use it for syntax and single-file lint rules; type-aware lint, autofix and
editor integration are outside this initial release. This is a companion
command, not a native Oxlint processor.
