/*

Created by Steve Merschel 2025

Copyright © 2025 PREVENTICUS GmbH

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
