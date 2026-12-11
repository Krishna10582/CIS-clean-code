import {
	ensureAgentSkillsDirectoryExists,
	ensureRulesDirectoryExists,
	ensureWorkflowsDirectoryExists,
} from "@core/storage/disk"
import * as fs from "fs/promises"
import path from "path"
import { Logger } from "@/shared/services/Logger"

interface PresetFile {
	filename: string
	content: string
}

const NSE_GLOBAL_RULES: readonly PresetFile[] = [
	{
		filename: "nse-airgap-offline.md",
		content: `---
disabled: true
---
# NSE Air-Gapped / Offline Policy

- Never introduce external CDN scripts, stylesheets, fonts, or stock image URLs (e.g., \`cdn.tailwindcss.com\`, \`fonts.googleapis.com\`, \`cdnjs.cloudflare.com\`, \`unpkg.com\`, \`jsdelivr.net\`, \`unsplash.com\`).
- Never add external analytics, telemetry SDKs, or outbound HTTP calls to public internet endpoints.
- Always bundle CSS, JS, icons, and fonts locally inside the project so the application runs 100% offline inside NSE's air-gapped network.
`,
	},
	{
		filename: "nse-db-sql-safety.md",
		content: `---
disabled: true
---
# NSE Database & SQL Safety (Oracle / DuckDB / SQL)

- Always use parameterized queries / bind variables (e.g., \`:1\`, \`:name\`, \`?\`) for all SQL statements; never concatenate or f-string user input into SQL.
- Avoid \`SELECT *\` in production queries — explicitly list required columns.
- Always manage database connections and cursors with \`with\` context managers or \`try / finally\` blocks so connections are closed cleanly on errors.
- Validate and bound-check pagination limits and query inputs before executing database calls.
`,
	},
	{
		filename: "nse-secret-hygiene.md",
		content: `---
disabled: true
---
# NSE Secret & Credential Hygiene

- Never hardcode passwords, API keys, JWT secrets, private keys, or database DSNs in source code.
- Load all credentials from environment variables (\`os.getenv\`, \`process.env\`) or approved configuration modules.
- Never print, log, or return raw credentials, tokens, or connection strings in error messages or API responses.
- Mask sensitive fields (passwords, tokens, PAN/account identifiers) before writing to logs.
`,
	},
	{
		filename: "nse-audit-logging.md",
		content: `---
disabled: true
---
# NSE Production Error Handling & Audit Logging

- In production backend code, use structured logging (\`logging\` / \`Logger\`) instead of bare \`print()\` or \`console.log()\` for operational events and errors.
- Never swallow exceptions silently (\`except: pass\`); log actionable context without exposing internal stack traces to end users.
- Include relevant operation identifiers (request/user/action) in audit logs while masking sensitive values.
`,
	},
]

const NSE_GLOBAL_WORKFLOWS: readonly PresetFile[] = [
	{
		filename: "nse-pr-check.md",
		content: `# NSE Pre-Commit / PR Readiness Check

Review the current changes or active workspace files for NSE production readiness:

1. **Security & Secrets**: Check for hardcoded passwords, API keys, JWT secrets, or unmasked sensitive logs.
2. **Air-Gap Compliance**: Check for any external CDN, font, image, or outbound internet URLs.
3. **Database & Error Handling**: Check for SQL string concatenation, unclosed DB connections, or bare \`except: pass\`.
4. **Summary**: Present a concise grouped list of real issues (with exact \`file:line\` and fix) and draft a clean 3-line PR/commit summary.
`,
	},
	{
		filename: "nse-sql-audit.md",
		content: `# NSE Oracle / DuckDB / SQL Audit

Inspect the SQL queries and database access code in the active file or workspace:

1. Flag any string concatenation / f-string interpolation in SQL and show the parameterized bind-variable fix.
2. Flag \`SELECT *\` usage, missing \`WHERE\` / \`LIMIT\` bounds, or unclosed connections/cursors.
3. Suggest indexing or query-structure improvements for large financial/market datasets.
4. Ask before applying fixes.
`,
	},
	{
		filename: "nse-gen-tests.md",
		content: `# NSE Unit Test Generator

Generate comprehensive offline unit tests for the active file (using \`pytest\` for Python or \`jest\`/\`vitest\` for JS/TS):

1. Cover normal happy-path behavior, boundary values, empty/null inputs, and invalid/error cases.
2. Mock external DB/network dependencies locally so tests run 100% offline with zero external calls.
3. Write the test file directly in the workspace Explorer and run the test suite if a test runner is configured.
`,
	},
	{
		filename: "nse-onboard.md",
		content: `# NSE Codebase & Module Explainer

Explain the active file or selected folder clearly for an NSE engineer:

1. **Purpose**: What this module does in plain English.
2. **Inputs & Outputs**: Key functions, API routes, parameters, and return values.
3. **Data & Storage**: Database tables, files, or services it reads/writes.
4. **Risks & Gotchas**: Any security, performance, or air-gap deployment risks to watch out for.
`,
	},
]

const NSE_GLOBAL_SKILLS: readonly PresetFile[] = [
	{
		filename: "nse-cis-remediation",
		content: `---
name: nse-cis-remediation
description: Step-by-step NSE CIS & Air-Gap Remediation playbook for replacing external CDNs, fonts, and stock URLs with local bundles and fixing hardcoded secrets.
disabled: true
---
# NSE CIS & Air-Gap Remediation Playbook

When fixing CIS or air-gapped deployment findings in an NSE project:
1. Replace external CDN scripts/styles (\`cdn.tailwindcss.com\`, \`cdnjs.cloudflare.com\`, \`fonts.googleapis.com\`, \`unpkg.com\`) with locally bundled assets under \`static/\` or \`public/\`.
2. Remove or localize external stock image URLs (e.g. \`unsplash.com\`) and update CSP headers to \`'self'\` only.
3. Replace literal hardcoded passwords, JWT secrets, or API keys with environment variables (\`os.getenv\`, \`process.env\`) while leaving dictionary lookups (\`db["password"]\`) and filter keyword lists untouched.
4. Re-run the CIS compliance scan after fixes to verify 0 remaining real risks.
`,
	},
	{
		filename: "nse-oracle-duckdb-tuning",
		content: `---
name: nse-oracle-duckdb-tuning
description: NSE Oracle & DuckDB performance playbook covering bind variables, batch inserts, partitioning, and memory-safe analytics on large market datasets.
disabled: true
---
# NSE Oracle & DuckDB Performance Playbook

When writing or optimizing Oracle (\`oracledb\`) or DuckDB analytical queries for NSE workloads:
1. Always use bind variables (\`:1\`, \`:name\`) for Oracle and \`?\` placeholders for DuckDB to enable plan caching and prevent SQL injection.
2. Use \`executemany()\` with batching for bulk inserts/updates instead of row-by-row commits.
3. In DuckDB, prefer Parquet/CSV columnar scans with projection pushdown (explicit columns, never \`SELECT *\`) and \`PRAGMA memory_limit\` / \`threads\` bounds.
4. Always close cursors and connections via \`with\` context managers or \`try / finally\`.
`,
	},
	{
		filename: "nse-offline-packaging",
		content: `---
name: nse-offline-packaging
description: NSE offline packaging & deployment checklist for bundling Python/Node applications with zero public internet dependencies.
disabled: true
---
# NSE Offline Packaging & Deployment Checklist

Before packaging a Python or Node.js application for NSE internal servers:
1. Pin all dependencies in \`requirements.txt\` / \`package-lock.json\` and support local wheelhouse / offline npm cache installs.
2. Verify no runtime code fetches external schemas, fonts, icons, telemetry, or license checks over the public internet.
3. Ensure \`DEBUG=False\`, TLS verification enabled (\`verify=True\`), and secrets loaded from environment/vault config rather than committed files.
`,
	},
]

async function writeIfNotExists(filePath: string, content: string): Promise<void> {
	try {
		await fs.writeFile(filePath, content, { encoding: "utf-8", flag: "wx" })
	} catch (error) {
		const code = (error as NodeJS.ErrnoException)?.code
		if (code !== "EEXIST") {
			throw error
		}
	}
}

let seededInSession = false

/**
 * Seeds default NSE Global Rules, Global Skills (disabled/optional by default),
 * and Global Workflows once per machine so NSE developers get ready-made presets.
 */
export async function ensureNsePresetsSeeded(): Promise<void> {
	if (seededInSession) {
		return
	}
	try {
		const rulesDir = await ensureRulesDirectoryExists()
		// Clean up legacy v1 lockfile if it was placed inside rulesDir (so it never appears as a rule row).
		await fs.rm(path.join(rulesDir, ".nse-presets-v1.lock"), { force: true }).catch(() => {})

		const markerPath = path.join(path.dirname(rulesDir), ".nse-presets-v2.lock")
		try {
			await fs.access(markerPath)
			seededInSession = true
			return
		} catch {
			// Marker does not exist yet — proceed with one-time seeding.
		}

		const workflowsDir = await ensureWorkflowsDirectoryExists()
		const skillsDir = await ensureAgentSkillsDirectoryExists({ isGlobal: true })

		for (const rule of NSE_GLOBAL_RULES) {
			await writeIfNotExists(path.join(rulesDir, rule.filename), rule.content)
		}
		for (const workflow of NSE_GLOBAL_WORKFLOWS) {
			await writeIfNotExists(path.join(workflowsDir, workflow.filename), workflow.content)
		}
		for (const skill of NSE_GLOBAL_SKILLS) {
			const skillFolder = path.join(skillsDir, skill.filename)
			await fs.mkdir(skillFolder, { recursive: true })
			await writeIfNotExists(path.join(skillFolder, "SKILL.md"), skill.content)
		}

		await writeIfNotExists(markerPath, `seeded=${new Date().toISOString()}\n`)
		seededInSession = true
	} catch (error) {
		Logger.warn("[NSE Presets] Failed to seed default rules/workflows/skills:", error)
	}
}
