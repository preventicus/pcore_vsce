/*

Created by Steve Merschel 2026

Copyright © 2026 PREVENTICUS GmbH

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

*/

import { Converter } from "@preventicus/pcore"
import * as vscode from "vscode"
import { encodePcore2, extensionOf, messageOf, Pcore2View, pcore2ToJson, supportedExtensions } from "./pcore"

/** Why the last read of a .pcore2 file failed, see `PcoreFileSystem.readErrorOf`. */
export type ReadError = {
  message: string
  /** Whether the file can be opened without validation, i.e. it can be decoded but is not valid pcore data. */
  decodable: boolean
}

/**
 * Shows .pcore2 files as JSON text documents in the normal VS Code text editor.
 *
 * Every file is available under a `pcore:` URI with the same path (see `toPcoreUri`). Reading a .pcore2 file decodes
 * and validates it and returns JSON in the view the URI asks for (decompressed by default); writing accepts either
 * form, converts it back and writes the binary file, which is always compressed.
 * .json files are passed through unchanged, so that they get the pcore features of `PcoreLanguageFeatures` too.
 * Because the documents are normal text documents, VS Code handles undo/redo, hot exit, settings and other
 * extensions itself.
 */
export class PcoreFileSystem implements vscode.FileSystemProvider {
  static readonly scheme = "pcore"

  private readonly onDidChangeFileEmitter = new vscode.EventEmitter<vscode.FileChangeEvent[]>()
  readonly onDidChangeFile = this.onDidChangeFileEmitter.event
  private readonly readErrors = new Map<string, ReadError>()

  /**
   * The `pcore:` URI of a file. The path stays the same, so that VS Code shows the file name and picks the language
   * by its extension. The scheme and authority of the file are kept in the authority as `<scheme>@<authority>`,
   * because the save-as dialog keeps the authority of a URI but drops its query; local files have no authority.
   * The view of a .pcore2 file is kept in the query; the default view, decompressed, has no query.
   */
  static toPcoreUri(target: vscode.Uri, view: Pcore2View = "decompressed"): vscode.Uri {
    const local = target.scheme === "file" && target.authority === ""
    return vscode.Uri.from({
      scheme: PcoreFileSystem.scheme,
      authority: local ? "" : `${target.scheme}@${target.authority}`,
      path: target.path,
      query: view === "decompressed" ? "" : view
    })
  }

  /** The URI of the file behind a `pcore:` URI, see `toPcoreUri`. */
  static toTargetUri(uri: vscode.Uri): vscode.Uri {
    const separator = uri.authority.indexOf("@")
    if (separator < 0) {
      return vscode.Uri.from({ scheme: "file", path: uri.path })
    }
    return vscode.Uri.from({ scheme: uri.authority.slice(0, separator), authority: uri.authority.slice(separator + 1), path: uri.path })
  }

  /** The view of a .pcore2 file that a `pcore:` URI asks for, see `toPcoreUri`. */
  static viewOf(uri: vscode.Uri): Pcore2View {
    return uri.query === "compressed" || uri.query === "raw" ? uri.query : "decompressed"
  }

  /** Why the last read of a file failed, or `undefined` if it succeeded. */
  readErrorOf(target: vscode.Uri): ReadError | undefined {
    return this.readErrors.get(target.toString())
  }

  watch(uri: vscode.Uri): vscode.Disposable {
    // Forward changes of the underlying file, so that VS Code reloads the document or reports a conflict.
    const target = PcoreFileSystem.toTargetUri(uri)
    const name = target.path.slice(target.path.lastIndexOf("/") + 1)
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.joinPath(target, ".."), name))
    const fire = (type: vscode.FileChangeType) => () => this.onDidChangeFileEmitter.fire([{ type, uri }])
    watcher.onDidChange(fire(vscode.FileChangeType.Changed))
    watcher.onDidCreate(fire(vscode.FileChangeType.Created))
    watcher.onDidDelete(fire(vscode.FileChangeType.Deleted))
    return watcher
  }

  stat(uri: vscode.Uri): Thenable<vscode.FileStat> {
    return vscode.workspace.fs.stat(PcoreFileSystem.toTargetUri(uri))
  }

  readDirectory(uri: vscode.Uri): Thenable<[string, vscode.FileType][]> {
    return vscode.workspace.fs.readDirectory(PcoreFileSystem.toTargetUri(uri))
  }

  createDirectory(uri: vscode.Uri): Thenable<void> {
    return vscode.workspace.fs.createDirectory(PcoreFileSystem.toTargetUri(uri))
  }

  async readFile(uri: vscode.Uri): Promise<Uint8Array> {
    const target = PcoreFileSystem.toTargetUri(uri)
    const ext = extensionOf(target)
    if (!supportedExtensions.includes(ext)) {
      throw new Error(`Only .pcore2 and .json files are supported, not ${ext || "files without extension"}.`)
    }
    const content = await vscode.workspace.fs.readFile(target)
    // "Save As" creates the target as an empty file and reads it before it writes the content.
    if (ext === ".json" || content.length === 0) {
      return content
    }
    const key = target.toString()
    try {
      const json = pcore2ToJson(content, PcoreFileSystem.viewOf(uri))
      this.readErrors.delete(key)
      return new TextEncoder().encode(json)
    } catch (error) {
      this.readErrors.set(key, { message: messageOf(error), decodable: PcoreFileSystem.canDecode(content) })
      throw error
    }
  }

  private static canDecode(content: Uint8Array): boolean {
    try {
      pcore2ToJson(content, "raw")
      return true
    } catch {
      return false
    }
  }

  async writeFile(uri: vscode.Uri, content: Uint8Array): Promise<void> {
    const target = PcoreFileSystem.toTargetUri(uri)
    const ext = extensionOf(target)
    if (ext === ".json" || content.length === 0) {
      // An empty document is written as an empty file (see readFile).
      await vscode.workspace.fs.writeFile(target, content)
      return
    }
    // VS Code shows these errors as "Failed to save '<name>': Unable to write file '<uri>' (Error: <message>)".
    if (ext !== ".pcore2") {
      throw new Error("Only .pcore2 and .json files can be saved.")
    }
    let binary: Uint8Array
    try {
      binary = encodePcore2(Converter.convertFromJson(new TextDecoder().decode(content)))
    } catch (error) {
      throw new Error(`Not valid pcore data: ${messageOf(error)}`)
    }
    await vscode.workspace.fs.writeFile(target, binary)
  }

  delete(uri: vscode.Uri, options: { recursive: boolean }): Thenable<void> {
    return vscode.workspace.fs.delete(PcoreFileSystem.toTargetUri(uri), options)
  }

  rename(oldUri: vscode.Uri, newUri: vscode.Uri, options: { overwrite: boolean }): Thenable<void> {
    return vscode.workspace.fs.rename(PcoreFileSystem.toTargetUri(oldUri), PcoreFileSystem.toTargetUri(newUri), options)
  }

  dispose() {
    this.onDidChangeFileEmitter.dispose()
  }
}
