import * as fs from "node:fs/promises"
import * as path from "node:path"
import * as vscode from "vscode"

interface SymbolEntry {
	file: string
	line: number
	kind: "function" | "class" | "interface" | "type" | "route"
	name: string
}

interface WorkspaceIndex {
	generatedAt: string
	workspaceRoot: string
	fileCount: number
	symbols: SymbolEntry[]
}

const SKIP_DIRS = new Set([
	"node_modules",
	".git",
	"out",
	"dist",
	"build",
	".astranova",
	".venv",
	"venv",
	"__pycache__",
	".next",
	"coverage",
])

const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".py", ".go", ".java", ".cs"])
const MAX_FILES = 2500
const MAX_SYMBOLS = 8000

const SYMBOL_PATTERNS: Array<{ kind: SymbolEntry["kind"]; regex: RegExp }> = [
	{ kind: "class", regex: /^\s*(?:export\s+(?:default\s+)?)?(?:abstract\s+)?class\s+([A-Za-z_]\w*)/ },
	{ kind: "interface", regex: /^\s*(?:export\s+)?interface\s+([A-Za-z_]\w*)/ },
	{ kind: "type", regex: /^\s*(?:export\s+)?type\s+([A-Za-z_]\w*)\s*=/ },
	{ kind: "function", regex: /^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z_]\w*)\s*\(/ },
	{ kind: "function", regex: /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/ },
	{ kind: "route", regex: /\.(?:get|post|put|delete|patch)\(\s*["'`]([^"'`]+)["'`]/ },
]

async function collectFiles(dir: string, acc: string[]): Promise<void> {
	if (acc.length >= MAX_FILES) {
		return
	}
	const entries = await fs.readdir(dir, { withFileTypes: true })
	for (const entry of entries) {
		if (acc.length >= MAX_FILES) {
			return
		}
		if (entry.isDirectory()) {
			if (!SKIP_DIRS.has(entry.name) && !entry.name.startsWith(".")) {
				await collectFiles(path.join(dir, entry.name), acc)
			}
		} else if (entry.isFile() && CODE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
			acc.push(path.join(dir, entry.name))
		}
	}
}

/**
 * Indexes workspace source files and exported symbols/routes locally into `.astranova/index.json`
 * with zero network calls.
 */
export async function indexWorkspaceSymbols(): Promise<void> {
	const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
	if (!workspaceRoot) {
		vscode.window.showWarningMessage("AstraNova: Open a workspace folder to build the local codebase index.")
		return
	}

	await vscode.window.withProgress(
		{
			location: vscode.ProgressLocation.Notification,
			title: "AstraNova: Indexing workspace symbols locally...",
			cancellable: false,
		},
		async () => {
			const files: string[] = []
			await collectFiles(workspaceRoot, files)

			const symbols: SymbolEntry[] = []
			for (const fullPath of files) {
				if (symbols.length >= MAX_SYMBOLS) {
					break
				}
				try {
					const stat = await fs.stat(fullPath)
					if (stat.size > 512 * 1024) {
						continue
					}
					const content = await fs.readFile(fullPath, "utf8")
					const relPath = path.relative(workspaceRoot, fullPath).replace(/\\/g, "/")
					const lines = content.split(/\r?\n/)
					for (let i = 0; i < lines.length && symbols.length < MAX_SYMBOLS; i++) {
						const line = lines[i]
						for (const pattern of SYMBOL_PATTERNS) {
							const m = pattern.regex.exec(line)
							if (m?.[1]) {
								symbols.push({
									file: relPath,
									line: i + 1,
									kind: pattern.kind,
									name: m[1],
								})
								break
							}
						}
					}
				} catch {
					// Skip unreadable files
				}
			}

			const index: WorkspaceIndex = {
				generatedAt: new Date().toISOString(),
				workspaceRoot,
				fileCount: files.length,
				symbols,
			}

			const outDir = path.join(workspaceRoot, ".astranova")
			await fs.mkdir(outDir, { recursive: true })
			await fs.writeFile(path.join(outDir, "index.json"), JSON.stringify(index, null, 2), "utf8")

			vscode.window.showInformationMessage(
				`AstraNova: Indexed ${symbols.length} symbol(s) across ${files.length} file(s) into .astranova/index.json.`,
			)
		},
	)
}
