import * as vscode from "vscode"
import { computeInspectorStats, formatDateTime } from "./inspectorStats"
import { parse, ParseResult } from "./pcore"
import { PcoreFileSystem } from "./PcoreFileSystem"

const VALIDATION_DELAY_MS = 300

/**
 * pcore support for JSON text documents: the header statistics as a CodeLens above the first line and
 * validation errors as diagnostics. Applies to .pcore2 files opened through PcoreFileSystem and to *.pcore.json files.
 */
export class PcoreLanguageFeatures implements vscode.CodeLensProvider, vscode.Disposable {
  private readonly diagnostics = vscode.languages.createDiagnosticCollection("pcore")
  private readonly onDidChangeCodeLensesEmitter = new vscode.EventEmitter<void>()
  readonly onDidChangeCodeLenses = this.onDidChangeCodeLensesEmitter.event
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

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    const result = this.results.get(document.uri.toString())
    if (!result) {
      return []
    }
    let title: string
    if (result.dataPb) {
      const stats = computeInspectorStats(result.dataPb)
      title = [
        `Start: ${formatDateTime(stats.firstTimeStamp)}`,
        `End: ${formatDateTime(stats.lastTimeStamp)}`,
        `Elements: ${stats.numberOfElements}`,
        `Sections: ${stats.numberOfSections}`,
        `Mean sample rate: ${stats.meanSampleRate} Hz`
      ].join("   ")
    } else {
      title = "Not valid pcore data, see Problems"
    }
    return [new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), { title, command: "" })]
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
  }
}
