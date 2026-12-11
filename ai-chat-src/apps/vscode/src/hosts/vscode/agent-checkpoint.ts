import { execFile } from "node:child_process"
import * as fs from "node:fs/promises"
import * as path from "node:path"
import { promisify } from "node:util"
import * as vscode from "vscode"

const execFileAsync = promisify(execFile)

const CHECKPOINT_DIR = ".astranova"
const CHECKPOINT_REF_FILE = "last-checkpoint.json"

interface CheckpointRecord {
	createdAt: string
	stashSha: string
	headSha: string
}

/**
 * Captures a non-destructive local Git snapshot (`git stash create`) so the user can
 * roll back multi-file agent edits in one click.
 */
export async function createAgentCheckpoint(): Promise<void> {
	const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
	if (!workspaceRoot) {
		vscode.window.showWarningMessage("AstraNova: Open a Git workspace folder to save a checkpoint.")
		return
	}

	try {
		const headRes = await execFileAsync("git", ["rev-parse", "HEAD"], { cwd: workspaceRoot })
		const stashRes = await execFileAsync("git", ["stash", "create", "--include-untracked"], { cwd: workspaceRoot })
		const record: CheckpointRecord = {
			createdAt: new Date().toISOString(),
			headSha: headRes.stdout.trim(),
			stashSha: stashRes.stdout.trim(),
		}

		const dir = path.join(workspaceRoot, CHECKPOINT_DIR)
		await fs.mkdir(dir, { recursive: true })
		await fs.writeFile(path.join(dir, CHECKPOINT_REF_FILE), JSON.stringify(record, null, 2), "utf8")

		vscode.window.showInformationMessage(
			record.stashSha
				? "AstraNova: Agent checkpoint saved (working tree snapshot)."
				: "AstraNova: Agent checkpoint saved (clean HEAD).",
		)
	} catch (error) {
		vscode.window.showErrorMessage(`AstraNova: Failed to create checkpoint: ${String(error)}`)
	}
}

/**
 * Restores the workspace to the last saved AstraNova agent checkpoint.
 */
export async function rollbackToAgentCheckpoint(): Promise<void> {
	const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
	if (!workspaceRoot) {
		vscode.window.showWarningMessage("AstraNova: Open a Git workspace folder to roll back.")
		return
	}

	const refPath = path.join(workspaceRoot, CHECKPOINT_DIR, CHECKPOINT_REF_FILE)
	let record: CheckpointRecord
	try {
		const raw = await fs.readFile(refPath, "utf8")
		record = JSON.parse(raw) as CheckpointRecord
	} catch {
		vscode.window.showWarningMessage("AstraNova: No saved checkpoint found in .astranova/last-checkpoint.json.")
		return
	}

	const confirm = await vscode.window.showWarningMessage(
		`Roll back all uncommitted workspace changes to checkpoint from ${record.createdAt}?`,
		{ modal: true },
		"Rollback Changes",
	)
	if (confirm !== "Rollback Changes") {
		return
	}

	try {
		await execFileAsync("git", ["reset", "--hard", record.headSha], { cwd: workspaceRoot })
		await execFileAsync("git", ["clean", "-fd", "--exclude=.astranova"], { cwd: workspaceRoot })
		if (record.stashSha) {
			await execFileAsync("git", ["stash", "apply", "--index", record.stashSha], { cwd: workspaceRoot })
		}
		vscode.window.showInformationMessage("AstraNova: Rolled back workspace to the saved checkpoint.")
	} catch (error) {
		vscode.window.showErrorMessage(`AstraNova: Rollback failed: ${String(error)}`)
	}
}
