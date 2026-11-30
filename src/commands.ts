import * as vscode from "vscode"
import { basenameOf, extensionOf, messageOf, toggleForm } from "./pcore"
import { PcoreFileSystem } from "./PcoreFileSystem"
import { PcoreLanguageFeatures } from "./PcoreLanguageFeatures"

/**
 * Opens a .pcore2 or .json file as JSON in the text editor, through PcoreFileSystem.
 * If a .pcore2 file is not valid, it shows the reason and offers to open the file without validation; the returned
 * promise does not wait for the user's answer.
 */
export async function openAsJson(fileSystem: PcoreFileSystem, target: vscode.Uri, viewColumn?: vscode.ViewColumn): Promise<void> {
  try {
    await vscode.window.showTextDocument(PcoreFileSystem.toPcoreUri(target), { viewColumn, preview: false })
  } catch (error) {
    const readError = fileSystem.readErrorOf(target)
    const openRaw = "Open without validation"
    const actions = readError?.decodable ? [openRaw] : []
    vscode.window.showErrorMessage(`Cannot open ${basenameOf(target)}: ${readError?.message ?? messageOf(error)}`, ...actions)
      .then(choice => {
        if (choice === openRaw) {
          return vscode.window.showTextDocument(PcoreFileSystem.toPcoreUri(target, "raw"), { viewColumn, preview: false })
        }
      })
      .then(undefined, openError => vscode.window.showErrorMessage(`Cannot open ${basenameOf(target)}: ${messageOf(openError)}`))
  }
}

/**
 * Shows the pcore JSON of the active editor in the other form, compressed or decompressed.
 *
 * A .pcore2 file is always saved compressed, so for an unchanged .pcore2 document this only changes the view: the
 * file is opened again in the other form in place of the current tab, and the document does not become dirty.
 * Otherwise (.json files, which are saved in the form they show, and .pcore2 documents with unsaved changes) the text
 * is converted as a normal edit, which can be undone.
 */
export async function toggleCompression(editor = vscode.window.activeTextEditor): Promise<void> {
  if (!editor || !PcoreLanguageFeatures.applies(editor.document)) {
    vscode.window.showErrorMessage("The active editor does not show pcore JSON.")
    return
  }
  const document = editor.document
  const text = document.getText()
  let json: string
  try {
    // Also validates the text, so that the view of an invalid document is not switched either.
    json = toggleForm(text)
  } catch (error) {
    vscode.window.showErrorMessage(`Cannot toggle compression: ${messageOf(error)}`)
    return
  }
  if (document.uri.scheme === PcoreFileSystem.scheme && extensionOf(document.uri) === ".pcore2" && !document.isDirty) {
    await switchView(editor)
    return
  }
  await editor.edit(builder => builder.replace(new vscode.Range(document.positionAt(0), document.positionAt(text.length)), json))
}

/** Opens the .pcore2 file of an unchanged editor in the other form, in place of the editor's tab. */
async function switchView(editor: vscode.TextEditor): Promise<void> {
  const uri = editor.document.uri
  const view = PcoreFileSystem.viewOf(uri) === "decompressed" ? "compressed" : "decompressed"
  const viewColumn = editor.viewColumn
  try {
    await vscode.window.showTextDocument(PcoreFileSystem.toPcoreUri(PcoreFileSystem.toTargetUri(uri), view), {
      viewColumn,
      preview: findTab(uri, viewColumn)?.isPreview ?? false
    })
  } catch (error) {
    vscode.window.showErrorMessage(`Cannot toggle compression: ${messageOf(error)}`)
    return
  }
  // Tab objects are snapshots that become invalid when the tabs change, so the old tab is looked up again.
  const oldTab = findTab(uri, viewColumn)
  if (oldTab) {
    await vscode.window.tabGroups.close(oldTab)
  }
}

function findTab(uri: vscode.Uri, viewColumn: vscode.ViewColumn | undefined): vscode.Tab | undefined {
  return vscode.window.tabGroups.all
    .find(group => group.viewColumn === viewColumn)?.tabs
    .find(tab => tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === uri.toString())
}
