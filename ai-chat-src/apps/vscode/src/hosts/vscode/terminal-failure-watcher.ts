import * as vscode from "vscode"
import type { Controller } from "@/core/controller"
import { showWebview } from "./commandUtils"

const COOLDOWN_MS = 12_000

/**
 * Watches integrated terminal shell executions for non-zero exit codes and offers
 * a one-click "Diagnose & Fix with AstraNova" action.
 */
export function registerTerminalFailureWatcher(getController: () => Controller | undefined): vscode.Disposable {
	const onDidEnd = (
		vscode.window as unknown as {
			onDidEndTerminalShellExecution?: (
				listener: (e: {
					terminal: vscode.Terminal
					execution: { commandLine: { value: string }; cwd?: vscode.Uri }
					exitCode: number | undefined
				}) => void,
			) => vscode.Disposable
		}
	).onDidEndTerminalShellExecution

	if (typeof onDidEnd !== "function") {
		return { dispose: () => {} }
	}

	let lastPromptAt = 0

	return onDidEnd(async (event) => {
		const exitCode = event.exitCode
		if (exitCode === undefined || exitCode === 0) {
			return
		}

		const commandText = event.execution?.commandLine?.value?.trim()
		if (!commandText) {
			return
		}

		// Ignore trivial interactive cancels (Ctrl+C = 130) or rapid bursts
		if (exitCode === 130 || Date.now() - lastPromptAt < COOLDOWN_MS) {
			return
		}
		lastPromptAt = Date.now()

		const shortCmd = commandText.length > 60 ? `${commandText.slice(0, 57)}...` : commandText
		const choice = await vscode.window.showErrorMessage(
			`Command failed (exit ${exitCode}): "${shortCmd}"`,
			"Diagnose & Fix with AstraNova",
		)

		if (choice !== "Diagnose & Fix with AstraNova") {
			return
		}

		const controller = getController()
		if (!controller) {
			return
		}

		const cwd = event.execution?.cwd?.fsPath ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? ""
		await showWebview(false)
		await controller.initTask(
			`Diagnose and fix this failed terminal command:\n- **Command:** \`${commandText}\`\n- **Exit Code:** ${exitCode}\n${cwd ? `- **Working Directory:** \`${cwd}\`\n` : ""}\nRe-run or inspect the relevant files to find the root cause, fix it, and verify the command passes.`,
		)
	})
}
