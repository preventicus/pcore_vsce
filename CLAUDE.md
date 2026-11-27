# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A VS Code extension (`preventicus` / "pcoreEditor") that opens binary `.pcore2` sensor-data files as editable JSON, and saves them back to binary. Only `.pcore2` and `.json` are supported; the old `.pcore` extension was dropped on purpose. All encoding, decoding and validation is delegated to the `@preventicus/pcore` library (repo `pcore_ts`, usually checked out next to this one at `../pcore_ts`). It is installed from a git release tag (`github:preventicus/pcore_ts#v2.1.0` in `package.json`), so changing pcore behavior usually means changing that repo, releasing a new tag and bumping it here.

Versioning: MAJOR follows the Pcore generation (2 = pcore2), like pcore_ts; MINOR/PATCH count independently of the library. The built `.vsix` of the current release is committed at the repo root.

## Commands

```bash
npm run compile        # type-check + lint + esbuild bundle -> dist/extension.js
npm run watch          # esbuild --watch and tsc --noEmit --watch in parallel
npm run check-types    # tsc --noEmit only
npm run lint           # eslint "src/**/*.ts"  (lint:fix to autofix)
npm run package        # production (minified) bundle; also run by vscode:prepublish
npm test               # pretest compiles tests to out/, bundles, lints, then runs vscode-test
npx vscode-test --grep "toggles"      # run tests whose name matches (after `npm run pretest`)
```

- Debugging: F5 in VS Code uses `.vscode/launch.json` (Extension Development Host); the default build task runs `npm run compile`.
- Tests are Mocha suites in `src/test/**/*.test.ts`, compiled by `tsc` to `out/test/` and run inside a downloaded VS Code instance (`.vscode-test.mjs`, download cached in `.vscode-test/`). They use the binary fixtures in `src/test/fixtures/` (valid, decodable but invalid, truncated). VS Code cannot start inside the Bash sandbox (mach port errors), run `npx vscode-test` outside it.
- `vsce` is not a devDependency; build the `.vsix` with `npx @vscode/vsce package`.
- `npm install` in the sandbox: the default npm cache is not writable, pass `--cache "$TMPDIR/npm-cache"`. Fetching pcore_ts needs SSH access to github.com.

## Code style

ESLint 9 uses the flat config `eslint.config.mjs`; `.eslintrc.json` is a legacy file that ESLint 9 ignores. Key rules: 2-space indent, **double quotes, no semicolons**, no space before function parens (`async() =>`), `arrow-parens: as-needed`, `eqeqeq`, unused vars must be prefixed with `_`.

## Architecture

.pcore2 files are edited in VS Code's normal text editor, not in a custom UI: a file system provider makes every file available as a JSON text document. VS Code therefore handles undo/redo, dirty state, hot exit, revert, external changes, settings, themes and other extensions itself. (Until 2026-11 the extension had a webview with its own Monaco editor; it was replaced because it could not offer those features.)

- `PcoreFileSystem.ts`, scheme `pcore:`. `toPcoreUri()` keeps the path, so the tab shows the file name and the language comes from the extension (`contributes.languages` maps `.pcore2` to `json`). Scheme and authority of a non-local file are encoded in the authority as `<scheme>@<authority>` (local files: no authority); not in the query, because the save-as dialog keeps scheme + authority of the current URI but drops the query. The query `raw` opens a .pcore2 file without validation (raw protobuf JSON, to inspect and repair a file the validation rejects).
  - `readFile`: `.json` as is; `.pcore2` decoded, validated and converted to decompressed JSON. A failed read is remembered (`readErrorOf()`), including whether the file is decodable at all, so that the open command can show a short message and offer "Open without validation".
  - `writeFile`: `.json` as is; `.pcore2` via `Converter.convertFromJson` → `DataPb.toBinary`; anything else is refused. Errors are thrown; VS Code shows them as "Failed to save '<name>': Unable to write file '<uri>' (Error: <message>)", which cannot be shortened.
  - Save-as creates the target as an empty file and reads it back before writing, so an empty file is read and written as empty text. For non-`file` schemes VS Code always uses its own simple path dialog, not the OS dialog.
  - `watch` forwards changes of the underlying file.
- `PcoreRedirectEditorProvider.ts`: a `CustomReadonlyEditor` with priority `default` for `*.pcore2`. It only opens the `pcore:` text document in the same group and disposes its own panel; this is what makes a double click on a .pcore2 file open the text editor. Activation: `onFileSystem:pcore` (needed to restore `pcore:` editors after a restart); everything else is derived from the contributions.
- `commands.ts`: `openAsJson()` (used by the redirect, the welcome-view button and the explorer context menu, which also opens plain `.json` files under `pcore:` to give them the pcore features) and `toggleCompression()`, which replaces the whole document text with the other form as a normal, undoable edit.
- `PcoreLanguageFeatures.ts`: for `pcore:` documents and `*.pcore.json` files, validates with `Converter.convertFromJson` (debounced 300 ms) and shows the header stats from `inspectorStats.ts` as a CodeLens above line 1, or "Not valid pcore data" plus a diagnostic on line 1 (the library reports no position; JSON syntax errors come from VS Code's JSON support at the right place).
- `pcore.ts`: the calls into `@preventicus/pcore`. .pcore2 bytes are decoded with the private `PcoreFile["decode"]` (element access keeps it type-checked), because it is the only decoder that rejects 64-bit integers outside the safe range and `readPcoreBinary` only takes a local path. Compressed vs. decompressed JSON is recognized like the library does, by the `compressedTimestampsContainer` key.
- `extension.ts` also registers an empty tree data provider for the `pcoreExplorer` view: without one, VS Code shows "no data provider" instead of the welcome content with the open button.

pcore_ts 2.1.0 facts that matter here: every `Converter` call validates and throws `InvalidDataException` / `WrongValueException` (catch them, use `error.message`; class names are mangled in the minified production bundle). `convertFromJson` accepts both forms. `DataForm.Compressed` is protobuf JSON, so compressed JSON written by 2.0.0 (with `oneofKind`) can no longer be read. Saving sets `metadata.pcoreVersion` to 2.1.0.

## Testing the UI

To drive the real UI, start a separate VS Code instance with the extension and a debug port, then use the Chrome DevTools Protocol on `127.0.0.1:9222` (blocked by the Bash sandbox; needs to run outside it):

```bash
"/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code" --extensionDevelopmentPath=$PWD --remote-debugging-port=9222 --user-data-dir="$TMPDIR/vsc-pcore-test" --disable-extensions <folder with test files>
```

The workbench is the `page` target. Set `"window.dialogStyle": "custom"` in that instance's user settings so modal dialogs are DOM elements instead of native macOS dialogs. After `npm run compile`, run "Developer: Reload Window" in the instance to load the new bundle. The main process is the `MacOS/Code` process; `kill` it to stop the instance (its path in `ps` may contain `T//`).

Hot exit is disabled in an Extension Development Host. To test it, package a `.vsix` to `$TMPDIR` (`npx @vscode/vsce package --out "$TMPDIR/test.vsix"`), install it into a fresh profile (`code --user-data-dir=… --extensions-dir=… --install-extension …`) and start that profile with the debug port.
