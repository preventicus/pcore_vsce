import * as vscode from "vscode"
import { openAsJson, toggleCompression } from "./commands"
import { PcoreFileSystem } from "./PcoreFileSystem"
import { PcoreLanguageFeatures } from "./PcoreLanguageFeatures"
import { PcoreRedirectEditorProvider } from "./PcoreRedirectEditorProvider"

export function activate(context: vscode.ExtensionContext) {
  const fileSystem = new PcoreFileSystem()

  context.subscriptions.push(
    fileSystem,
    vscode.workspace.registerFileSystemProvider(PcoreFileSystem.scheme, fileSystem),
    vscode.window.registerCustomEditorProvider(PcoreRedirectEditorProvider.viewType, new PcoreRedirectEditorProvider(fileSystem)),
    new PcoreLanguageFeatures(),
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
    // Explorer context menu
    vscode.commands.registerCommand("pcoreEditor.contextOpenPcore", (uri: vscode.Uri) => openAsJson(fileSystem, uri))
  )
}

export function deactivate() {}
