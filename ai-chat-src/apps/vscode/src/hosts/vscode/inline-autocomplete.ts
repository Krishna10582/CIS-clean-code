import * as vscode from "vscode"
import { StateManager } from "@/core/storage/StateManager"
import { Logger } from "@/shared/services/Logger"

interface AutocompleteEndpoint {
	baseUrl: string
	apiKey?: string
	model: string
}

const DEFAULT_DEBOUNCE_MS = 500
const REQUEST_TIMEOUT_MS = 4500

function resolveAutocompleteEndpoint(): AutocompleteEndpoint | undefined {
	try {
		const state = StateManager.get()
		const apiConfig = state.getApiConfiguration()
		const mode = state.getGlobalSettingsKey("mode") === "plan" ? "plan" : "act"
		const provider = mode === "plan" ? apiConfig.planModeApiProvider : apiConfig.actModeApiProvider

		if (provider === "openai" || provider === "openai-compatible") {
			const baseUrl = apiConfig.openAiBaseUrl?.trim().replace(/\/+$/, "")
			const model = (mode === "plan" ? apiConfig.planModeOpenAiModelId : apiConfig.actModeOpenAiModelId)?.trim()
			if (baseUrl && model) {
				return { baseUrl, apiKey: apiConfig.openAiApiKey?.trim(), model }
			}
		} else if (provider === "ollama") {
			const baseUrl = (apiConfig.ollamaBaseUrl?.trim() || "http://localhost:11434").replace(/\/+$/, "")
			const model = (mode === "plan" ? apiConfig.planModeOllamaModelId : apiConfig.actModeOllamaModelId)?.trim()
			if (model) {
				return {
					baseUrl: baseUrl.endsWith("/v1") ? baseUrl : `${baseUrl}/v1`,
					model,
				}
			}
		} else if (provider === "lmstudio") {
			const baseUrl = (apiConfig.lmStudioBaseUrl?.trim() || "http://localhost:1234").replace(/\/+$/, "")
			const model = (mode === "plan" ? apiConfig.planModeLmStudioModelId : apiConfig.actModeLmStudioModelId)?.trim()
			if (model) {
				return {
					baseUrl: baseUrl.endsWith("/v1") ? baseUrl : `${baseUrl}/v1`,
					model,
				}
			}
		}
	} catch {
		// StateManager not ready yet
	}
	return undefined
}

function cleanCompletion(raw: string): string {
	let text = raw.replace(/^```[\w-]*\r?\n?/, "").replace(/\r?\n?```$/, "")
	// Trim leading newline if model started on a fresh line unnecessarily
	text = text.replace(/^\r?\n/, "")
	return text
}

/**
 * Registers an offline-friendly inline ghost-text completion provider backed by
 * the user's configured OpenAI-compatible, Ollama, or LM Studio endpoint.
 */
export function registerAstraNovaInlineAutocomplete(): vscode.Disposable {
	const provider: vscode.InlineCompletionItemProvider = {
		async provideInlineCompletionItems(
			document: vscode.TextDocument,
			position: vscode.Position,
			context: vscode.InlineCompletionContext,
			token: vscode.CancellationToken,
		): Promise<vscode.InlineCompletionItem[] | undefined> {
			if (document.uri.scheme !== "file" && document.uri.scheme !== "untitled") {
				return undefined
			}
			const cfg = vscode.workspace.getConfiguration("astranova")
			if (!cfg.get<boolean>("inlineAutocomplete.enabled", true)) {
				return undefined
			}
			// Avoid noisy calls when a completion widget is already open unless explicitly invoked
			if (
				context.selectedCompletionInfo &&
				context.triggerKind === vscode.InlineCompletionTriggerKind.Automatic
			) {
				return undefined
			}

			const lineText = document.lineAt(position.line).text
			const linePrefix = lineText.slice(0, position.character)
			if (linePrefix.trim().length < 3) {
				return undefined
			}

			const endpoint = resolveAutocompleteEndpoint()
			if (!endpoint) {
				return undefined
			}

			const debounceMs = Math.max(150, Math.min(cfg.get<number>("inlineAutocomplete.debounceMs", DEFAULT_DEBOUNCE_MS), 2000))
			await new Promise<void>((resolve) => {
				const timer = setTimeout(resolve, debounceMs)
				token.onCancellationRequested(() => {
					clearTimeout(timer)
					resolve()
				})
			})
			if (token.isCancellationRequested) {
				return undefined
			}

			const startLine = Math.max(0, position.line - 24)
			const endLine = Math.min(document.lineCount - 1, position.line + 8)
			const prefix = document.getText(new vscode.Range(new vscode.Position(startLine, 0), position))
			const suffix = document.getText(
				new vscode.Range(position, new vscode.Position(endLine, document.lineAt(endLine).text.length)),
			)

			const abortController = new AbortController()
			const timeoutHandle = setTimeout(() => abortController.abort(), REQUEST_TIMEOUT_MS)
			const cancelSub = token.onCancellationRequested(() => abortController.abort())

			try {
				const url = endpoint.baseUrl.endsWith("/chat/completions")
					? endpoint.baseUrl
					: `${endpoint.baseUrl}/chat/completions`

				const response = await fetch(url, {
					method: "POST",
					signal: abortController.signal,
					headers: {
						"Content-Type": "application/json",
						...(endpoint.apiKey ? { Authorization: `Bearer ${endpoint.apiKey}` } : {}),
					},
					body: JSON.stringify({
						model: endpoint.model,
						temperature: 0.1,
						max_tokens: 96,
						messages: [
							{
								role: "system",
								content:
									"You are an inline code autocomplete engine. Output ONLY the exact code continuation to insert at <CURSOR> (no markdown fences, no explanation).",
							},
							{
								role: "user",
								content: `Language: ${document.languageId}\n\n${prefix}<CURSOR>${suffix}`,
							},
						],
					}),
				})

				if (!response.ok || token.isCancellationRequested) {
					return undefined
				}

				const payload = (await response.json()) as {
					choices?: Array<{ message?: { content?: string }; text?: string }>
				}
				const rawText = payload.choices?.[0]?.message?.content ?? payload.choices?.[0]?.text ?? ""
				const completion = cleanCompletion(rawText)
				if (!completion.trim()) {
					return undefined
				}

				return [new vscode.InlineCompletionItem(completion, new vscode.Range(position, position))]
			} catch (error) {
				if (!token.isCancellationRequested && !abortController.signal.aborted) {
					Logger.debug(`[InlineAutocomplete] Skipped: ${String(error)}`)
				}
				return undefined
			} finally {
				clearTimeout(timeoutHandle)
				cancelSub.dispose()
			}
		},
	}

	const providerRegistration = vscode.languages.registerInlineCompletionItemProvider({ pattern: "**" }, provider)

	// Status bar toggle for inline ghost-text autocomplete
	const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100)
	statusBar.command = "astranova.toggleInlineAutocomplete"
	const refreshStatusBar = () => {
		const enabled = vscode.workspace.getConfiguration("astranova").get<boolean>("inlineAutocomplete.enabled", true)
		statusBar.text = enabled ? "$(sparkle) AstraNova: On" : "$(circle-slash) AstraNova: Off"
		statusBar.tooltip = enabled
			? "AstraNova Inline Autocomplete is enabled (click to disable)"
			: "AstraNova Inline Autocomplete is disabled (click to enable)"
	}
	refreshStatusBar()
	statusBar.show()

	const configListener = vscode.workspace.onDidChangeConfiguration((e) => {
		if (e.affectsConfiguration("astranova.inlineAutocomplete.enabled")) {
			refreshStatusBar()
		}
	})

	const toggleCommand = vscode.commands.registerCommand("astranova.toggleInlineAutocomplete", async () => {
		const cfg = vscode.workspace.getConfiguration("astranova")
		const current = cfg.get<boolean>("inlineAutocomplete.enabled", true)
		await cfg.update("inlineAutocomplete.enabled", !current, vscode.ConfigurationTarget.Global)
		refreshStatusBar()
	})

	return vscode.Disposable.from(providerRegistration, statusBar, configListener, toggleCommand)
}
