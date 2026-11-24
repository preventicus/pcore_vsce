import { Converter, DataForm, DataPb, Inspector, PcoreFile } from "@preventicus/pcore"
import * as vscode from "vscode"

/**
 * Result of parsing the editor content as pcore JSON: either the protobuf data or the reason why it is not valid.
 */
export type ParseResult = { dataPb: DataPb, error?: undefined } | { dataPb?: undefined, error: string }

export class PCoreDocument implements vscode.CustomDocument {
  static readonly allowedExtensions = [".pcore2", ".json"]

  private _uri: vscode.Uri
  private _json: string = ""
  private _parsed?: { json: string, result: ParseResult }
  /** The JSON form currently shown in the editor. */
  form: DataForm = DataForm.Decompressed

  private constructor(uri: vscode.Uri) {
    this._uri = uri
  }

  /**
   * Opens a document. A .pcore2 file is decoded, validated and shown as decompressed JSON.
   * With `validate: false` a .pcore2 file is only decoded and shown as compressed protobuf JSON,
   * which allows to inspect and repair a file that the validation rejects.
   */
  static async create(uri: vscode.Uri, options: { validate?: boolean } = {}): Promise<PCoreDocument> {
    const document = new PCoreDocument(uri)
    const validate = options.validate ?? true
    document.json = await PCoreDocument.load(uri, validate)
    if (!validate) {
      document.form = DataForm.Compressed
    }
    return document
  }

  /**
   * Reads a file and returns the JSON text to show in the editor.
   * @throws {Error} If the extension is not supported or the .pcore2 file is not valid pcore data
   */
  static async load(uri: vscode.Uri, validate: boolean = true): Promise<string> {
    const ext = PCoreDocument.extensionOf(uri)
    if (!PCoreDocument.allowedExtensions.includes(ext)) {
      throw new Error(`Cannot open a ${ext} file. Only .pcore2 and .json files are supported.`)
    }

    const binary = await vscode.workspace.fs.readFile(uri)
    if (ext === ".json") {
      // A JSON file is shown as it is, even if it is not valid pcore JSON.
      return new TextDecoder().decode(binary)
    }

    try {
      const dataPb = PCoreDocument.decodePcore2(uri, binary, validate)
      return validate
        ? Converter.convertToJson(dataPb, DataForm.Decompressed, 2)
        : DataPb.toJsonString(dataPb, { prettySpaces: 2 })
    } catch (error) {
      throw new Error(`The pcore2 file is not valid: ${PCoreDocument.messageOf(error)}`)
    }
  }

  /**
   * Decodes the content of a .pcore2 file.
   * Local files are read by the library itself, which also rejects 64-bit integers that are not safe JavaScript
   * integers. The library has no public API to decode bytes this way, so files of other file systems
   * (e.g. remote) are decoded directly and only validated afterwards.
   */
  private static decodePcore2(uri: vscode.Uri, binary: Uint8Array, validate: boolean): DataPb {
    if (uri.scheme === "file") {
      return PcoreFile.readPcoreBinary(uri.fsPath, { validate })
    }
    const dataPb = DataPb.fromBinary(binary)
    if (validate) {
      Inspector.validateCompressed(dataPb)
    }
    return dataPb
  }

  static extensionOf(uri: vscode.Uri): string {
    return uri.path.slice(uri.path.lastIndexOf(".")).toLowerCase()
  }

  static messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
  }

  get json(): string {
    return this._json
  }

  set json(json: string) {
    this._json = json
  }

  /**
   * Parses the current JSON. The result is cached until the JSON changes, because the library validates
   * the whole data on every conversion.
   */
  parse(): ParseResult {
    if (this._parsed?.json !== this._json) {
      let result: ParseResult
      try {
        result = { dataPb: Converter.convertFromJson(this._json) }
      } catch (error) {
        result = { error: PCoreDocument.messageOf(error) }
      }
      this._parsed = { json: this._json, result }
    }
    return this._parsed.result
  }

  get dataPb(): DataPb | undefined {
    return this.parse().dataPb
  }

  get uri(): vscode.Uri {
    return this._uri
  }

  set uri(uri: vscode.Uri) {
    this._uri = uri
  }

  get extension(): string {
    return PCoreDocument.extensionOf(this.uri)
  }

  dispose(): void {}
}
