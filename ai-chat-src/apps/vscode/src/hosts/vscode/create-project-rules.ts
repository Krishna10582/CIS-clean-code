import * as fs from "node:fs/promises"
import * as path from "node:path"
import * as vscode from "vscode"

const STARTER_RULES_CONTENT = `# AstraNova Project Rules

Follow these standards for every code change in this workspace:

## Security & Compliance (Offline / Enterprise)
- Never introduce external URLs, third-party telemetry, or unapproved network calls.
- Never hardcode credentials, API keys, tokens, or passwords; read secrets from environment or approved config.
- Validate and sanitize all user inputs, file paths, and command arguments.

## Code Quality
- Keep functions small, focused, and well-typed with explicit error handling.
- Reuse existing project helpers and avoid duplicating logic.
- Preserve existing comments and docstrings unrelated to the task.

## Testing & Verification
- Add or update unit tests for new behavior and bug fixes.
- Run the project's local build/test suite before finishing any task.
`

/**
 * Creates a starter `.clinerules` file in the first workspace folder so AstraNova
 * automatically applies team coding and security standards.
 */
export async function createAstraNovaProjectRules(): Promise<void> {
	const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
	if (!workspaceRoot) {
		vscode.window.showWarningMessage("AstraNova: Please open a project folder before creating project rules.")
		return
	}

	const rulesPath = path.join(workspaceRoot, ".clinerules")
	try {
		await fs.access(rulesPath)
		const doc = await vscode.workspace.openTextDocument(rulesPath)
		await vscode.window.showTextDocument(doc)
		vscode.window.showInformationMessage("AstraNova: Opened existing .clinerules file.")
		return
	} catch {
		// File does not exist yet; create it below.
	}

	await fs.writeFile(rulesPath, STARTER_RULES_CONTENT, "utf8")
	const doc = await vscode.workspace.openTextDocument(rulesPath)
	await vscode.window.showTextDocument(doc)
	vscode.window.showInformationMessage("AstraNova: Created starter .clinerules project rules file.")
}
