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

import { Converter, DataForm, DataPb, PcoreFile } from "@preventicus/pcore"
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
  // Not DataPb.fromBinary: decodePcoreBinary also rejects 64-bit integers outside the safe integer range, which
  // DataPb.fromBinary may silently turn into wrong values. The bytes come from VS Code's file system API, which also
  // reads remote files, so readPcoreBinary (local path only) does not fit.
  return PcoreFile.decodePcoreBinary(binary, { validate })
}

/**
 * Encodes pcore data as the content of a .pcore2 file.
 * @throws {Error} If the data violates a rule for compressing or is of a newer pcore version than the library
 */
export function encodePcore2(dataPb: DataPb): Uint8Array {
  // Not DataPb.toBinary: the writing rule of the pcore specification allows to write only data that the library has
  // compressed itself. encodePcoreBinary decompresses and compresses the data first, so it gets the versions of the
  // library, data of an older version must satisfy the current rules, and data of a newer version is rejected.
  return PcoreFile.encodePcoreBinary(dataPb)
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
