# pcore editor for VS Code

Opens binary `.pcore2` sensor data files as JSON in the normal VS Code text editor, and saves them back as binary
`.pcore2` files. Decoding, encoding and validation are done by the
[`@preventicus/pcore`](https://github.com/preventicus/pcore_ts) library.

Because the files are shown as ordinary JSON text documents, everything VS Code offers for text works as usual:
undo/redo, search and replace, folding, multiple cursors, hot exit (unsaved changes survive a restart), revert,
reloading after external changes, your settings, themes, keyboard shortcuts and other extensions.

## Features

### Open .pcore2 files as JSON

A double click on a `.pcore2` file opens it as JSON. You can also use the **Open** button in the pcore side bar or
**Open as pcore JSON** in the context menu of the explorer.

The file is decoded and validated first. An invalid file is not opened. VS Code shows the reason instead, and if the
file can be decoded at all, it offers **Open without validation**. That shows the raw content, so that you can inspect
and repair the file.

### Edit and save

Saving converts the JSON back and writes the binary `.pcore2` file. If the JSON is not valid pcore data, the file is
not saved and VS Code shows the reason; the file on disk stays unchanged. Invalid pcore JSON is also marked as a problem
while you type. JSON syntax errors are marked where they are, but the pcore validation reports no position, so its
errors appear on the first line.

A `.pcore2` file is always saved in the compressed form, whichever form the editor shows.

### pcore versions

A file is saved as the library compresses it, with the versions of the pcore version that the library implements:
`metadata.pcoreVersion` 2.3.0 and `metadata.minReaderVersion` 2.1.0, so that readers of pcore 2.1 still read it.

- A file of an older pcore version is saved as version 2.3.0 and must satisfy the current rules. A file written before
  the `channel` fields existed may have to get unique sensor identifications, e.g. different channels, before it can be
  saved.
- A file of a newer pcore version whose `minReaderVersion` is 2.3.0 or older opens and can be viewed, but not saved,
  since the library may not know all of its content. In the decompressed view this is shown as a problem on the first
  line.
- A file that needs a newer reader is rejected when it is opened, with the offer to open it without validation.

### Compressed and decompressed JSON

pcore JSON comes in two forms:

- **Decompressed** (the default view): a list of all `timestamps` and, for each sensor, a list of all `values`. This is
  the form to read and edit.
- **Compressed**: the form in which the data is stored. The timestamps are stored as sections with a constant interval
  and integer values as differences to the previous value. This is the protobuf JSON format of the pcore message: 64-bit integers appear as
  strings, enum values as names, and fields with default values (e.g. `0`) are left out.

The **Toggle compressed/decompressed** button in the editor title bar switches between the two forms:

- For a `.pcore2` file without unsaved changes it only switches the view. The tab shows the other form and the file
  does not become modified.
- For a `.pcore2` file with unsaved changes and for `.json` files the text is converted. That is a normal edit: it can be
  undone, and saving a `.json` file writes the form that is shown.

### Info panel

The **Show pcore info to the side** button in the editor title bar opens a panel beside the editor. A click on the
summary line above the JSON does the same. The panel shows:

- **Overview**: start, end, duration, time zone, number of elements and sections, mean sample rate
- **Metadata**: pcore version, minimum reader version, device name, manufacturer, device ID, firmware version
- **Sensors**: the type of each sensor (photoplethysmograph with wavelength or color, accelerometer with axis,
  electrocardiogram) and channel, the value type, and the number, minimum, maximum and mean of the values
- **Sections**: start, end, duration, number of elements, interval and sample rate of each section

The panel follows the active pcore file and is updated shortly after you stop typing. Times are shown in the time zone
of the recording (`metadata.timezoneOffsetMin`), not in the time zone of your computer.

### JSON files

Files named `*.pcore.json` get the summary line, the validation and the toggle button automatically. Any other `.json`
file gets them when you open it with **Open as pcore JSON** from the context menu of the explorer.

### Files that are not local

Files of other file systems, e.g. in remote workspaces, can be opened and saved as well.

## Commands

| Command | Where |
|---|---|
| pcore: Open pcore2 file | Button in the pcore side bar, command palette |
| pcore: Toggle compressed/decompressed pcore JSON | Editor title bar, command palette |
| pcore: Show pcore info to the side | Editor title bar, summary line above the JSON, command palette |
| Open as pcore JSON | Context menu of `.pcore2` and `.json` files in the explorer |

## Installation

The extension is not published in the marketplace. The `.vsix` file of the current release is in the root of this
repository. Install it with **Extensions: Install from VSIX…** in the command palette, or from a terminal:

```bash
code --install-extension pcore-editor-2.1.0.vsix
```

Requires VS Code 1.101 or later. A previously installed 2.x version is replaced. Version 1.0.0 had no publisher and
is shown as `undefined_publisher.preventicus`; uninstall it, because it would also open `.pcore2` files.

## Known limitations

- **Save As** shows VS Code's own path input instead of the Finder or Explorer dialog. VS Code does this for all files
  that are opened through an extension's file system.
- When saving fails, VS Code wraps the reason in a long message of the form
  `Failed to save '<name>': Unable to write file '<uri>' (Error: <reason>)`. The format cannot be changed.
- Only `.pcore2` (pcore generation 2) is supported. Old `.pcore` files cannot be opened.

## Versioning

The major version follows the pcore generation, like the `@preventicus/pcore` library: 2.x.x handles `.pcore2` files.
Minor and patch versions count independently of the library.

Version 2.1.0 contains `@preventicus/pcore` 2.4.0, which implements pcore version 2.3.0.

## Development

`@preventicus/pcore` is installed from a release tag of the `pcore_ts` repository on GitHub, so `npm install` needs
access to that repository.

```bash
npm install
npm run compile
```

`npm run compile` type-checks, lints and bundles the extension to `dist/extension.js`. Press F5 in VS Code to start an
Extension Development Host with the extension.

```bash
npm test
```

`npm test` runs the tests in a VS Code instance that it downloads.

```bash
npx @vscode/vsce package
```

`npx @vscode/vsce package` builds the `.vsix` file.

`CLAUDE.md` in the repository describes the architecture and how to test the user interface.

## License

Copyright © 2025 PREVENTICUS GmbH

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice,
   this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors
   may be used to endorse or promote products derived from this software without
   specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON
ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
