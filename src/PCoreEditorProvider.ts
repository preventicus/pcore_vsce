import * as vscode from "vscode"
import { Converter, DataForm, DataPb, Inspector } from "@preventicus/pcore"
import { PCoreDocument } from "./PCoreDocument"

export class PCoreEditorProvider implements vscode.CustomEditorProvider<PCoreDocument> {
  public static readonly viewType = "pcoreEditor.editor"
  private readonly _onDidChangeCustomDocument = new vscode.EventEmitter<vscode.CustomDocumentEditEvent<PCoreDocument>>()
  private readonly panels = new Map<PCoreDocument, vscode.WebviewPanel>()
  private activeDocument?: PCoreDocument

  readonly onDidChangeCustomDocument = this._onDidChangeCustomDocument.event

  constructor(private readonly context: vscode.ExtensionContext) {}

  async openCustomDocument(uri: vscode.Uri, _openContext: { backupId?: string }, _token: vscode.CancellationToken): Promise<PCoreDocument> {
    try {
      return await PCoreDocument.create(uri)
    } catch (error) {
      if (PCoreDocument.extensionOf(uri) !== ".pcore2") {
        vscode.window.showErrorMessage(PCoreDocument.messageOf(error))
        throw error
      }
      // Offer to show the protobuf data without validation to inspect or repair it,
      // but only if the file can be decoded at all.
      let rawDocument: PCoreDocument
      try {
        rawDocument = await PCoreDocument.create(uri, { validate: false })
      } catch {
        vscode.window.showErrorMessage(PCoreDocument.messageOf(error))
        throw error
      }
      const openRaw = "Open without validation"
      const choice = await vscode.window.showErrorMessage(
        PCoreDocument.messageOf(error),
        { modal: true, detail: "The file can be opened without validation. It is then shown as compressed protobuf JSON." },
        openRaw
      )
      if (choice !== openRaw) {
        throw error
      }
      return rawDocument
    }
  }

  async resolveCustomEditor(document: PCoreDocument, webviewPanel: vscode.WebviewPanel, _: vscode.CancellationToken): Promise<void> {
    this.panels.set(document, webviewPanel)
    this.activeDocument = document

    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, "dist", "monaco")]
    }
    // The content is not part of the HTML but sent as a message, so that the HTML stays the same and
    // VS Code does not reload the webview, and so that the JSON needs no escaping.
    webviewPanel.webview.html = this.getHtml(webviewPanel.webview)

    webviewPanel.onDidChangeViewState(event => {
      if (event.webviewPanel.active) {
        this.activeDocument = document
      }
    })
    webviewPanel.onDidDispose(() => {
      this.panels.delete(document)
      if (this.activeDocument === document) {
        this.activeDocument = undefined
      }
    })

    webviewPanel.webview.onDidReceiveMessage(message => {
      if (message.type === "update") {
        document.json = message.text
        this.sendInspectorDataToWebview(document)
        this.fireEdit(document, "JSON updated")
      }
      else if (message.type === "editorWebviewReady") {
        // Also sent when a hidden editor becomes visible again and its webview was recreated.
        this.sendContentToWebview(document)
      }
    })
  }

  async saveCustomDocument(document: PCoreDocument): Promise<void> {
    const ext = document.extension
    if (ext === ".json") {
      await this.saveAsJson(document)
    }
    if (ext === ".pcore2") {
      await this.saveAsPcore(document)
    }
  }

  async saveCustomDocumentAs(document: PCoreDocument, uri: vscode.Uri): Promise<void> {
    const targetExt = PCoreDocument.extensionOf(uri)

    if (!PCoreDocument.allowedExtensions.includes(targetExt)) {
      // VS Code reports a thrown error itself ("Failed to save ...")
      throw new Error("Saving is only allowed as .pcore2 or .json files.")
    }

    if (targetExt === ".json") {
      await this.saveAsJson(document, uri)
    }
    if (targetExt === ".pcore2") {
      await this.saveAsPcore(document, uri)
    }
  }

  async revertCustomDocument(document: PCoreDocument): Promise<void> {
    try {
      document.json = await PCoreDocument.load(document.uri)
      document.form = DataForm.Decompressed
      this.sendContentToWebview(document)
      vscode.window.showInformationMessage("Changes reverted to file content.")
    } catch (error) {
      vscode.window.showErrorMessage(`Failed to revert document: ${PCoreDocument.messageOf(error)}`)
    }
  }

  async backupCustomDocument(document: PCoreDocument, documentcontext: vscode.CustomDocumentBackupContext): Promise<vscode.CustomDocumentBackup> {
    await this.saveAsJson(document, documentcontext.destination, true)
    return {
      id: documentcontext.destination.toString(),
      delete: async() => { await vscode.workspace.fs.delete(documentcontext.destination) }
    }
  }

  toggleCompressionView(): void {
    const document = this.activeDocument
    if (!document) {
      vscode.window.showErrorMessage("No pcore editor is active.")
      return
    }

    const parsed = document.parse()
    if (!parsed.dataPb) {
      vscode.window.showErrorMessage(`Cannot toggle the view, the content is not valid pcore data: ${parsed.error}`)
      return
    }

    const targetForm = document.form === DataForm.Compressed ? DataForm.Decompressed : DataForm.Compressed
    let json: string
    try {
      json = Converter.convertToJson(parsed.dataPb, targetForm, 2)
    } catch (error) {
      vscode.window.showErrorMessage(`Cannot toggle the view: ${PCoreDocument.messageOf(error)}`)
      return
    }
    document.form = targetForm
    document.json = json
    this.sendContentToWebview(document)
    // The content changed: saving a .json file writes the other form
    this.fireEdit(document, "View toggled")
  }

  private fireEdit(document: PCoreDocument, label: string) {
    this._onDidChangeCustomDocument.fire({
      document,
      undo: () => {},
      redo: () => {},
      label
    })
  }

  // Errors are thrown and not shown here: VS Code reports a failed save itself ("Failed to save ...").
  private async saveAsJson(document: PCoreDocument, uri: vscode.Uri = document.uri, isBackup: boolean = false): Promise<void> {
    await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(document.json))
    if (isBackup) {
      return
    }
    if (document.uri !== uri) {
      document.uri = uri
    }
    vscode.window.showInformationMessage("File was saved successfully as JSON.")
  }

  private async saveAsPcore(document: PCoreDocument, uri: vscode.Uri = document.uri): Promise<void> {
    let dataPb: DataPb
    try {
      dataPb = Converter.convertFromJson(document.json)
    } catch (error) {
      throw new Error(`The content is not valid pcore data: ${PCoreDocument.messageOf(error)}`)
    }
    await vscode.workspace.fs.writeFile(uri, DataPb.toBinary(dataPb))
    if (document.uri !== uri) {
      document.uri = uri
    }
    vscode.window.showInformationMessage("File was saved successfully as pcore2.")
  }

  private sendContentToWebview(document: PCoreDocument) {
    this.panels.get(document)?.webview.postMessage({ command: "setContent", text: document.json })
    this.sendInspectorDataToWebview(document)
  }

  private sendInspectorDataToWebview(document: PCoreDocument) {
    const panel = this.panels.get(document)
    if (!panel) {
      return
    }

    const parsed = document.parse()
    const dataPb = parsed.dataPb
    if (dataPb === undefined) {
      panel.webview.postMessage({
        command: "updateInspectorData",
        data: null,
        error: parsed.error
      })
      return
    }

    const firstTimeStamp = Inspector.getFirstUnixTimestamp(dataPb)
    const lastTimeStamp = Inspector.getLastUnixTimestamp(dataPb)
    const numberOfElements = Inspector.getNumberOfElements(dataPb)
    const numberOfSections = Inspector.getNumberOfSections(dataPb)

    let meanSampleRate = 0
    const timeDiffMs = lastTimeStamp - firstTimeStamp
    if (timeDiffMs > 0) {
      meanSampleRate = numberOfElements / (timeDiffMs / 1000)
    }

    panel.webview.postMessage({ command: "updateInspectorData", data: {
      firstTimeStamp: firstTimeStamp,
      lastTimeStamp: lastTimeStamp,
      numberOfElements: numberOfElements,
      numberOfSections: numberOfSections,
      meanSampleRate: meanSampleRate.toFixed(2)
    } })
  }

  /**
   * Returns the webview page. Monaco is loaded from dist/monaco (copied there by esbuild.js) and follows the
   * VS Code color theme and editor font.
   */
  private getHtml(webview: vscode.Webview): string {
    const monacoBase = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "dist", "monaco")).toString()
    const nonce = crypto.randomUUID().replace(/-/g, "")
    const csp = [
      "default-src 'none'",
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `font-src ${webview.cspSource}`,
      `img-src ${webview.cspSource} data:`,
      `script-src 'nonce-${nonce}' ${webview.cspSource}`,
      `connect-src ${webview.cspSource}`,
      "worker-src blob:"
    ].join("; ")
    return `
      <html>
      <head>
        <meta http-equiv="Content-Security-Policy" content="${csp}">
        <style>
          html, body, #editor-container {
            margin: 0;
            padding: 0;
            height: 100%;
            width: 100%;
            overflow: hidden;
          }

          .monaco-editor .my-overlay-widget {
            position: absolute;
            top: 0;
            left: 0;
            right: 0;
            height: 30px;
            background-color: var(--vscode-editorGroupHeader-tabsBackground);
            color: var(--vscode-foreground);
            display: flex;
            align-items: center;
            padding: 0 10px;
            font-family: var(--vscode-font-family);
            font-size: 13px;
            border-bottom: 1px solid var(--vscode-editorGroup-border);
            z-index: 10;
          }

          .monaco-editor .my-overlay-widget span {
              margin-right: 15px;
              white-space: nowrap;
              flex-shrink: 0;
              font-size: 11px;
          }

          .monaco-editor .my-overlay-widget span.error {
              flex-shrink: 1;
              min-width: 0;
              overflow: hidden;
              text-overflow: ellipsis;
          }
        </style>
        <script nonce="${nonce}">
          const monacoBase = ${JSON.stringify(monacoBase)};
          // A worker cannot load scripts from the webview resource URLs (importScripts fails), so the worker
          // scripts are fetched here and the worker is started from a blob that contains them. The JSON worker
          // module is defined in the same blob, so the worker does not need to load it.
          const workerUrl = Promise.all(['vs/base/worker/workerMain.js', 'vs/language/json/jsonWorker.js'].map(
            path => fetch(monacoBase + '/' + path).then(response => {
              if (!response.ok) {
                throw new Error(path + ': ' + response.status);
              }
              return response.text();
            })
          )).then(scripts => {
            const source = 'self.MonacoEnvironment = { baseUrl: ' + JSON.stringify(monacoBase + '/') + ' };\\n'
              + scripts.join('\\n');
            return URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
          }).catch(error => {
            // Monaco then runs the worker code in the main thread
            console.error('Cannot load the Monaco worker scripts', error);
            return undefined;
          });
          // Set before the editor is created
          let monacoWorkerUrl;
          window.MonacoEnvironment = {
            getWorkerUrl: function() {
              return monacoWorkerUrl;
            }
          };
        </script>
        <script nonce="${nonce}" src="${monacoBase}/vs/loader.js"></script>
      </head>
      <body>
        <div id="editor-container"></div>

        <script nonce="${nonce}">
          const vscode = acquireVsCodeApi();
          let editor;
          let infoWidget;
          // Content that arrives before Monaco is loaded
          let pendingContent;
          // Suppresses the update message while the content is set by the extension
          let applyingContent = false;

          function setContent(text) {
            if (!editor) {
              pendingContent = text;
              return;
            }
            applyingContent = true;
            editor.setValue(text);
            applyingContent = false;
          }

          // Builds a Monaco theme from the colors of the current VS Code theme.
          // VS Code marks the theme kind with a class on the body and sets its colors as CSS variables.
          function defineVsCodeTheme() {
            const classes = document.body.classList;
            const base = classes.contains('vscode-high-contrast-light') ? 'hc-light'
              : classes.contains('vscode-high-contrast') ? 'hc-black'
              : classes.contains('vscode-light') ? 'vs'
              : 'vs-dark';
            const style = getComputedStyle(document.documentElement);
            const colors = {};
            const colorVariables = {
              'editor.background': '--vscode-editor-background',
              'editor.foreground': '--vscode-editor-foreground',
              'editorLineNumber.foreground': '--vscode-editorLineNumber-foreground',
              'editor.lineHighlightBackground': '--vscode-editor-lineHighlightBackground',
              'editor.selectionBackground': '--vscode-editor-selectionBackground'
            };
            for (const [key, variable] of Object.entries(colorVariables)) {
              const value = style.getPropertyValue(variable).trim();
              // Monaco only accepts hex colors
              if (value.startsWith('#')) {
                colors[key] = value;
              }
            }
            monaco.editor.defineTheme('vscode', { base, inherit: true, rules: [], colors });
          }

          require.config({ paths: { 'vs': monacoBase + '/vs' }});
          require(['vs/editor/editor.main'], async function() {
            monacoWorkerUrl = await workerUrl;
            defineVsCodeTheme();
            const style = getComputedStyle(document.documentElement);
            const fontSize = parseInt(style.getPropertyValue('--vscode-editor-font-size'), 10);
            editor = monaco.editor.create(document.getElementById('editor-container'), {
              value: '',
              language: 'json',
              theme: 'vscode',
              fontFamily: style.getPropertyValue('--vscode-editor-font-family').trim() || undefined,
              fontSize: Number.isNaN(fontSize) ? undefined : fontSize,
              automaticLayout: true,
              padding: { top: 30 }
            });

            // Follow theme changes while the editor is open
            new MutationObserver(() => {
              defineVsCodeTheme();
              monaco.editor.setTheme('vscode');
            }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

            const widgetDomNode = document.createElement('div');
            widgetDomNode.className = 'my-overlay-widget';
            widgetDomNode.innerHTML = \`
                <span id="firstTimestamp">First TS: N/A</span>
                <span id="lastTimestamp">Last TS: N/A</span>
                <span id="numberOfElements">Elements: N/A</span>
                <span id="numberOfSections">Sections: N/A</span>
                <span id="meanSampleRate">Sample Rate: N/A Hz</span>
            \`;

            infoWidget = {
              getId: function() { return 'my.pcore.inspector.widget'; },
              getDomNode: function() { return widgetDomNode; },
              getPosition: function() {
                return {
                  preference: monaco.editor.OverlayWidgetPositionPreference.TOP_RIGHT_CORNER
                };
              }
            };

            editor.addOverlayWidget(infoWidget);

            if (pendingContent !== undefined) {
              setContent(pendingContent);
              pendingContent = undefined;
            }

            editor.onDidChangeModelContent(() => {
              if (applyingContent) {
                return;
              }
              const text = editor.getValue();
              vscode.postMessage({ type: 'update', text });
            });

            vscode.postMessage({ type: 'editorWebviewReady' });
          });

          window.addEventListener('message', event => {
            const message = event.data;
            if (message.command === 'setContent') {
              setContent(message.text);
            }
            else if (message.command === 'updateInspectorData') {
              const data = message.data;
              if (!data) {
                const errorText = message.error ? 'Not valid pcore data: ' + message.error : 'Not valid pcore data';
                document.getElementById('firstTimestamp').textContent = errorText;
                document.getElementById('firstTimestamp').title = errorText;
                document.getElementById('firstTimestamp').classList.add('error');
                document.getElementById('lastTimestamp').textContent = '';
                document.getElementById('numberOfElements').textContent = '';
                document.getElementById('numberOfSections').textContent = '';
                document.getElementById('meanSampleRate').textContent = '';
                return;
              }

              const formatDateTime = (unixMs) => {
                const date = new Date(unixMs);
                const pad = n => n.toString().padStart(2, '0');
                const padMs = ms => ms.toString().padStart(3, '0');
                return \`\${date.getFullYear()}-\${pad(date.getMonth() + 1)}-\${pad(date.getDate())} \`
                    + \`\${pad(date.getHours())}:\${pad(date.getMinutes())}:\${pad(date.getSeconds())}.\${padMs(date.getMilliseconds())}\`;
              };

              document.getElementById('firstTimestamp').title = '';
              document.getElementById('firstTimestamp').classList.remove('error');
              document.getElementById('firstTimestamp').textContent =
                \`Start Date: \${formatDateTime(data.firstTimeStamp)}\`;
              document.getElementById('lastTimestamp').textContent =
                \`End Date: \${formatDateTime(data.lastTimeStamp)}\`;
              document.getElementById('numberOfElements').textContent =
                \`Elements: \${data.numberOfElements}\`;
              document.getElementById('numberOfSections').textContent =
                \`Sections: \${data.numberOfSections}\`;
              document.getElementById('meanSampleRate').textContent =
                \`Mean Sample Rate: \${data.meanSampleRate} Hz\`;
            }
          });
        </script>
      </body>
    </html>
    `
  }
}