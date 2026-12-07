# Changelog

All notable changes to the pcore editor extension are documented in this file. The format follows
[Keep a Changelog](https://keepachangelog.com/). The major version follows the pcore generation, see the README.

## [2.1.0] - 2026-12-07

### Changed

- Uses `@preventicus/pcore` 2.4.0, which implements pcore version 2.3.0.
- Saving writes the data as the library compresses it (writing rule of pcore 2.3.0). The file gets
  `metadata.pcoreVersion` 2.3.0 and the new `metadata.minReaderVersion` 2.1.0. A file of an older version must satisfy
  the current rules to be saved; a file written before the `channel` fields existed may need unique sensor
  identifications first.
- A file of a newer pcore version is rejected when it is opened if it needs a newer reader. If its minimum reader
  version allows reading it, it opens, but cannot be saved.
- A file that cannot be decoded is reported with a fixed text, without the details of the protobuf decoder.

### Added

- The info panel shows the minimum reader version.

## [2.0.1] - 2026-12-03

### Changed

- Uses `@preventicus/pcore` 2.3.0, which still implements pcore version 2.1.0.
- Error messages about invalid data no longer contain values from the file, only the name of the field.

### Fixed

- Enum values that have no name in the library, e.g. an accelerometer type of a newer pcore version, are shown as
  numbers in decompressed JSON and kept when saving. Before, they were left out, and saving the file failed.

## [2.0.0] - 2026-11-30

### Changed

- `.pcore2` files open as JSON in the normal VS Code text editor instead of a custom editor with its own embedded
  editor. Undo/redo, the modified state, hot exit, revert, reloading after external changes, settings, themes and other
  extensions now work as for any text file.
- Uses `@preventicus/pcore` 2.2.0 (pcore version 2.1.0). Files are validated by the rules of the pcore specification when they are opened and
  saved, including a check that 64-bit integers are safe JavaScript integers.
- Compressed JSON is now the protobuf JSON format of the pcore message: 64-bit integers appear as strings, enum values
  as names, and fields with default values are left out. Compressed JSON written by version 1.0.0 (with `oneofKind`
  keys) can no longer be read.
- Saving a file sets `metadata.pcoreVersion` to 2.1.0, also for files written with an older version.
- Times are shown in the time zone of the recording (`metadata.timezoneOffsetMin`) instead of the time zone of the
  computer.
- `*.pcore.json` files open in the normal text editor and get the pcore features there.
- The extension ID is now `preventicus.pcore-editor` with the display name "pcore Editor". Version 1.0.0 had no
  publisher (`undefined_publisher.preventicus`), so it is not replaced and has to be uninstalled.

### Added

- Toggle button in the editor title bar that switches between compressed and decompressed JSON. For an unchanged
  `.pcore2` file it only switches the view, so the file does not become modified.
- Info panel beside the editor with overview, metadata, sensors with value statistics, and sections. It is opened with
  a button in the editor title bar or a click on the summary line above the JSON.
- **Open without validation** for files that can be decoded but are not valid, to inspect and repair them.
- **Open as pcore JSON** in the context menu of the explorer, also for plain `.json` files.
- Invalid pcore JSON is shown as a problem while you type.
- Files of other file systems, e.g. in remote workspaces, can be opened and saved.
- Icons for the extension, the pcore side bar and the title bar buttons.

### Removed

- Support for `.pcore` files (pcore generation 1).
- The custom editor with the embedded Monaco editor.

### Fixed

- The pcore side bar showed "There is no data provider registered" instead of the button to open a file.

## [1.0.0]

- First version: a custom editor with an embedded Monaco editor for `.pcore`, `.pcore2` and `.pcore.json` files.
