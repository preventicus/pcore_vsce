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

import * as vscode from "vscode"
import { computeInspectorStats, formatDateTime, formatTimezoneOffset } from "./inspectorStats"
import { parse, ParseResult } from "./pcore"
import { PcoreFileSystem } from "./PcoreFileSystem"

const VALIDATION_DELAY_MS = 300

/**
 * pcore support for JSON text documents: the header statistics as a CodeLens above the first line, which opens the
 * info panel, and validation errors as diagnostics. Applies to .pcore2 files opened through PcoreFileSystem and to
 * *.pcore.json files. The parse results are also available to the info panel, see `resultOf` and `onDidValidate`.
 */
export class PcoreLanguageFeatures implements vscode.CodeLensProvider, vscode.Disposable {
  private readonly diagnostics = vscode.languages.createDiagnosticCollection("pcore")
  private readonly onDidChangeCodeLensesEmitter = new vscode.EventEmitter<void>()
  readonly onDidChangeCodeLenses = this.onDidChangeCodeLensesEmitter.event
  private readonly onDidValidateEmitter = new vscode.EventEmitter<vscode.TextDocument>()
  /** Fires when a document has been validated, i.e. its result has changed. */
  readonly onDidValidate = this.onDidValidateEmitter.event
  private readonly results = new Map<string, ParseResult>()
  private readonly timers = new Map<string, NodeJS.Timeout>()
  private readonly disposables: vscode.Disposable[] = []

  constructor() {
    this.disposables.push(
      this.diagnostics,
      vscode.languages.registerCodeLensProvider([{ scheme: PcoreFileSystem.scheme }, { pattern: "**/*.pcore.json" }], this),
      vscode.workspace.onDidOpenTextDocument(document => this.schedule(document, 0)),
      vscode.workspace.onDidChangeTextDocument(event => this.schedule(event.document, VALIDATION_DELAY_MS)),
      vscode.workspace.onDidCloseTextDocument(document => this.forget(document))
    )
    vscode.workspace.textDocuments.forEach(document => this.schedule(document, 0))
  }

  static applies(document: vscode.TextDocument): boolean {
    return document.uri.scheme === PcoreFileSystem.scheme || document.uri.path.toLowerCase().endsWith(".pcore.json")
  }

  /** The parse result of a document, or `undefined` before its first validation. */
  resultOf(document: vscode.TextDocument): ParseResult | undefined {
    return this.results.get(document.uri.toString())
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    const result = this.results.get(document.uri.toString())
    if (!result) {
      return []
    }
    let title: string
    if (result.dataPb) {
      const stats = computeInspectorStats(result.dataPb)
      const offset = result.dataPb.metadata?.timezoneOffsetMin ?? 0
      title = [
        `Start: ${formatDateTime(stats.firstTimeStamp, offset)}`,
        `End: ${formatDateTime(stats.lastTimeStamp, offset)} (${formatTimezoneOffset(offset)})`,
        `Elements: ${stats.numberOfElements}`,
        `Sections: ${stats.numberOfSections}`,
        `Mean sample rate: ${stats.meanSampleRate} Hz`
      ].join("   ")
    } else {
      title = "Not valid pcore data, see Problems"
    }
    return [new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), { title, command: "pcoreEditor.showInfo", arguments: [document.uri] })]
  }

  // Validation converts the whole document, so it runs only after typing pauses.
  private schedule(document: vscode.TextDocument, delay: number) {
    if (!PcoreLanguageFeatures.applies(document)) {
      return
    }
    const key = document.uri.toString()
    clearTimeout(this.timers.get(key))
    this.timers.set(key, setTimeout(() => this.validate(document), delay))
  }

  private validate(document: vscode.TextDocument) {
    const key = document.uri.toString()
    this.timers.delete(key)
    if (document.isClosed) {
      return
    }
    const result = parse(document.getText())
    this.results.set(key, result)
    if (result.error === undefined) {
      this.diagnostics.delete(document.uri)
    } else {
      // The library reports no position, so the error is shown on the first line.
      const diagnostic = new vscode.Diagnostic(document.lineAt(0).range, `Not valid pcore data: ${result.error}`, vscode.DiagnosticSeverity.Error)
      diagnostic.source = "pcore"
      this.diagnostics.set(document.uri, [diagnostic])
    }
    this.onDidChangeCodeLensesEmitter.fire()
    this.onDidValidateEmitter.fire(document)
  }

  private forget(document: vscode.TextDocument) {
    const key = document.uri.toString()
    clearTimeout(this.timers.get(key))
    this.timers.delete(key)
    this.results.delete(key)
    this.diagnostics.delete(document.uri)
  }

  dispose() {
    this.timers.forEach(timer => clearTimeout(timer))
    this.disposables.forEach(disposable => disposable.dispose())
    this.onDidChangeCodeLensesEmitter.dispose()
    this.onDidValidateEmitter.dispose()
  }
}
