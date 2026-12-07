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
import { formatDateTime, formatTimezoneOffset } from "./inspectorStats"
import { basenameOf, ParseResult } from "./pcore"
import { computePcoreInfo, PcoreInfo } from "./pcoreInfo"
import { PcoreLanguageFeatures } from "./PcoreLanguageFeatures"

/** The sections table is cut off after this many rows, so that a file with many gaps does not slow down the panel. */
const MAX_SECTION_ROWS = 1000

/**
 * The info panel: a webview beside the editor, like the Markdown preview, that shows the metadata, sensors and
 * sections of the active pcore document. It follows the active editor while that shows pcore JSON, and keeps the
 * last pcore document while another editor or the panel itself is active. It is updated with the validation results
 * of `PcoreLanguageFeatures`, i.e. after typing pauses, and only rendered while it is visible.
 */
export class PcoreInfoPanel implements vscode.WebviewPanelSerializer, vscode.Disposable {
  static readonly viewType = "pcoreEditor.info"

  private panel: vscode.WebviewPanel | undefined
  private document: vscode.TextDocument | undefined
  /** Whether the document changed while the panel was hidden. */
  private stale = false
  /** The info of the last rendered parse result; results are replaced on every validation. */
  private cache: { result: ParseResult, info: PcoreInfo } | undefined
  private readonly disposables: vscode.Disposable[] = []

  constructor(private readonly features: PcoreLanguageFeatures, private readonly extensionUri: vscode.Uri) {
    this.disposables.push(
      vscode.window.registerWebviewPanelSerializer(PcoreInfoPanel.viewType, this),
      vscode.window.onDidChangeActiveTextEditor(editor => {
        if (editor && PcoreLanguageFeatures.applies(editor.document) && editor.document !== this.document) {
          this.setDocument(editor.document)
        }
      }),
      features.onDidValidate(document => {
        if (document === this.document) {
          this.update()
        }
      }),
      vscode.workspace.onDidCloseTextDocument(document => {
        if (document === this.document) {
          this.setDocument(undefined)
        }
      })
    )
  }

  /** Opens the panel beside the editor, or reveals it, and shows a document. */
  show(document: vscode.TextDocument | undefined) {
    if (this.panel) {
      this.panel.reveal(undefined, true)
    } else {
      this.attach(vscode.window.createWebviewPanel(PcoreInfoPanel.viewType, "pcore info",
        { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { localResourceRoots: [] }))
    }
    this.setDocument(document)
  }

  /** Restores the panel after VS Code restarts; it then shows the active pcore document. */
  async deserializeWebviewPanel(panel: vscode.WebviewPanel): Promise<void> {
    panel.webview.options = { localResourceRoots: [] }
    this.attach(panel)
    const document = vscode.window.activeTextEditor?.document
    this.setDocument(document && PcoreLanguageFeatures.applies(document) ? document : undefined)
  }

  private attach(panel: vscode.WebviewPanel) {
    this.panel?.dispose()
    this.panel = panel
    panel.iconPath = {
      light: vscode.Uri.joinPath(this.extensionUri, "media", "show-info-light.svg"),
      dark: vscode.Uri.joinPath(this.extensionUri, "media", "show-info-dark.svg")
    }
    panel.onDidDispose(() => {
      if (this.panel === panel) {
        this.panel = undefined
      }
    })
    panel.onDidChangeViewState(() => {
      if (panel.visible && this.stale) {
        this.update()
      }
    })
  }

  private setDocument(document: vscode.TextDocument | undefined) {
    this.document = document
    this.update()
  }

  private update() {
    const panel = this.panel
    if (!panel) {
      return
    }
    if (!panel.visible) {
      this.stale = true
      return
    }
    this.stale = false
    const document = this.document
    panel.title = document ? `pcore info: ${basenameOf(document.uri)}` : "pcore info"
    panel.webview.html = renderPage(document ? this.renderDocument(document) : message("Open a pcore file to see its information."))
  }

  private renderDocument(document: vscode.TextDocument): string {
    const result = this.features.resultOf(document)
    if (!result) {
      return message("Reading the pcore data …")
    }
    if (!result.dataPb) {
      return heading(basenameOf(document.uri)) + message(`Not valid pcore data: ${result.error}`, "error")
    }
    if (this.cache?.result !== result) {
      this.cache = { result, info: computePcoreInfo(result.dataPb) }
    }
    return heading(basenameOf(document.uri)) + renderInfo(this.cache.info)
  }

  dispose() {
    this.panel?.dispose()
    this.disposables.forEach(disposable => disposable.dispose())
  }
}

/** Renders the info as HTML. Exported for the tests. */
export function renderInfo(info: PcoreInfo): string {
  const time = (unixMs: number) => formatDateTime(unixMs, info.timezoneOffsetMin)
  const overview = keyValueTable([
    ["Start", time(info.firstTimeStamp)],
    ["End", time(info.lastTimeStamp)],
    ["Duration", formatDuration(info.durationMs)],
    ["Time zone", formatTimezoneOffset(info.timezoneOffsetMin)],
    ["Elements", String(info.numberOfElements)],
    ["Sections", String(info.numberOfSections)],
    ["Mean sample rate", `${info.meanSampleRate} Hz`]
  ])

  const device = info.device
  const metadata = info.pcoreVersion === undefined && info.minReaderVersion === undefined && !device
    ? message("No metadata.")
    : keyValueTable([
      ["pcore version", info.pcoreVersion ?? "–"],
      ["Minimum reader version", info.minReaderVersion ?? "–"],
      ["Device name", device?.name || "–"],
      ["Manufacturer", device?.manufacturer || "–"],
      ["Device ID", device?.id || "–"],
      ["Firmware version", device?.firmwareVersion ?? "–"]
    ])

  const sensors = table(
    ["#", "Sensor", "Values", "Count", "Min", "Max", "Mean"],
    info.sensors.map((sensor, i) => [
      String(i + 1),
      // Type and details in one cell, so that the table fits beside the editor
      `${escapeHtml(sensor.type)}<div class="details">${escapeHtml(sensor.details)}</div>`,
      sensor.valuesType, String(sensor.numberOfValues),
      formatNumber(sensor.min), formatNumber(sensor.max), formatNumber(sensor.mean)
    ].map((cell, column) => column === 1 ? cell : escapeHtml(cell))),
    [0, 3, 4, 5, 6]
  )

  const sectionRows = info.sections.slice(0, MAX_SECTION_ROWS).map((section, i) => [
    String(i + 1), time(section.start), time(section.end), formatDuration(section.end - section.start),
    String(section.numberOfElements), `${section.intervalMs} ms`,
    section.intervalMs > 0 ? `${(1000 / section.intervalMs).toFixed(2)} Hz` : "–"
  ].map(escapeHtml))
  const cutOff = info.sections.length > MAX_SECTION_ROWS
    ? message(`Only the first ${MAX_SECTION_ROWS} of ${info.sections.length} sections are shown.`)
    : ""
  const sections = table(["#", "Start", "End", "Duration", "Elements", "Interval", "Sample rate"], sectionRows, [0, 3, 4, 5, 6]) + cutOff

  return section("Overview", overview)
    + section("Metadata", metadata)
    + section(`Sensors (${info.sensors.length})`, sensors)
    + section(`Sections (${info.sections.length})`, sections)
}

function renderPage(body: string): string {
  // No scripts and no external resources; inline styles only.
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
  body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); padding: 0 16px 16px; }
  h1 { font-size: 1.3em; font-weight: 600; margin: 16px 0 4px; word-break: break-all; }
  h2 { font-size: 1.05em; font-weight: 600; margin: 20px 0 6px; padding-bottom: 4px; border-bottom: 1px solid var(--vscode-panel-border, var(--vscode-widget-border, transparent)); }
  table { border-collapse: collapse; }
  th, td { padding: 3px 12px 3px 0; text-align: left; vertical-align: top; }
  th, td.number { white-space: nowrap; }
  .details { color: var(--vscode-descriptionForeground); font-size: 0.9em; }
  th { font-weight: 600; color: var(--vscode-descriptionForeground); }
  td.number, th.number { text-align: right; font-variant-numeric: tabular-nums; }
  tbody tr:hover { background: var(--vscode-list-hoverBackground); }
  .key { color: var(--vscode-descriptionForeground); }
  .message { color: var(--vscode-descriptionForeground); margin: 8px 0; }
  .error { color: var(--vscode-errorForeground); white-space: pre-wrap; }
</style>
</head>
<body>
${body}
</body>
</html>`
}

function heading(text: string): string {
  return `<h1>${escapeHtml(text)}</h1>`
}

function section(title: string, content: string): string {
  return `<h2>${escapeHtml(title)}</h2>${content}`
}

function message(text: string, kind: "message" | "error" = "message"): string {
  return `<p class="message ${kind}">${escapeHtml(text)}</p>`
}

function keyValueTable(rows: [string, string][]): string {
  const body = rows.map(([key, value]) => `<tr><td class="key">${escapeHtml(key)}</td><td>${escapeHtml(value)}</td></tr>`).join("")
  return `<table><tbody>${body}</tbody></table>`
}

/**
 * A table with a header row; the columns in `numberColumns` are right-aligned and do not wrap.
 * The cells of `rows` are HTML, i.e. already escaped.
 */
function table(headers: string[], rows: string[][], numberColumns: number[]): string {
  const cell = (tag: "th" | "td", html: string, column: number) =>
    `<${tag}${numberColumns.includes(column) ? " class=\"number\"" : ""}>${html}</${tag}>`
  const head = `<tr>${headers.map((header, column) => cell("th", escapeHtml(header), column)).join("")}</tr>`
  const body = rows.map(row => `<tr>${row.map((html, column) => cell("td", html, column)).join("")}</tr>`).join("")
  return `<table><thead>${head}</thead><tbody>${body}</tbody></table>`
}

/** Formats a duration in milliseconds as `h:mm:ss.SSS`, with days if needed. */
export function formatDuration(ms: number): string {
  const pad = (n: number, length = 2) => n.toString().padStart(length, "0")
  const days = Math.floor(ms / 86_400_000)
  const hours = Math.floor(ms / 3_600_000) % 24
  const minutes = Math.floor(ms / 60_000) % 60
  const seconds = Math.floor(ms / 1000) % 60
  const time = `${hours}:${pad(minutes)}:${pad(seconds)}.${pad(ms % 1000, 3)}`
  return days > 0 ? `${days} d ${time}` : time
}

function formatNumber(value: number | undefined): string {
  if (value === undefined) {
    return "–"
  }
  return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(6)))
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
}
