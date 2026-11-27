import * as vscode from "vscode"
import { openAsJson } from "./commands"
import { PcoreFileSystem } from "./PcoreFileSystem"

/**
 * Default editor for .pcore2 files: it opens the file as a JSON text document (see PcoreFileSystem) in the
 * same editor group and closes itself. This makes a double click on a .pcore2 file open the normal text editor.
 */
export class PcoreRedirectEditorProvider implements vscode.CustomReadonlyEditorProvider {
  static readonly viewType = "pcoreEditor.textRedirect"

  constructor(private readonly fileSystem: PcoreFileSystem) {}

  openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    return { uri, dispose: () => {} }
  }

  async resolveCustomEditor(document: vscode.CustomDocument, webviewPanel: vscode.WebviewPanel): Promise<void> {
    // The panel is closed only after the text editor is open, so that the editor group stays.
    await openAsJson(this.fileSystem, document.uri, webviewPanel.viewColumn)
    webviewPanel.dispose()
  }
}
