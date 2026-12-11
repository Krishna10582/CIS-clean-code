import * as fs from "node:fs/promises"
import * as path from "node:path"
import * as vscode from "vscode"
import type { Controller } from "@/core/controller"

/**
 * Exports the active AI Chat conversation messages to a local Markdown file.
 */
export async function exportActiveChatToMarkdown(controller: Controller | undefined): Promise<void> {
	const messages = controller?.task?.clineMessages
	if (!messages || messages.length === 0) {
		vscode.window.showInformationMessage("AstraNova: No active chat conversation to export.")
		return
	}

	const lines: string[] = [
		"# AstraNova Chat Export",
		"",
		`- **Exported:** ${new Date().toISOString()}`,
		`- **Task ID:** ${controller.task?.ulid ?? "unknown"}`,
		"",
		"---",
		"",
	]

	for (const msg of messages) {
		const text = msg.text?.trim()
		if (!text) {
			continue
		}
		if (msg.type === "say" && msg.say === "user_feedback") {
			lines.push("## User", "", text, "")
		} else if (msg.type === "say" && (msg.say === "text" || msg.say === "completion_result")) {
			lines.push("## AstraNova", "", text, "")
		} else if (msg.type === "say" && msg.say === "error") {
			lines.push("### Error", "", "```", text, "```", "")
		}
	}

	const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
	const defaultName = `astranova-chat-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.md`
	const defaultUri = workspaceRoot ? vscode.Uri.file(path.join(workspaceRoot, defaultName)) : undefined

	const targetUri = await vscode.window.showSaveDialog({
		defaultUri,
		filters: { Markdown: ["md"] },
		saveLabel: "Export Chat Markdown",
	})
	if (!targetUri) {
		return
	}

	await fs.writeFile(targetUri.fsPath, lines.join("\n"), "utf8")
	vscode.window.showInformationMessage(`AstraNova: Chat exported to ${path.basename(targetUri.fsPath)}`)
}
