import { Converter, DataForm, DataPb, Inspector, PcoreFile } from "@preventicus/pcore"
import * as vscode from "vscode"

/**
 * Result of parsing JSON text as pcore data: either the protobuf data or the reason why it is not valid.
 */
export type ParseResult = { dataPb: DataPb, error?: undefined } | { dataPb?: undefined, error: string }

export const supportedExtensions = [".pcore2", ".json"]

/** The lower-case extension of a URI including the dot, e.g. `.pcore2`. */
export function extensionOf(uri: vscode.Uri): string {
  const name = uri.path.slice(uri.path.lastIndexOf("/") + 1)
  const dot = name.lastIndexOf(".")
  return dot < 0 ? "" : name.slice(dot).toLowerCase()
}

export function basenameOf(uri: vscode.Uri): string {
  return uri.path.slice(uri.path.lastIndexOf("/") + 1)
}

/**
 * The message of an error. The library's exceptions carry a readable message, but their class names are
 * mangled in the minified production bundle, so only the message is used.
 */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Decodes the content of a .pcore2 file and validates it unless `validate` is false.
 * @throws {Error} If the content cannot be decoded or, with validation, is not valid pcore data
 */
export function decodePcore2(binary: Uint8Array, validate: boolean): DataPb {
  // PcoreFile.decode is private, but it is the only decoder of the library that rejects 64-bit integers outside
  // the safe integer range; the public readPcoreBinary only reads from a local path. The element access keeps the
  // call type-checked, so a library version without it fails the build.
  const decode = PcoreFile["decode"]
  if (typeof decode !== "function") {
    throw new Error("This version of @preventicus/pcore has no PcoreFile.decode.")
  }
  const dataPb = decode.call(PcoreFile, binary) as DataPb
  if (validate) {
    Inspector.validateCompressed(dataPb)
  }
  return dataPb
}

/**
 * How a .pcore2 file is shown in the editor: as decompressed or compressed JSON, or as raw protobuf JSON without
 * validation, which allows to inspect and repair a file that the validation rejects.
 */
export type Pcore2View = "decompressed" | "compressed" | "raw"

/** Converts the content of a .pcore2 file to the JSON text shown in the editor, see `Pcore2View`. */
export function pcore2ToJson(binary: Uint8Array, view: Pcore2View): string {
  const dataPb = decodePcore2(binary, view !== "raw")
  switch (view) {
      case "decompressed":
        return Converter.convertToJson(dataPb, DataForm.Decompressed, 2)
      case "compressed":
        return Converter.convertToJson(dataPb, DataForm.Compressed, 2)
      case "raw":
        return DataPb.toJsonString(dataPb, { prettySpaces: 2 })
  }
}

/** Parses pcore JSON of either form. */
export function parse(json: string): ParseResult {
  try {
    return { dataPb: Converter.convertFromJson(json) }
  } catch (error) {
    return { error: messageOf(error) }
  }
}

/**
 * Tells whether pcore JSON is in the compressed form. Like the library, it recognizes the compressed form by
 * its timestamps container, under its JSON name or its name in the proto file.
 */
export function isCompressedJson(json: string): boolean {
  const parsed: unknown = JSON.parse(json)
  return typeof parsed === "object" && parsed !== null
    && ("compressedTimestampsContainer" in parsed || "compressed_timestamps_container" in parsed)
}

/**
 * Converts pcore JSON into the other form: compressed into decompressed and vice versa.
 * @throws {Error} If the JSON is not valid pcore data
 */
export function toggleForm(json: string): string {
  const dataPb = Converter.convertFromJson(json)
  const target = isCompressedJson(json) ? DataForm.Decompressed : DataForm.Compressed
  return Converter.convertToJson(dataPb, target, 2)
}
