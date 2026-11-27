import * as vscode from "vscode"
import { openAsJson, toggleCompression } from "./commands"
import { PcoreFileSystem } from "./PcoreFileSystem"
import { PcoreInfoPanel } from "./PcoreInfoPanel"
import { PcoreLanguageFeatures } from "./PcoreLanguageFeatures"
import { PcoreRedirectEditorProvider } from "./PcoreRedirectEditorProvider"

export function activate(context: vscode.ExtensionContext) {
  const fileSystem = new PcoreFileSystem()
  const languageFeatures = new PcoreLanguageFeatures()
  const infoPanel = new PcoreInfoPanel(languageFeatures, context.extensionUri)

  context.subscriptions.push(
    fileSystem,
    vscode.workspace.registerFileSystemProvider(PcoreFileSystem.scheme, fileSystem),
    vscode.window.registerCustomEditorProvider(PcoreRedirectEditorProvider.viewType, new PcoreRedirectEditorProvider(fileSystem)),
    languageFeatures,
    infoPanel,
    // VS Code shows the welcome content of a view only if the view has a data provider and no items.
    vscode.window.registerTreeDataProvider<vscode.TreeItem>("pcoreExplorer", { getTreeItem: item => item, getChildren: () => [] }),

    // Button of the welcome view
    vscode.commands.registerCommand("pcoreEditor.openPcoreFile", async() => {
      const files = await vscode.window.showOpenDialog({
        filters: { "pcore2 and pcore json files": ["pcore2", "json"] },
        canSelectMany: false
      })
      if (files?.[0]) {
        await openAsJson(fileSystem, files[0])
      }
    }),
    // Button in the editor title bar
    vscode.commands.registerCommand("pcoreEditor.toggleCompression", () => toggleCompression()),
    // Button in the editor title bar and the CodeLens above the JSON, which passes its document
    vscode.commands.registerCommand("pcoreEditor.showInfo", (uri?: vscode.Uri) => {
      const document = uri
        ? vscode.workspace.textDocuments.find(candidate => candidate.uri.toString() === uri.toString())
        : vscode.window.activeTextEditor?.document
      infoPanel.show(document && PcoreLanguageFeatures.applies(document) ? document : undefined)
    }),
    // Explorer context menu
    vscode.commands.registerCommand("pcoreEditor.contextOpenPcore", (uri: vscode.Uri) => openAsJson(fileSystem, uri))
  )
}

export function deactivate() {}
