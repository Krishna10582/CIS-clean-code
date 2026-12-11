import type { ClineMessage, ClineSayTool } from "@shared/ExtensionMessage"

/**
 * Builds the status line shown next to the AstraNova loader while the agent
 * waits on the model, e.g. "Analyzing package.json..." instead of a generic
 * "Thinking...". Pure functions so they are easy to test.
 */

const GENERIC_WAITING = "Waiting for the model"

// Bookkeeping messages that say nothing about what the agent is doing.
const SKIPPED_SAY = new Set<string>([
	"api_req_started",
	"api_req_finished",
	"reasoning",
	"checkpoint_created",
	"hook_status",
	"hook_output_stream",
	"info",
	"deleted_api_reqs",
	"conditional_rules_applied",
	"compaction",
])

function baseName(path: string | undefined): string | undefined {
	if (!path) {
		return undefined
	}
	const trimmed = path.replace(/[\\/]+$/, "")
	const name = trimmed.split(/[\\/]/).pop()
	return name || undefined
}

function parseTool(text: string | undefined): ClineSayTool | undefined {
	if (!text) {
		return undefined
	}
	try {
		const parsed = JSON.parse(text) as ClineSayTool
		return parsed && typeof parsed.tool === "string" ? parsed : undefined
	} catch {
		return undefined
	}
}

function toolStatus(tool: ClineSayTool, inProgress: boolean): string {
	const file = baseName(tool.path)
	switch (tool.tool) {
		case "readFile":
			return file ? (inProgress ? `Reading ${file}` : `Analyzing ${file}`) : "Analyzing file"
		case "editedExistingFile":
			return file ? (inProgress ? `Editing ${file}` : `Reviewing changes to ${file}`) : "Reviewing changes"
		case "newFileCreated":
			return file ? (inProgress ? `Creating ${file}` : `Reviewing new file ${file}`) : "Reviewing new file"
		case "fileDeleted":
			return file ? `Deleted ${file}` : "Deleted file"
		case "listFilesTopLevel":
		case "listFilesRecursive":
			return inProgress ? "Listing files" : "Reviewing file list"
		case "listCodeDefinitionNames":
			return inProgress ? "Scanning code definitions" : "Reviewing code structure"
		case "searchFiles":
			return inProgress ? "Searching the codebase" : "Reviewing search results"
		case "webFetch":
			return inProgress ? "Fetching web page" : "Reading fetched page"
		case "webSearch":
			return inProgress ? "Searching the web" : "Reading search results"
		case "useSkill":
			return "Loading skill"
		case "summarizeTask":
			return "Summarizing the task"
		default:
			return GENERIC_WAITING
	}
}

/** Status for the most recent meaningful message, or a generic waiting label. */
export function deriveThinkingStatus(messages: readonly ClineMessage[]): string {
	for (let i = messages.length - 1; i >= 0; i--) {
		const m = messages[i]
		if (m.type === "say" && m.say && SKIPPED_SAY.has(m.say)) {
			continue
		}
		if (m.say === "tool" || m.ask === "tool") {
			const tool = parseTool(m.text)
			return tool ? toolStatus(tool, m.partial === true) : GENERIC_WAITING
		}
		if (m.say === "command" || m.ask === "command") {
			return m.partial === true ? "Running command" : "Reading command output"
		}
		if (m.say === "command_output") {
			return "Reading command output"
		}
		if (m.say === "error") {
			return "Retrying the request"
		}
		return GENERIC_WAITING
	}
	return GENERIC_WAITING
}

/** "12s", "1m 05s". */
export function formatElapsed(totalSeconds: number): string {
	const s = Math.max(0, Math.floor(totalSeconds))
	if (s < 60) {
		return `${s}s`
	}
	const minutes = Math.floor(s / 60)
	const seconds = s % 60
	return `${minutes}m ${String(seconds).padStart(2, "0")}s`
}

/**
 * Final title: the derived status, plus an elapsed-time suffix once the wait
 * is long enough to matter, so a stalled model is visible instead of looking
 * like a frozen UI.
 */
export function buildThinkingTitle(status: string, elapsedSeconds: number): string {
	let label = status
	if (status === GENERIC_WAITING && elapsedSeconds >= 30) {
		label = "Still waiting for the model"
	}
	const suffix = elapsedSeconds >= 5 ? ` · ${formatElapsed(elapsedSeconds)}` : ""
	return `${label}...${suffix}`
}
