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
npx vscode-test --grep "Sample test"   # run a single test by name (after `npm run pretest`)
```

- Debugging: F5 in VS Code uses `.vscode/launch.json` (Extension Development Host); the default build task runs `npm run compile`.
- Tests are Mocha suites in `src/test/**/*.test.ts`, compiled by `tsc` to `out/test/` and run inside a downloaded VS Code instance (`.vscode-test.mjs`). The existing suite is only a placeholder.
- `vsce` is not a devDependency; build the `.vsix` with `npx @vscode/vsce package`.
- `npm install` in the sandbox: the default npm cache is not writable, pass `--cache "$TMPDIR/npm-cache"`. Fetching pcore_ts needs SSH access to github.com.

## Code style

ESLint 9 uses the flat config `eslint.config.mjs`; `.eslintrc.json` is a legacy file that ESLint 9 ignores. Key rules: 2-space indent, **double quotes, no semicolons**, no space before function parens (`async() =>`), `arrow-parens: as-needed`, `eqeqeq`, unused vars must be prefixed with `_`.

## Architecture

Three files in `src/`:

- `extension.ts` registers the custom editor (`pcoreEditor.editor`) and three commands. `pcoreEditor.toggleCompression` (editor title-bar button) calls `provider.toggleCompressionView()`. `activationEvents` is empty on purpose: VS Code derives activation from the contributed commands, custom editor and view.
- `PCoreDocument.ts` is the `vscode.CustomDocument`. Its single source of truth is the JSON string `json`. `PCoreDocument.load()` reads a file: `.json` as text, `.pcore2` decoded and validated (local files via `PcoreFile.readPcoreBinary(fsPath)`, which also rejects unsafe 64-bit integers; other URI schemes via `DataPb.fromBinary` + `Inspector.validateCompressed`, because the library has no public bytes-based reader) and shown as `DataForm.Decompressed`. With `validate: false` it shows the raw `DataPb.toJsonString` instead (used when the user chooses "Open without validation"). `parse()` runs `Converter.convertFromJson` and caches the result per JSON string; it returns `{ dataPb }` or `{ error }` (the library's message). An error is the normal state while the user is mid-edit.
- `PCoreEditorProvider.ts` implements `CustomEditorProvider`:
  - **Webview**: `getHtml()` returns a fixed HTML page with an inline Monaco editor. `esbuild.js` copies the needed parts of the `monaco-editor` devDependency (AMD `min` build, JSON language only) to `dist/monaco`, which is the webview's only `localResourceRoots` entry. The page has a CSP with a nonce for its inline scripts. A worker cannot `importScripts` webview resource URLs, so the page fetches `workerMain.js` and `jsonWorker.js` and starts the Monaco worker from a blob containing both. The Monaco theme is derived from the VS Code body class and `--vscode-*` CSS variables and follows theme changes. The HTML never contains the document content: setting identical HTML does not reload a webview, so content changes must go through `setContent` messages. Webviews are not retained while hidden; on reshow they reload and send `editorWebviewReady` again, and the extension resends the current `document.json`.
  - **State per editor**: `panels` maps each `PCoreDocument` to its `WebviewPanel`; `activeDocument` follows `onDidChangeViewState` and is the target of the toggle command. The shown JSON form is `document.form`.
  - **Message protocol**: webview → extension `{type: "update", text}` on every user edit (suppressed while a `setContent` is applied) and `{type: "editorWebviewReady"}` once Monaco loads; extension → webview `{command: "setContent", text}` and `{command: "updateInspectorData", data}` with header stats (first/last timestamp, element/section counts, mean sample rate) computed via `Inspector` from `@preventicus/pcore`. `data: null` plus `error` means invalid pcore JSON.
  - **Save**: the target extension decides the format. `.json` writes the JSON text as-is; `.pcore2` goes through `Converter.convertFromJson` → `DataPb.toBinary`. Save-as changes `document.uri`. Save errors are thrown, not shown: VS Code reports them itself as "Failed to save …". `backupCustomDocument` always writes JSON (`isBackup=true` suppresses notifications).
  - **Compression toggle** switches between `DataForm.Decompressed` and `DataForm.Compressed`, overwriting `document.json` with the re-serialized form, and fires an edit event (the document becomes dirty).

pcore_ts 2.1.0 facts that matter here: every `Converter` call validates and throws `InvalidDataException` / `WrongValueException` (catch them, use `error.message`; class names are mangled in the minified production bundle). `DataForm.Compressed` is protobuf JSON, so compressed JSON written by 2.0.0 (with `oneofKind`) can no longer be read. Saving sets `metadata.pcoreVersion` to 2.1.0.

Behaviors to keep in mind when changing the provider:
- Edit events fire with no-op `undo`/`redo`, so VS Code undo does not work at the document level. Monaco's own undo works inside the webview but is lost when the webview reloads.
- `openCustomDocument` ignores `openContext.backupId`, so hot-exit backups are written but never restored.

## Testing the UI

The webview cannot be reached by `@vscode/test-electron` tests. To drive the real UI, start a separate VS Code instance with the extension and a debug port, then use the Chrome DevTools Protocol on `127.0.0.1:9222` (blocked by the Bash sandbox; needs to run outside it):

```bash
"/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code" --extensionDevelopmentPath=$PWD --remote-debugging-port=9222 --user-data-dir="$TMPDIR/vsc-pcore-test" --disable-extensions
```

The workbench is a `page` target; each open pcore editor is an `iframe` target (`vscode-webview://…/index.html`) whose inner `iframe` holds Monaco (`contentWindow.monaco`). Set `"window.dialogStyle": "custom"` in that instance's user settings so modal dialogs are DOM elements instead of native macOS dialogs. After `npm run compile`, run "Developer: Reload Window" in the instance to load the new bundle.
