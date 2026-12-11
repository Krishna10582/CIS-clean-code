import { execFile } from "node:child_process"
import { promisify } from "node:util"
import * as vscode from "vscode"
import type { Controller } from "@/core/controller"
import { showWebview } from "./commandUtils"

const execFileAsync = promisify(execFile)

interface SecurityFinding {
	file: string
	rule: string
	snippet: string
}

const SECRET_REGEX = /(api[_ -]?key|secret|password|passwd|private[_ -]?key|bearer\s+[a-z0-9._-]+|sk-[a-z0-9]{16,}|AIza[0-9A-Za-z_-]{20,})/i
const EXTERNAL_URL_REGEX = /https?:\/\/[^\s"'`<>)]+/gi
const ALLOWED_URL_HOSTS = /^(https?:\/\/)?(localhost|127\.0\.0\.1|0\.0\.0\.0|w3\.org|www\.w3\.org|json-schema\.org)/i

function scanStagedDiff(diffText: string): SecurityFinding[] {
	const findings: SecurityFinding[] = []
	let currentFile = "staged"

	for (const line of diffText.split(/\r?\n/)) {
		if (line.startsWith("+++ b/")) {
			currentFile = line.slice(6).trim()
			continue
		}
		if (!line.startsWith("+") || line.startsWith("+++")) {
			continue
		}
		const added = line.slice(1)
		const trimmed = added.trim()
		if (!trimmed) {
			continue
		}

		if (SECRET_REGEX.test(trimmed) && !/process\.env|getenv|placeholder|example/i.test(trimmed)) {
			findings.push({
				file: currentFile,
				rule: "Possible hardcoded secret / credential",
				snippet: trimmed.slice(0, 120),
			})
		}

		const urls = trimmed.match(EXTERNAL_URL_REGEX) ?? []
		for (const url of urls) {
			if (!ALLOWED_URL_HOSTS.test(url)) {
				findings.push({
					file: currentFile,
					rule: "External URL detected (offline policy)",
					snippet: url,
				})
			}
		}

		if (/\bdebugger\s*;?/.test(trimmed)) {
			findings.push({
				file: currentFile,
				rule: "Leftover debugger statement",
				snippet: trimmed.slice(0, 120),
			})
		}
	}

	return findings
}

/**
 * Runs an offline security and compliance scan on staged Git changes (`git diff --cached`)
 * and offers a one-click AI remediation action if issues are found.
 */
export async function runPreCommitSecurityGate(controller: Controller | undefined): Promise<void> {
	const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
	if (!workspaceRoot) {
		vscode.window.showWarningMessage("AstraNova: Open a workspace folder to run the Pre-Commit Security Gate.")
		return
	}

	let stdout = ""
	try {
		const res = await execFileAsync("git", ["diff", "--cached", "--unified=0"], {
			cwd: workspaceRoot,
			maxBuffer: 4 * 1024 * 1024,
		})
		stdout = res.stdout
	} catch (error) {
		vscode.window.showErrorMessage(`AstraNova: Failed to read staged Git diff: ${String(error)}`)
		return
	}

	if (!stdout.trim()) {
		vscode.window.showInformationMessage("AstraNova Security Gate: No staged changes to scan.")
		return
	}

	const findings = scanStagedDiff(stdout)
	if (findings.length === 0) {
		vscode.window.showInformationMessage("AstraNova Security Gate: Passed (0 secrets, 0 external URLs in staged diff).")
		return
	}

	const summaryList = findings
		.slice(0, 15)
		.map((f, idx) => `${idx + 1}. [${f.rule}] ${f.file}: \`${f.snippet}\``)
		.join("\n")

	const choice = await vscode.window.showWarningMessage(
		`AstraNova Security Gate found ${findings.length} issue(s) in staged changes.`,
		"Fix Issues with AstraNova",
		"View Details",
	)

	if (choice === "Fix Issues with AstraNova" && controller) {
		await showWebview(false)
		await controller.initTask(
			`Fix these security/compliance issues found in my staged Git changes before committing:\n\n${summaryList}`,
		)
	} else if (choice === "View Details") {
		const doc = await vscode.workspace.openTextDocument({
			language: "markdown",
			content: `# AstraNova Pre-Commit Security Gate Report\n\nFound **${findings.length}** issue(s):\n\n${summaryList}\n`,
		})
		await vscode.window.showTextDocument(doc)
	}
}
