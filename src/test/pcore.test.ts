import * as assert from "assert"
import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import * as vscode from "vscode"
import { Converter } from "@preventicus/pcore"
import { isCompressedJson } from "../pcore"
import { PcoreFileSystem } from "../PcoreFileSystem"

const fixtures = path.join(__dirname, "..", "..", "src", "test", "fixtures")

/** Copies a fixture into a new temporary directory and returns its file URI. */
function copyFixture(name: string, targetName = name): vscode.Uri {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pcore-test-"))
  const target = path.join(directory, targetName)
  fs.copyFileSync(path.join(fixtures, name), target)
  return vscode.Uri.file(target)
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

    const raw = PcoreFileSystem.toPcoreUri(local, { raw: true })
    assert.ok(PcoreFileSystem.isRaw(raw))
    assert.ok(!PcoreFileSystem.isRaw(localPcore))
    assert.strictEqual(PcoreFileSystem.toTargetUri(raw).toString(), local.toString())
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
    assert.strictEqual(await read(uri), changed)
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

    const raw = new TextDecoder().decode(await fileSystem.readFile(PcoreFileSystem.toPcoreUri(file, { raw: true })))
    assert.ok(isCompressedJson(raw))
    fileSystem.dispose()
  })

  test("rejects a file that cannot be decoded", async() => {
    const fileSystem = new PcoreFileSystem()
    const file = copyFixture("truncated.pcore2")
    await assert.rejects(Promise.resolve(fileSystem.readFile(PcoreFileSystem.toPcoreUri(file))), /cannot be decoded/)
    assert.deepStrictEqual(fileSystem.readErrorOf(file)?.decodable, false)
    await assert.rejects(Promise.resolve(fileSystem.readFile(PcoreFileSystem.toPcoreUri(file, { raw: true }))), /cannot be decoded/)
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
      assert.strictEqual(await read(uri.with({ path: "/dir/saved.pcore2" })), json)
    } finally {
      registration.dispose()
    }
  })
})

suite("pcore text editor", () => {
  teardown(() => vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor"))

  test("toggles between decompressed and compressed JSON as an undoable edit", async() => {
    const editor = await vscode.window.showTextDocument(PcoreFileSystem.toPcoreUri(copyFixture("valid.pcore2")))
    const original = editor.document.getText()
    assert.strictEqual(editor.document.languageId, "json")
    assert.ok(!isCompressedJson(original))

    await vscode.commands.executeCommand("pcoreEditor.toggleCompression")
    assert.ok(isCompressedJson(editor.document.getText()))
    assert.ok(editor.document.isDirty)

    await vscode.commands.executeCommand("pcoreEditor.toggleCompression")
    assert.strictEqual(editor.document.getText(), original)

    await vscode.commands.executeCommand("undo")
    assert.ok(isCompressedJson(editor.document.getText()))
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
