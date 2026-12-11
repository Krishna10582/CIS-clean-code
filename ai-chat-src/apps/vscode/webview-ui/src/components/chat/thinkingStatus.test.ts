import type { ClineMessage } from "@shared/ExtensionMessage"
import { describe, expect, it } from "vitest"
import { buildThinkingTitle, deriveThinkingStatus, formatElapsed } from "./thinkingStatus"

const tool = (payload: object, partial = false): ClineMessage => ({
	ts: 1,
	type: "say",
	say: "tool",
	text: JSON.stringify(payload),
	partial,
})

describe("deriveThinkingStatus", () => {
	it("falls back to a generic label with no messages", () => {
		expect(deriveThinkingStatus([])).toBe("Waiting for the model")
	})

	it("names the file after a completed read", () => {
		expect(deriveThinkingStatus([tool({ tool: "readFile", path: "src/app/App.tsx" })])).toBe("Analyzing App.tsx")
	})

	it("uses the progressive form while a tool is in progress", () => {
		expect(deriveThinkingStatus([tool({ tool: "readFile", path: "C:\\proj\\main.py" }, true)])).toBe("Reading main.py")
	})

	it("skips bookkeeping messages when finding the last real action", () => {
		const messages: ClineMessage[] = [
			tool({ tool: "searchFiles", regex: "foo" }),
			{ ts: 2, type: "say", say: "api_req_started", text: "{}" },
			{ ts: 3, type: "say", say: "reasoning", text: "" },
		]
		expect(deriveThinkingStatus(messages)).toBe("Reviewing search results")
	})

	it("handles command output and errors", () => {
		expect(deriveThinkingStatus([{ ts: 1, type: "say", say: "command_output", text: "ok" }])).toBe("Reading command output")
		expect(deriveThinkingStatus([{ ts: 1, type: "say", say: "error", text: "boom" }])).toBe("Retrying the request")
	})

	it("does not throw on malformed tool JSON", () => {
		expect(deriveThinkingStatus([{ ts: 1, type: "say", say: "tool", text: "{not json" }])).toBe("Waiting for the model")
	})
})

describe("formatElapsed / buildThinkingTitle", () => {
	it("formats seconds and minutes", () => {
		expect(formatElapsed(12)).toBe("12s")
		expect(formatElapsed(65)).toBe("1m 05s")
	})

	it("adds elapsed time only after a few seconds", () => {
		expect(buildThinkingTitle("Analyzing App.tsx", 2)).toBe("Analyzing App.tsx...")
		expect(buildThinkingTitle("Analyzing App.tsx", 12)).toBe("Analyzing App.tsx... · 12s")
	})

	it("switches the generic label to 'Still waiting' after 30s", () => {
		expect(buildThinkingTitle("Waiting for the model", 45)).toBe("Still waiting for the model... · 45s")
	})
})
