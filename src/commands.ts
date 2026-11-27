import * as vscode from "vscode"
import { basenameOf, messageOf, toggleForm } from "./pcore"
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
          return vscode.window.showTextDocument(PcoreFileSystem.toPcoreUri(target, { raw: true }), { viewColumn, preview: false })
        }
      })
      .then(undefined, openError => vscode.window.showErrorMessage(`Cannot open ${basenameOf(target)}: ${messageOf(openError)}`))
  }
}

/**
 * Converts the pcore JSON of the active editor into the other form, compressed or decompressed.
 * It is a normal edit: it can be undone and saving a .json file writes the new form.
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
    json = toggleForm(text)
  } catch (error) {
    vscode.window.showErrorMessage(`Cannot toggle compression: ${messageOf(error)}`)
    return
  }
  await editor.edit(builder => builder.replace(new vscode.Range(document.positionAt(0), document.positionAt(text.length)), json))
}
