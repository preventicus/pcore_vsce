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

import * as assert from "assert"
import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import * as vscode from "vscode"
import { Converter, DataPb, Version } from "@preventicus/pcore"
import { decodePcore2, isCompressedJson } from "../pcore"
import { formatDateTime, formatTimezoneOffset } from "../inspectorStats"
import { computePcoreInfo } from "../pcoreInfo"
import { renderInfo } from "../PcoreInfoPanel"
import { PcoreFileSystem } from "../PcoreFileSystem"

const fixtures = path.join(__dirname, "..", "..", "src", "test", "fixtures")

/** Copies a fixture into a new temporary directory and returns its file URI. */
function copyFixture(name: string, targetName = name): vscode.Uri {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pcore-test-"))
  const target = path.join(directory, targetName)
  fs.copyFileSync(path.join(fixtures, name), target)
  return vscode.Uri.file(target)
}

/**
 * Writes the valid fixture with other versions into a new temporary directory, as a file of another implementation.
 * DataPb.toBinary is used on purpose: the editor itself never writes data of another version.
 */
function writeWithVersions(targetName: string, pcoreVersion: Version, minReaderVersion: Version): vscode.Uri {
  const dataPb = decodePcore2(fs.readFileSync(path.join(fixtures, "valid.pcore2")), true)
  dataPb.metadata = { ...dataPb.metadata!, pcoreVersion, minReaderVersion }
  const file = copyFixture("valid.pcore2", targetName)
  fs.writeFileSync(file.fsPath, DataPb.toBinary(dataPb))
  return file
}

/** The versions in the metadata of pcore JSON of either form, as "major.minor.patch". */
function versionsOf(json: string): { pcoreVersion?: string, minReaderVersion?: string } {
  const metadata = JSON.parse(json).metadata ?? {}
  const format = (version?: Partial<Version>) => version && `${version.major ?? 0}.${version.minor ?? 0}.${version.patch ?? 0}`
  return { pcoreVersion: format(metadata.pcoreVersion), minReaderVersion: format(metadata.minReaderVersion) }
}

/** Parsed pcore JSON without its versions, which saving sets. */
function withoutVersions(json: string): unknown {
  const parsed = JSON.parse(json)
  delete parsed.metadata?.pcoreVersion
  delete parsed.metadata?.minReaderVersion
  return parsed
}

function read(uri: vscode.Uri): Promise<string> {
  return Promise.resolve(vscode.workspace.fs.readFile(uri)).then(content => new TextDecoder().decode(content))
}

async function waitFor<T>(condition: () => T | undefined, what: string, timeoutMs = 5000): Promise<T> {
  const end = Date.now() + timeoutMs
  for (;;) {
    const value = condition()
    if (value) {
      return value
    }
    if (Date.now() > end) {
      throw new Error(`Timed out waiting for ${what}`)
    }
    await new Promise(resolve => setTimeout(resolve, 50))
  }
}

/** A minimal in-memory file system, to test files that are not local. */
class MemoryFileSystem implements vscode.FileSystemProvider {
  readonly files = new Map<string, Uint8Array>()
  private readonly emitter = new vscode.EventEmitter<vscode.FileChangeEvent[]>()
  readonly onDidChangeFile = this.emitter.event
  watch() {
    return new vscode.Disposable(() => {})
  }
  stat(uri: vscode.Uri): vscode.FileStat {
    const content = this.files.get(uri.path)
    if (!content) {
      throw vscode.FileSystemError.FileNotFound(uri)
    }
    return { type: vscode.FileType.File, ctime: 0, mtime: 0, size: content.length }
  }
  readDirectory(): [string, vscode.FileType][] {
    return []
  }
  createDirectory() {}
  readFile(uri: vscode.Uri): Uint8Array {
    this.stat(uri)
    return this.files.get(uri.path)!
  }
  writeFile(uri: vscode.Uri, content: Uint8Array) {
    this.files.set(uri.path, content)
  }
  delete(uri: vscode.Uri) {
    this.files.delete(uri.path)
  }
  rename() {}
}

suite("pcore file system", () => {
  test("maps local and remote URIs to pcore URIs and back", () => {
    const local = vscode.Uri.file("/data/a b.pcore2")
    const localPcore = PcoreFileSystem.toPcoreUri(local)
    assert.strictEqual(localPcore.scheme, "pcore")
    assert.strictEqual(localPcore.authority, "")
    assert.strictEqual(localPcore.path, local.path)
    assert.strictEqual(PcoreFileSystem.toTargetUri(localPcore).toString(), local.toString())

    const remote = vscode.Uri.parse("vscode-remote://ssh-remote+host/data/b.pcore2")
    const remotePcore = PcoreFileSystem.toPcoreUri(remote)
    assert.strictEqual(remotePcore.path, remote.path)
    assert.strictEqual(PcoreFileSystem.toTargetUri(remotePcore).toString(), remote.toString())
    // A URI as the save-as dialog builds it from another one: same scheme and authority, new path
    const savedAs = vscode.Uri.parse(remotePcore.with({ path: "/data/c.json" }).toString())
    assert.strictEqual(PcoreFileSystem.toTargetUri(savedAs).toString(), remote.with({ path: "/data/c.json" }).toString())
    assert.strictEqual(PcoreFileSystem.toTargetUri(savedAs).authority, "ssh-remote+host")

    assert.strictEqual(PcoreFileSystem.viewOf(localPcore), "decompressed")
    for (const view of ["compressed", "raw"] as const) {
      const viewUri = PcoreFileSystem.toPcoreUri(local, view)
      assert.strictEqual(PcoreFileSystem.viewOf(viewUri), view)
      assert.strictEqual(PcoreFileSystem.toTargetUri(viewUri).toString(), local.toString())
    }
  })

  test("reads a .pcore2 file as decompressed JSON and writes it back as binary", async() => {
    const file = copyFixture("valid.pcore2")
    const uri = PcoreFileSystem.toPcoreUri(file)
    const json = await read(uri)
    assert.ok(!isCompressedJson(json))
    Converter.convertFromJson(json)

    const changed = json.replace(/"timezoneOffsetMin": -?\d+/, "\"timezoneOffsetMin\": 123")
    assert.notStrictEqual(changed, json)
    await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(changed))
    assert.notStrictEqual(fs.readFileSync(file.fsPath).toString("utf8").trimStart()[0], "{", "file is binary")
    const saved = await read(uri)
    assert.deepStrictEqual(withoutVersions(saved), withoutVersions(changed))
    // The fixture has version 2.1.0; saving gives it the versions of the library (writing rule)
    assert.deepStrictEqual(versionsOf(saved), { pcoreVersion: "2.3.0", minReaderVersion: "2.1.0" })
  })

  test("reads a .pcore2 file as compressed JSON and writes it back", async() => {
    const file = copyFixture("valid.pcore2")
    const uri = PcoreFileSystem.toPcoreUri(file, "compressed")
    const json = await read(uri)
    assert.ok(isCompressedJson(json))
    await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(json))
    const saved = await read(uri)
    assert.deepStrictEqual(versionsOf(saved), { pcoreVersion: "2.3.0", minReaderVersion: "2.1.0" })

    // Data that the library has written is written unchanged
    const before = fs.readFileSync(file.fsPath)
    await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(saved))
    assert.deepStrictEqual(fs.readFileSync(file.fsPath), before)
  })

  test("rejects a file of a newer pcore version, but opens it without validation", async() => {
    const fileSystem = new PcoreFileSystem()
    const file = writeWithVersions("newer.pcore2", { major: 2, minor: 4, patch: 0 }, { major: 2, minor: 4, patch: 0 })
    await assert.rejects(Promise.resolve(fileSystem.readFile(PcoreFileSystem.toPcoreUri(file))), /newer version/)
    assert.deepStrictEqual(fileSystem.readErrorOf(file)?.decodable, true)

    const rawUri = PcoreFileSystem.toPcoreUri(file, "raw")
    const raw = await read(rawUri)
    const before = fs.readFileSync(file.fsPath)
    await assert.rejects(Promise.resolve(vscode.workspace.fs.writeFile(rawUri, new TextEncoder().encode(raw))), /newer version/)
    assert.deepStrictEqual(fs.readFileSync(file.fsPath), before)
    fileSystem.dispose()
  })

  test("shows a file of a newer pcore version that it can read, but does not save it", async() => {
    // pcore 2.4.0 data that implementations of 2.3.0 read, as its minimum reader version says
    const file = writeWithVersions("readable.pcore2", { major: 2, minor: 4, patch: 0 }, { major: 2, minor: 3, patch: 0 })
    const before = fs.readFileSync(file.fsPath)
    for (const view of ["decompressed", "compressed"] as const) {
      const uri = PcoreFileSystem.toPcoreUri(file, view)
      const json = await read(uri)
      assert.deepStrictEqual(versionsOf(json), { pcoreVersion: "2.4.0", minReaderVersion: "2.3.0" })
      await assert.rejects(Promise.resolve(vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(json))), /newer version/)
    }
    assert.deepStrictEqual(fs.readFileSync(file.fsPath), before)
  })

  test("refuses to write invalid content and leaves the file unchanged", async() => {
    const file = copyFixture("valid.pcore2")
    const before = fs.readFileSync(file.fsPath)
    const uri = PcoreFileSystem.toPcoreUri(file)
    await assert.rejects(
      Promise.resolve(vscode.workspace.fs.writeFile(uri, new TextEncoder().encode("{ \"metadata\": {} }"))),
      /Not valid pcore data/
    )
    assert.deepStrictEqual(fs.readFileSync(file.fsPath), before)
  })

  test("writes and reads .json files as they are", async() => {
    const file = copyFixture("valid.pcore2")
    const json = await read(PcoreFileSystem.toPcoreUri(file))
    const target = PcoreFileSystem.toPcoreUri(vscode.Uri.joinPath(file, "..", "copy.json"))
    await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(json))
    assert.strictEqual(fs.readFileSync(PcoreFileSystem.toTargetUri(target).fsPath, "utf8"), json)
    assert.strictEqual(await read(target), json)
  })

  test("treats an empty file as empty text, as save-as needs it", async() => {
    const file = copyFixture("valid.pcore2")
    fs.writeFileSync(file.fsPath, "")
    assert.strictEqual(await read(PcoreFileSystem.toPcoreUri(file)), "")
  })

  test("rejects an invalid file, but opens it without validation", async() => {
    const fileSystem = new PcoreFileSystem()
    const file = copyFixture("invalid.pcore2")
    await assert.rejects(Promise.resolve(fileSystem.readFile(PcoreFileSystem.toPcoreUri(file))), /Number of unix timestamps/)
    assert.deepStrictEqual(fileSystem.readErrorOf(file)?.decodable, true)

    const raw = new TextDecoder().decode(await fileSystem.readFile(PcoreFileSystem.toPcoreUri(file, "raw")))
    assert.ok(isCompressedJson(raw))
    fileSystem.dispose()
  })

  test("rejects a file that cannot be decoded", async() => {
    const fileSystem = new PcoreFileSystem()
    const file = copyFixture("truncated.pcore2")
    await assert.rejects(Promise.resolve(fileSystem.readFile(PcoreFileSystem.toPcoreUri(file))), /cannot be decoded/)
    assert.deepStrictEqual(fileSystem.readErrorOf(file)?.decodable, false)
    await assert.rejects(Promise.resolve(fileSystem.readFile(PcoreFileSystem.toPcoreUri(file, "raw"))), /cannot be decoded/)
    fileSystem.dispose()
  })

  test("reads and writes files of other file systems", async() => {
    const memory = new MemoryFileSystem()
    const registration = vscode.workspace.registerFileSystemProvider("pcoretest", memory)
    try {
      memory.files.set("/dir/remote.pcore2", fs.readFileSync(path.join(fixtures, "valid.pcore2")))
      const uri = PcoreFileSystem.toPcoreUri(vscode.Uri.parse("pcoretest://somehost/dir/remote.pcore2"))
      const json = await read(uri)
      Converter.convertFromJson(json)
      await vscode.workspace.fs.writeFile(uri.with({ path: "/dir/saved.pcore2" }), new TextEncoder().encode(json))
      assert.ok(memory.files.has("/dir/saved.pcore2"))
      assert.deepStrictEqual(withoutVersions(await read(uri.with({ path: "/dir/saved.pcore2" }))), withoutVersions(json))
    } finally {
      registration.dispose()
    }
  })
})

suite("pcore text editor", () => {
  teardown(() => vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor"))

  function openTabs(): string[] {
    return vscode.window.tabGroups.all.flatMap(group => group.tabs)
      .map(tab => tab.input instanceof vscode.TabInputText ? tab.input.uri.toString() : "")
  }

  test("switches the view of an unchanged .pcore2 file without making it dirty", async() => {
    const file = copyFixture("valid.pcore2")
    const editor = await vscode.window.showTextDocument(PcoreFileSystem.toPcoreUri(file))
    const original = editor.document.getText()
    assert.strictEqual(editor.document.languageId, "json")
    assert.ok(!isCompressedJson(original))

    await vscode.commands.executeCommand("pcoreEditor.toggleCompression")
    const compressed = vscode.window.activeTextEditor!.document
    assert.strictEqual(compressed.uri.toString(), PcoreFileSystem.toPcoreUri(file, "compressed").toString())
    assert.ok(isCompressedJson(compressed.getText()))
    assert.ok(!compressed.isDirty)
    assert.deepStrictEqual(openTabs(), [compressed.uri.toString()], "the tab is replaced")

    await vscode.commands.executeCommand("pcoreEditor.toggleCompression")
    const decompressed = vscode.window.activeTextEditor!.document
    assert.strictEqual(decompressed.uri.toString(), PcoreFileSystem.toPcoreUri(file).toString())
    assert.strictEqual(decompressed.getText(), original)
    assert.deepStrictEqual(openTabs(), [decompressed.uri.toString()])
  })

  test("converts a .pcore2 document with unsaved changes as an undoable edit", async() => {
    const editor = await vscode.window.showTextDocument(PcoreFileSystem.toPcoreUri(copyFixture("valid.pcore2")))
    const document = editor.document
    await editor.edit(builder => builder.insert(document.positionAt(document.getText().length), "\n"))
    assert.ok(document.isDirty)

    await vscode.commands.executeCommand("pcoreEditor.toggleCompression")
    assert.strictEqual(vscode.window.activeTextEditor?.document, document, "same document")
    assert.ok(isCompressedJson(document.getText()))

    await vscode.commands.executeCommand("undo")
    assert.ok(!isCompressedJson(document.getText()))
  })

  test("converts a .pcore.json file as an undoable edit", async() => {
    const file = copyFixture("valid.pcore2", "data.pcore.json")
    fs.writeFileSync(file.fsPath, await read(PcoreFileSystem.toPcoreUri(copyFixture("valid.pcore2"))))
    const editor = await vscode.window.showTextDocument(file)
    const original = editor.document.getText()

    await vscode.commands.executeCommand("pcoreEditor.toggleCompression")
    assert.ok(isCompressedJson(editor.document.getText()))
    assert.ok(editor.document.isDirty)

    await vscode.commands.executeCommand("undo")
    assert.strictEqual(editor.document.getText(), original)
  })

  test("reports invalid pcore JSON as a diagnostic", async() => {
    const file = copyFixture("valid.pcore2", "data.pcore.json")
    fs.writeFileSync(file.fsPath, "{ \"metadata\": {} }")
    const editor = await vscode.window.showTextDocument(file)
    const diagnostics = await waitFor(() => {
      const found = vscode.languages.getDiagnostics(editor.document.uri).filter(d => d.source === "pcore")
      return found.length > 0 ? found : undefined
    }, "a pcore diagnostic")
    assert.match(diagnostics[0].message, /^Not valid pcore data: /)
  })
})

suite("pcore info", () => {
  const validDataPb = () => decodePcore2(fs.readFileSync(path.join(fixtures, "valid.pcore2")), true)

  test("collects metadata, sections and sensors", () => {
    const info = computePcoreInfo(validDataPb())
    assert.strictEqual(info.timezoneOffsetMin, 300)
    assert.strictEqual(info.pcoreVersion, "2.1.0")
    assert.strictEqual(info.minReaderVersion, undefined, "written before pcore 2.2.0")
    assert.deepStrictEqual(info.device, { name: "deviceName", manufacturer: "deviceManufacturer", id: "A123GBH", firmwareVersion: "1.3.2" })
    assert.strictEqual(info.durationMs, 89)
    assert.deepStrictEqual(info.sections, [
      { start: 1, end: 10, numberOfElements: 10, intervalMs: 1 },
      { start: 20, end: 90, numberOfElements: 8, intervalMs: 10 }
    ])
    assert.deepStrictEqual(info.sensors.map(sensor => [sensor.type, sensor.details, sensor.valuesType, sensor.numberOfValues]), [
      ["Photoplethysmograph", "wavelength 400 nm, channel 0", "int", 18],
      ["Photoplethysmograph", "color RED, channel 0", "int", 18],
      ["Accelerometer", "X_COORDINATE, channel 0", "int", 18],
      ["Accelerometer", "EUCLIDEAN_DIFFERENCES_NORM, channel 0", "double", 18]
    ])
    assert.deepStrictEqual([info.sensors[0].min, info.sensors[0].max, info.sensors[0].mean], [-9, 9, 0])
  })

  test("formats times in the time zone of the recording", () => {
    assert.strictEqual(formatDateTime(1, 300), "1970-01-01 05:00:00.001")
    assert.strictEqual(formatDateTime(0, -90), "1969-12-31 22:30:00.000")
    assert.strictEqual(formatTimezoneOffset(300), "UTC+05:00")
    assert.strictEqual(formatTimezoneOffset(-90), "UTC-01:30")
  })

  test("escapes the texts of the file in the HTML", () => {
    const dataPb = validDataPb()
    dataPb.metadata!.device!.name = "<img src=x onerror=alert(1)>"
    const html = renderInfo(computePcoreInfo(dataPb))
    assert.ok(!html.includes("<img"))
    assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"))
  })

  test("opens the info panel beside the editor", async() => {
    await vscode.window.showTextDocument(PcoreFileSystem.toPcoreUri(copyFixture("valid.pcore2")))
    await vscode.commands.executeCommand("pcoreEditor.showInfo")
    // The panel gets its title after it is created, so the test waits for the final title.
    const tab = await waitFor(() => vscode.window.tabGroups.all.flatMap(group => group.tabs)
      .find(candidate => candidate.input instanceof vscode.TabInputWebview && candidate.input.viewType.endsWith("pcoreEditor.info")
        && candidate.label === "pcore info: valid.pcore2"), "the info panel of valid.pcore2")
    try {
      assert.strictEqual(tab.group.viewColumn, vscode.ViewColumn.Two)
    } finally {
      await vscode.window.tabGroups.close(vscode.window.tabGroups.all.flatMap(group => group.tabs))
    }
  })
})
