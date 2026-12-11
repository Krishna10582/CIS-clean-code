import { TooltipContent, TooltipTrigger } from "@radix-ui/react-tooltip"
import { OpenAiModelsRequest } from "@shared/proto/cline/models"
import type { Mode } from "@shared/storage/types"
import { VSCodeButton, VSCodeDropdown, VSCodeOption } from "@vscode/webview-ui-toolkit/react"
import { useCallback, useEffect, useRef, useState } from "react"
import { Tooltip } from "@/components/ui/tooltip"
import { useExtensionState } from "@/context/ExtensionStateContext"
import { useDynamicProviderSelection } from "@/hooks/useDynamicProviderSelection"
import { fromProtobufProviderModelOverrides, type ProviderModelOverrides, useProviderConfig } from "@/hooks/useProviderConfig"
import { ModelsServiceClient } from "@/services/grpc-client"
import { ApiKeyField } from "../common/ApiKeyField"
import { DebouncedTextField } from "../common/DebouncedTextField"
import { DropdownContainer } from "../common/ModelSelector"
import { useApiConfigurationHandlers } from "../utils/useApiConfigurationHandlers"
import { useProviderApiKeyField } from "../utils/useProviderApiKeyField"

/**
 * Props for the OpenAICompatibleProvider component
 */
interface OpenAICompatibleProviderProps {
	providerId: string
	showModelOptions: boolean
	isPopup?: boolean
	currentMode: Mode
}

const MODELS_CACHE_PREFIX = "astranova.openaiCompatible.models:"

function normalizeCacheUrl(baseUrl?: string): string {
	return (baseUrl ?? "").trim().replace(/\/+$/, "")
}

function readCachedModels(baseUrl?: string): string[] {
	const key = normalizeCacheUrl(baseUrl)
	if (!key || typeof window === "undefined") {
		return []
	}
	try {
		const raw = window.localStorage?.getItem(`${MODELS_CACHE_PREFIX}${key}`)
		if (!raw) {
			return []
		}
		const parsed = JSON.parse(raw)
		return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string" && v.length > 0) : []
	} catch {
		return []
	}
}

function writeCachedModels(baseUrl: string, models: string[]): void {
	const key = normalizeCacheUrl(baseUrl)
	if (!key || typeof window === "undefined" || models.length === 0) {
		return
	}
	try {
		window.localStorage?.setItem(`${MODELS_CACHE_PREFIX}${key}`, JSON.stringify(models))
	} catch {
		// Ignore quota / sandboxed storage errors
	}
}

/**
 * The OpenAI Compatible provider configuration component
 */
export const OpenAICompatibleProvider = ({
	providerId,
	showModelOptions: _showModelOptions,
	isPopup: _isPopup,
	currentMode,
}: OpenAICompatibleProviderProps) => {
	const { apiConfiguration, remoteConfigSettings } = useExtensionState()
	const { handleModeFieldChange } = useApiConfigurationHandlers()
	const { config, write, commitSelection } = useProviderConfig(providerId)

	const [isCustomOpenAiModelEntryVisible, setIsCustomOpenAiModelEntryVisible] = useState(false)
	const [availableOpenAiModels, setAvailableOpenAiModels] = useState<string[]>([])
	const [isRefreshingOpenAiModels, setIsRefreshingOpenAiModels] = useState(false)
	const [openAiModelsError, setOpenAiModelsError] = useState<string | undefined>(undefined)
	// Only the built-in "openai" provider stores its API key in the legacy
	// ApiConfiguration field; custom providers keep it in their per-provider
	// config (available only as a masked length), so there is no plaintext key
	// to seed the model-refresh request with.
	const legacyOpenAiApiKey = providerId === "openai" ? apiConfiguration?.openAiApiKey || "" : ""
	const latestOpenAiBaseUrlRef = useRef(config?.baseUrl || "")
	const latestOpenAiApiKeyRef = useRef(legacyOpenAiApiKey)
	const openAiModelsRequestRef = useRef(0)

	useEffect(() => {
		latestOpenAiBaseUrlRef.current = config?.baseUrl || ""
	}, [config?.baseUrl])

	useEffect(() => {
		latestOpenAiApiKeyRef.current = legacyOpenAiApiKey
	}, [legacyOpenAiApiKey])

	const handleProviderConfigWriteError = useCallback((fieldName: string, error: unknown) => {
		console.error(`Failed to update OpenAI Compatible ${fieldName}:`, error)
	}, [])

	// Built-in "openai" persists model selection to its legacy ApiConfiguration
	// fields; custom/unknown providers persist via their per-provider committed
	// selection. Prefer the committed selection and fall back to the legacy
	// fields so the built-in provider keeps working unchanged.
	const isOpenAiProvider = providerId === "openai" || providerId === "openai-compatible"
	const { selectedModelId: legacySelectedModelId } = useDynamicProviderSelection(
		providerId,
		apiConfiguration,
		currentMode,
	)
	const committedSelection = currentMode === "plan" ? config?.planSelection : config?.actSelection
	const selectedModelId = committedSelection?.modelId ?? legacySelectedModelId
	const selectedModelOverrides = fromProtobufProviderModelOverrides(committedSelection?.overrides) ?? {}
	// Plan and Act have independent selections, so each mode gets its own
	// pending accumulator: a pending commit in one mode must never become
	// the base (or the model id) for an edit in the other mode, and a round
	// trip to the other mode must not disturb this mode's pending state.
	// Slots start empty; the reseed effect below fills a mode's slot before
	// it can be edited.
	const selectedModelOverridesRef = useRef<Record<Mode, PendingModelSelection>>({
		plan: { modelId: undefined, overrides: {} },
		act: { modelId: undefined, overrides: {} },
	})

	// Counts commits whose commit+read-back round-trip has not finished yet,
	// per mode.
	const pendingCommitsRef = useRef<Record<Mode, number>>({ plan: 0, act: 0 })

	useEffect(() => {
		// Do not reseed the pending-override accumulator from server state
		// while this mode's commits are in flight: an earlier commit's
		// read-back can land after a later local edit, and reseeding from
		// that stale snapshot would silently drop the already-committed
		// newer field.
		if (pendingCommitsRef.current[currentMode] > 0) {
			return
		}
		selectedModelOverridesRef.current[currentMode] = { modelId: selectedModelId, overrides: selectedModelOverrides }
	}, [committedSelection?.overrides, selectedModelId, currentMode])

	const commitOpenAiSelection = useCallback(
		(modelId: string, overrides?: ProviderModelOverrides) => {
			if (!modelId.trim()) {
				return
			}

			const mode = currentMode
			pendingCommitsRef.current[mode] += 1
			void commitSelection(mode, {
				providerId,
				modelId,
				...(overrides !== undefined ? { overrides } : {}),
			})
				.catch((error) => handleProviderConfigWriteError("model selection", error))
				.finally(() => {
					pendingCommitsRef.current[mode] -= 1
				})
		},
		[commitSelection, currentMode, handleProviderConfigWriteError, providerId],
	)

	// Debounced function to refresh OpenAI models (prevents excessive API calls while typing)
	const debounceTimerRef = useRef<NodeJS.Timeout | null>(null)

	useEffect(() => {
		return () => {
			if (debounceTimerRef.current) {
				clearTimeout(debounceTimerRef.current)
			}
			openAiModelsRequestRef.current += 1
		}
	}, [])

	const [hasFetchedModels, setHasFetchedModels] = useState(false)

	const refreshOpenAiModels = useCallback(
		async (baseUrl?: string, apiKey?: string) => {
			const trimmedBaseUrl = baseUrl?.trim()
			const requestId = openAiModelsRequestRef.current + 1
			openAiModelsRequestRef.current = requestId

			if (!trimmedBaseUrl) {
				setAvailableOpenAiModels([])
				setOpenAiModelsError(undefined)
				setIsRefreshingOpenAiModels(false)
				setHasFetchedModels(false)
				return
			}

			const cached = readCachedModels(trimmedBaseUrl)
			if (cached.length > 0) {
				setAvailableOpenAiModels(cached)
			}

			setIsRefreshingOpenAiModels(true)
			setOpenAiModelsError(undefined)

			try {
				// providerId lets the host back the request with this provider's
				// stored API key and headers — the webview only sees a masked key
				// for custom providers, so it can't send the credential itself.
				const response = await ModelsServiceClient.refreshOpenAiModels(
					OpenAiModelsRequest.create({
						providerId,
						baseUrl: trimmedBaseUrl,
						apiKey,
					}),
				)

				if (openAiModelsRequestRef.current === requestId) {
					if (response.values.length > 0) {
						writeCachedModels(trimmedBaseUrl, response.values)
					}
					setAvailableOpenAiModels(response.values)
					setHasFetchedModels(true)
				}
			} catch (error) {
				console.error("Failed to refresh OpenAI models:", error)
				if (openAiModelsRequestRef.current === requestId) {
					if (cached.length === 0) {
						setAvailableOpenAiModels([])
					}
					setHasFetchedModels(true)
					setOpenAiModelsError(error instanceof Error ? error.message : String(error))
				}
			} finally {
				if (openAiModelsRequestRef.current === requestId) {
					setIsRefreshingOpenAiModels(false)
				}
			}
		},
		[providerId],
	)

	const debouncedRefreshOpenAiModels = useCallback(
		(baseUrl?: string, apiKey?: string) => {
			if (debounceTimerRef.current) {
				clearTimeout(debounceTimerRef.current)
			}

			debounceTimerRef.current = setTimeout(() => {
				void refreshOpenAiModels(baseUrl, apiKey)
			}, 500)
		},
		[refreshOpenAiModels],
	)

	useEffect(() => {
		void refreshOpenAiModels(config?.baseUrl, latestOpenAiApiKeyRef.current)
	}, [config?.baseUrl, refreshOpenAiModels])

	const handleOpenAiModelSelection = useCallback(
		(modelId: string) => {
			if (isOpenAiProvider) {
				handleModeFieldChange({ plan: "planModeOpenAiModelId", act: "actModeOpenAiModelId" }, modelId, currentMode)
			}
			// Model metadata here is user-authored (prices, context window,
			// capabilities), not catalog data, so it must survive a model-id
			// edit like it did when the legacy extension kept it in a single
			// id-independent blob. Recommit the displayed overrides under the
			// new id; otherwise an unknown id resolves to safe defaults whose
			// zero prices misbill paid requests as $0.
			const overrides = selectedModelOverridesRef.current[currentMode].overrides
			const hasOverrides = Object.keys(overrides).length > 0
			selectedModelOverridesRef.current[currentMode] = { modelId, overrides }
			commitOpenAiSelection(modelId, hasOverrides ? overrides : undefined)
		},
		[commitOpenAiSelection, currentMode, handleModeFieldChange, isOpenAiProvider],
	)

	useEffect(() => {
		if (
			config !== undefined &&
			availableOpenAiModels.length > 0 &&
			!selectedModelId?.trim() &&
			!isCustomOpenAiModelEntryVisible
		) {
			handleOpenAiModelSelection(availableOpenAiModels[0])
		}
	}, [availableOpenAiModels, config, handleOpenAiModelSelection, isCustomOpenAiModelEntryVisible, selectedModelId])

	const { savedApiKeyMask, handleApiKeyChange } = useProviderApiKeyField({
		apiKeyLength: config?.apiKeyLength,
		onApiKeyChange: (apiKey) => {
			latestOpenAiApiKeyRef.current = apiKey
			debouncedRefreshOpenAiModels(latestOpenAiBaseUrlRef.current, apiKey)
		},
		providerName: "OpenAI Compatible",
		write,
	})

	return (
		<div>
			<Tooltip>
				<TooltipTrigger>
					<div className="mb-2.5">
						<div className="flex items-center gap-2 mb-1">
							<span style={{ fontWeight: 500 }}>Base URL</span>
							{remoteConfigSettings?.openAiBaseUrl !== undefined && (
								<i className="codicon codicon-lock text-description text-sm" />
							)}
						</div>
						<DebouncedTextField
							disabled={remoteConfigSettings?.openAiBaseUrl !== undefined}
							initialValue={config?.baseUrl || ""}
							// Intentionally not gated on `config` having loaded:
							// write() works before the initial read resolves, and a
							// guard here would silently discard text typed right
							// after mount, which the late resync then wipes.
							onChange={(value) => {
								latestOpenAiBaseUrlRef.current = value
								void write({ baseUrl: value }).catch((error) => handleProviderConfigWriteError("base URL", error))
								debouncedRefreshOpenAiModels(value, latestOpenAiApiKeyRef.current)
							}}
							placeholder={"Enter base URL..."}
							style={{ width: "100%", marginBottom: 4 }}
							type="text"
						/>
						<div style={{ fontSize: "11px", color: "var(--vscode-descriptionForeground)", marginBottom: 8 }}>
							Example: https://api.openai.com/v1 or http://localhost:11434/v1
						</div>
					</div>
				</TooltipTrigger>
				<TooltipContent hidden={remoteConfigSettings?.openAiBaseUrl === undefined}>
					This setting is managed by your organization's remote configuration
				</TooltipContent>
			</Tooltip>

			<ApiKeyField initialValue={savedApiKeyMask} onChange={handleApiKeyChange} providerName="OpenAI Compatible" />

			<div className="flex items-center justify-between gap-2 mb-1">
				<label htmlFor="openai-compatible-model-picker">
					<span style={{ fontWeight: 500 }}>Model ID</span>
					{isRefreshingOpenAiModels && (
						<span style={{ fontSize: "12px", color: "var(--vscode-descriptionForeground)" }}> Fetching models…</span>
					)}
					{!isRefreshingOpenAiModels && availableOpenAiModels.length > 0 && (
						<span style={{ fontSize: "12px", color: "var(--vscode-descriptionForeground)" }}>
							{" "}
							({availableOpenAiModels.length} caught)
						</span>
					)}
				</label>
				<VSCodeButton
					appearance="secondary"
					disabled={isRefreshingOpenAiModels || !latestOpenAiBaseUrlRef.current.trim()}
					onClick={() => {
						void refreshOpenAiModels(latestOpenAiBaseUrlRef.current, latestOpenAiApiKeyRef.current)
					}}>
					{isRefreshingOpenAiModels ? "Fetching…" : "Fetch Models"}
				</VSCodeButton>
			</div>
			{openAiModelsError && <div role="alert">{openAiModelsError}</div>}
			{!isRefreshingOpenAiModels &&
				hasFetchedModels &&
				availableOpenAiModels.length === 0 &&
				!openAiModelsError &&
				latestOpenAiBaseUrlRef.current.trim() && (
					<div style={{ fontSize: "12px", color: "var(--vscode-descriptionForeground)", marginBottom: 6 }}>
						No models returned from /models — verify Base URL / API Key or enter Model ID manually below.
					</div>
				)}
			{availableOpenAiModels.length > 0 ? (
				<div
					style={{
						display: "flex",
						flexDirection: "column",
						gap: 8,
						marginBottom: 10,
					}}>
					<DropdownContainer className="dropdown-container">
						<VSCodeDropdown
							aria-label="Model ID"
							className="w-full"
							id="openai-compatible-model-picker"
							// Force VSCodeDropdown to re-initialize after async
							// model-list/selection hydration, otherwise it ignores the
							// value prop for dynamically rendered options.
							// https://github.com/microsoft/vscode-webview-ui-toolkit/issues/433
							key={`${selectedModelId ?? ""}:${isCustomOpenAiModelEntryVisible}:${availableOpenAiModels.join("\u0000")}`}
							onChange={(event) => {
								const modelId = (event.target as HTMLSelectElement).value
								if (modelId === "__custom__") {
									setIsCustomOpenAiModelEntryVisible(true)
									return
								}

								setIsCustomOpenAiModelEntryVisible(false)
								handleOpenAiModelSelection(modelId)
							}}
							value={selectedModelId && availableOpenAiModels.includes(selectedModelId) ? selectedModelId : ""}>
							{selectedModelId && !availableOpenAiModels.includes(selectedModelId) && (
								<VSCodeOption value="">{selectedModelId} (not in current list)</VSCodeOption>
							)}
							{availableOpenAiModels.map((modelId) => (
								<VSCodeOption className="break-words whitespace-normal max-w-full" key={modelId} value={modelId}>
									{modelId}
								</VSCodeOption>
							))}
							<VSCodeOption value="__custom__">Use custom model ID…</VSCodeOption>
						</VSCodeDropdown>
					</DropdownContainer>

					{(isCustomOpenAiModelEntryVisible ||
						(selectedModelId && !availableOpenAiModels.includes(selectedModelId))) && (
							<DebouncedTextField
								initialValue={selectedModelId || ""}
								onChange={(value) => handleOpenAiModelSelection(value)}
								placeholder={"Enter Model ID..."}
								style={{ width: "100%" }}>
								<span style={{ fontWeight: 500 }}>Custom Model ID</span>
							</DebouncedTextField>
						)}
				</div>
			) : (
				<DebouncedTextField
					initialValue={selectedModelId || ""}
					onChange={(value) => handleOpenAiModelSelection(value)}
					placeholder={"Enter Model ID..."}
					style={{ width: "100%", marginBottom: 10 }}
				/>
			)}
		</div>
	)
}

type PendingModelSelection = { modelId: string | undefined; overrides: ProviderModelOverrides }
