import * as fs from "node:fs/promises"
import * as path from "node:path"
import * as vscode from "vscode"
import type { Controller } from "@/core/controller"
import { showWebview } from "./commandUtils"

interface ModuleInfo {
	relPath: string
	imports: string[]
	routes: string[]
	dbCalls: string[]
	symbols: string[]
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

const CODE_EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".java", ".cs"])
const MAX_FILES = 150

function sanitizeNodeId(raw: string): string {
	return `n_${raw.replace(/[^a-zA-Z0-9_]/g, "_")}`
}

function escapeMermaidLabel(label: string): string {
	return label.replace(/"/g, "'").replace(/[\r\n]+/g, " ")
}

async function collectCodeFiles(targetPath: string): Promise<{ rootDir: string; files: string[] }> {
	const stat = await fs.stat(targetPath)
	if (stat.isFile()) {
		return { rootDir: path.dirname(targetPath), files: [targetPath] }
	}

	const files: string[] = []
	async function walk(dir: string): Promise<void> {
		if (files.length >= MAX_FILES) return
		const entries = await fs.readdir(dir, { withFileTypes: true })
		for (const entry of entries) {
			if (files.length >= MAX_FILES) return
			if (entry.isDirectory()) {
				if (!SKIP_DIRS.has(entry.name) && !entry.name.startsWith(".")) {
					await walk(path.join(dir, entry.name))
				}
			} else if (entry.isFile() && CODE_EXTS.has(path.extname(entry.name).toLowerCase())) {
				files.push(path.join(dir, entry.name))
			}
		}
	}

	await walk(targetPath)
	return { rootDir: targetPath, files }
}

function analyzeFile(relPath: string, content: string): ModuleInfo {
	const imports = new Set<string>()
	const routes = new Set<string>()
	const dbCalls = new Set<string>()
	const symbols = new Set<string>()

	for (const line of content.split(/\r?\n/)) {
		// JS/TS relative imports
		const jsImport = /from\s+["'](\.[^"']+)["']|require\(\s*["'](\.[^"']+)["']\s*\)/.exec(line)
		const imp = jsImport?.[1] ?? jsImport?.[2]
		if (imp) imports.add(imp)

		// Python relative or local imports
		const pyImport = /^\s*(?:from\s+(\.[A-Za-z0-9_.]+)|import\s+([A-Za-z0-9_]+))\b/.exec(line)
		if (pyImport?.[1]) imports.add(pyImport[1])

		// API Routes (Express / FastAPI / Flask)
		const routeMatch =
			/(?:@(?:app|router|bp)\.(?:get|post|put|delete|patch|route)|(?:app|router)\.(?:get|post|put|delete|patch))\(\s*["'`]([^"'`]+)["'`]/i.exec(
				line,
			)
		if (routeMatch?.[1]) routes.add(routeMatch[1])

		// Database calls
		if (/\b(oracledb|sqlite3|prisma|mongoose|sequelize|psycopg2|cursor\.execute|\.query\s*\()\b/i.test(line)) {
			const dbMatch = /\b(oracledb|sqlite3|prisma|mongoose|sequelize|psycopg2|cursor\.execute|\.query)\b/i.exec(line)
			if (dbMatch?.[1]) dbCalls.add(dbMatch[1].replace(/^\./, ""))
		}

		// Classes & functions
		const symMatch =
			/^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function|class|def)\s+([A-Za-z_]\w*)/.exec(line)
		if (symMatch?.[1]) symbols.add(symMatch[1])
	}

	return {
		relPath,
		imports: Array.from(imports).slice(0, 15),
		routes: Array.from(routes).slice(0, 15),
		dbCalls: Array.from(dbCalls).slice(0, 10),
		symbols: Array.from(symbols).slice(0, 12),
	}
}

function resolveRelativeImport(fromRelPath: string, importSpec: string, knownRelPaths: Set<string>): string | undefined {
	const baseDir = path.posix.dirname(fromRelPath)
	const joined = path.posix.normalize(path.posix.join(baseDir, importSpec.replace(/^\.?\//, "./")))
	const candidates = [
		joined,
		`${joined}.ts`,
		`${joined}.tsx`,
		`${joined}.js`,
		`${joined}.jsx`,
		`${joined}.py`,
		`${joined}/index.ts`,
		`${joined}/index.js`,
	]
	for (const candidate of candidates) {
		if (knownRelPaths.has(candidate)) {
			return candidate
		}
	}
	return undefined
}

function buildArchitectureMarkdown(targetName: string, rootDir: string, modules: ModuleInfo[]): string {
	const knownPaths = new Set(modules.map((m) => m.relPath))
	const flowchartLines: string[] = ["flowchart LR"]
	const allRoutes: Array<{ file: string; route: string }> = []
	const dbUsers: string[] = []
	const edges = new Set<string>()

	for (const mod of modules.slice(0, 40)) {
		const id = sanitizeNodeId(mod.relPath)
		const shortLabel = mod.relPath.split("/").slice(-2).join("/")
		flowchartLines.push(`    ${id}["${escapeMermaidLabel(shortLabel)}"]`)

		for (const imp of mod.imports) {
			const resolved = resolveRelativeImport(mod.relPath, imp, knownPaths)
			if (resolved && resolved !== mod.relPath) {
				edges.add(`    ${id} --> ${sanitizeNodeId(resolved)}`)
			}
		}

		for (const r of mod.routes) {
			allRoutes.push({ file: mod.relPath, route: r })
		}
		if (mod.dbCalls.length > 0) {
			dbUsers.push(mod.relPath)
		}
	}

	if (allRoutes.length > 0) {
		flowchartLines.push(`    client["Client / UI"]`)
		for (const r of allRoutes.slice(0, 12)) {
			const routeId = sanitizeNodeId(`route_${r.route}_${r.file}`)
			flowchartLines.push(`    ${routeId}["API: ${escapeMermaidLabel(r.route)}"]`)
			edges.add(`    client --> ${routeId}`)
			edges.add(`    ${routeId} --> ${sanitizeNodeId(r.file)}`)
		}
	}

	if (dbUsers.length > 0) {
		flowchartLines.push(`    db[("Database")]`)
		for (const file of dbUsers.slice(0, 15)) {
			edges.add(`    ${sanitizeNodeId(file)} --> db`)
		}
	}

	for (const e of edges) {
		flowchartLines.push(e)
	}

	const sections: string[] = [
		`# Architecture & Flow — ${targetName}`,
		"",
		`- **Generated:** ${new Date().toISOString()}`,
		`- **Source Root:** \`${rootDir}\``,
		`- **Files Analyzed:** ${modules.length}`,
		"",
		"## 1. Module, API & Database Flowchart",
		"",
		"```mermaid",
		...flowchartLines,
		"```",
		"",
	]

	if (allRoutes.length > 0 || dbUsers.length > 0) {
		sections.push("## 2. Request & Data Flow Sequence", "", "```mermaid", "sequenceDiagram")
		sections.push("    participant Client")
		sections.push("    participant App as Application")
		if (dbUsers.length > 0) {
			sections.push("    participant DB as Database")
		}
		for (const r of allRoutes.slice(0, 8)) {
			sections.push(`    Client->>App: Request ${escapeMermaidLabel(r.route)} (${r.file})`)
			if (dbUsers.includes(r.file)) {
				sections.push("    App->>DB: Execute query / transaction")
				sections.push("    DB-->>App: Result rows")
			}
			sections.push("    App-->>Client: Response")
		}
		if (allRoutes.length === 0 && dbUsers.length > 0) {
			sections.push("    Client->>App: Invoke module")
			sections.push("    App->>DB: Database operation")
			sections.push("    DB-->>App: Data")
			sections.push("    App-->>Client: Output")
		}
		sections.push("```", "")
	}

	sections.push("## 3. Analyzed Files Summary", "")
	for (const mod of modules.slice(0, 50)) {
		const parts: string[] = []
		if (mod.symbols.length > 0) parts.push(`Symbols: \`${mod.symbols.join("`, `")}\``)
		if (mod.routes.length > 0) parts.push(`Routes: \`${mod.routes.join("`, `")}\``)
		if (mod.dbCalls.length > 0) parts.push(`DB: \`${mod.dbCalls.join("`, `")}\``)
		sections.push(`- **\`${mod.relPath}\`**${parts.length ? ` — ${parts.join(" · ")}` : ""}`)
	}
	sections.push("")

	return sections.join("\n")
}

/**
 * Scans a selected file, folder, or workspace locally and generates `ARCHITECTURE.md`
 * with Mermaid flowchart + sequence diagrams, then opens it with live Markdown preview.
 */
export async function visualizeArchitectureFlow(controller: Controller | undefined, uri?: vscode.Uri): Promise<void> {
	const targetPath =
		uri?.fsPath ??
		vscode.window.activeTextEditor?.document.uri.fsPath ??
		vscode.workspace.workspaceFolders?.[0]?.uri.fsPath

	if (!targetPath) {
		vscode.window.showWarningMessage("AstraNova: Open or right-click a file or folder to visualize its architecture.")
		return
	}

	let outPath = ""
	let analyzedCount = 0

	try {
		await vscode.window.withProgress(
			{
				location: vscode.ProgressLocation.Notification,
				title: `AstraNova: Generating architecture diagram for ${path.basename(targetPath)}...`,
				cancellable: false,
			},
			async () => {
				const { rootDir, files } = await collectCodeFiles(targetPath)
				const modules: ModuleInfo[] = []
				for (const fullPath of files) {
					try {
						const stat = await fs.stat(fullPath)
						if (stat.size > 512 * 1024) continue
						const content = await fs.readFile(fullPath, "utf8")
						const rel = path.relative(rootDir, fullPath).replace(/\\/g, "/")
						modules.push(analyzeFile(rel, content))
					} catch {
						// Skip unreadable files
					}
				}

				analyzedCount = modules.length
				const markdown = buildArchitectureMarkdown(path.basename(targetPath), rootDir, modules)
				outPath = path.join(rootDir, "ARCHITECTURE.md")
				await fs.writeFile(outPath, markdown, "utf8")
			},
		)
	} catch (error) {
		vscode.window.showErrorMessage(`AstraNova: Failed to generate architecture diagram: ${String(error)}`)
		return
	}

	const doc = await vscode.workspace.openTextDocument(outPath)
	await vscode.window.showTextDocument(doc, vscode.ViewColumn.One)
	await vscode.commands.executeCommand("markdown.showPreviewToSide", doc.uri)

	const choice = await vscode.window.showInformationMessage(
		`AstraNova generated ARCHITECTURE.md (${analyzedCount} file(s) analyzed).`,
		"Refine Diagram with AI",
	)
	if (choice === "Refine Diagram with AI" && controller) {
		await showWebview(false)
		await controller.initTask(
			`Review \`${outPath}\` and enhance its Mermaid flowchart and sequence diagrams with deeper end-to-end call flow details from the source files.`,
		)
	}
}
