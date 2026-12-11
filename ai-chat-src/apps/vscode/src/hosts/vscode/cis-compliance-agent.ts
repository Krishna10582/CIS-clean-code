import { spawn } from "node:child_process"
import * as fs from "node:fs/promises"
import * as os from "node:os"
import * as path from "node:path"
import * as vscode from "vscode"
import type { Controller } from "@/core/controller"
import { showWebview } from "./commandUtils"

const MCP_SCRIPT = "D:\\AI Modules\\nse_local_mcp.py"

interface CisAuditResult {
	scannedTarget: string
	scanRoot: string
	extractedDir?: string | null
	filesScanned: number
	summary: Record<string, number>
	findings: Array<{ severity: string; file: string; line: number; rule: string; detail: string }>
}

function runMcpCisAudit(targetPath: string): Promise<CisAuditResult> {
	return new Promise((resolve, reject) => {
		const proc = spawn("python", [MCP_SCRIPT], { stdio: ["pipe", "pipe", "pipe"] })
		let stdout = ""
		let stderr = ""

		proc.stdout.on("data", (chunk: Buffer) => {
			stdout += chunk.toString("utf8")
		})
		proc.stderr.on("data", (chunk: Buffer) => {
			stderr += chunk.toString("utf8")
		})
		proc.on("error", (err) => reject(err))
		proc.on("close", (code) => {
			if (code !== 0 && !stdout.trim()) {
				reject(new Error(stderr.trim() || `Python exited with code ${code}`))
				return
			}
			try {
				const rpc = JSON.parse(stdout.trim()) as {
					result?: { content?: Array<{ text?: string }>; isError?: boolean }
				}
				const text = rpc.result?.content?.[0]?.text ?? ""
				if (rpc.result?.isError) {
					reject(new Error(text))
					return
				}
				resolve(JSON.parse(text) as CisAuditResult)
			} catch (err) {
				reject(new Error(`Failed to parse CIS audit output: ${String(err)}`))
			}
		})

		const payload = {
			jsonrpc: "2.0",
			id: 1,
			method: "tools/call",
			params: {
				name: "cis_zip_compliance_audit",
				arguments: { target_path: targetPath },
			},
		}
		proc.stdin.write(`${JSON.stringify(payload)}\n`)
		proc.stdin.end()
	})
}

async function pickAuditTarget(uri?: vscode.Uri): Promise<string | undefined> {
	if (uri?.fsPath) {
		return uri.fsPath
	}

	const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
	const options: Array<{ label: string; description: string; kind: "zip" | "workspace" }> = [
		{
			label: "$(file-zip) Select Project .zip File...",
			description: "Upload/browse a .zip archive to audit for CIS & deployment risks",
			kind: "zip",
		},
	]
	if (workspaceRoot) {
		options.push({
			label: "$(folder) Audit Current Workspace Folder",
			description: workspaceRoot,
			kind: "workspace",
		})
	}

	const picked = await vscode.window.showQuickPick(options, {
		title: "AstraNova CIS & Deployment Compliance Agent",
		placeHolder: "Choose a project .zip or folder to audit",
	})
	if (!picked) {
		return undefined
	}

	if (picked.kind === "workspace") {
		return workspaceRoot
	}

	const selected = await vscode.window.showOpenDialog({
		canSelectFiles: true,
		canSelectFolders: false,
		canSelectMany: false,
		filters: { "ZIP Archives": ["zip"] },
		openLabel: "Run CIS Compliance Audit",
	})
	return selected?.[0]?.fsPath
}

/**
 * Interactive CIS & Deployment Compliance Agent:
 * Lets the user pick a project `.zip` or workspace folder, runs the offline `cis_policy.json`
 * compliance audit, opens AI Chat with the structured risk report, and asks the user before
 * applying fixes and repackaging a clean `.zip`.
 */
export async function launchCisComplianceAgent(controller: Controller | undefined, uri?: vscode.Uri): Promise<void> {
	const targetPath = await pickAuditTarget(uri)
	if (!targetPath) {
		return
	}

	let audit: CisAuditResult
	try {
		audit = await vscode.window.withProgress(
			{
				location: vscode.ProgressLocation.Notification,
				title: `AstraNova CIS Agent: Scanning ${path.basename(targetPath)}...`,
				cancellable: false,
			},
			() => runMcpCisAudit(targetPath),
		)
	} catch (error) {
		vscode.window.showErrorMessage(`AstraNova CIS Audit failed: ${String(error)}`)
		return
	}

	const { summary, findings, filesScanned, scanRoot, extractedDir } = audit
	const totalRisks = (summary.CRITICAL ?? 0) + (summary.HIGH ?? 0) + (summary.MEDIUM ?? 0) + (summary.LOW ?? 0)

	if (!controller) {
		vscode.window.showInformationMessage(
			`CIS Audit (${filesScanned} files): ${summary.CRITICAL ?? 0} Critical, ${summary.HIGH ?? 0} High, ${summary.MEDIUM ?? 0} Medium, ${summary.LOW ?? 0} Low.`,
		)
		return
	}

	const zipOutputSuggestion = extractedDir
		? path.join(path.dirname(targetPath), `${path.basename(targetPath, ".zip")}-cis-clean.zip`)
		: undefined

	const reportPath = path.join(os.tmpdir(), "astranova-cis-audit-latest.json")
	await fs.writeFile(reportPath, JSON.stringify(audit, null, 2), "utf8")

	const prompt = [
		`/cis-audit`,
		`Target: \`${targetPath}\` (${filesScanned} files scanned — ${summary.CRITICAL ?? 0} Critical, ${summary.HIGH ?? 0} High, ${summary.MEDIUM ?? 0} Medium, ${summary.LOW ?? 0} Low).`,
		`Read \`${reportPath}\` (and inspect flagged lines with \`read_file\`), then present each risk with Location, Source Found, Why This Is a Vulnerability / CIS Risk, and How to Fix before asking to apply fixes${zipOutputSuggestion ? ` and package \`${zipOutputSuggestion}\`` : ""}.`,
	].join("\n")

	await showWebview(false)
	await controller.initTask(prompt)
}
