import { StringArray } from "@shared/proto/cline/common"
import { OpenAiModelsRequest } from "@shared/proto/cline/models"
import type { AxiosRequestConfig } from "axios"
import axios from "axios"
import { parseProviderId } from "@/sdk/model-catalog/provider-id"
import { getAxiosSettings } from "@/shared/net"
import { Logger } from "@/shared/services/Logger"
import { Controller } from ".."

function extractModelIds(payload: any): string[] {
	const list = Array.isArray(payload)
		? payload
		: Array.isArray(payload?.data)
			? payload.data
			: Array.isArray(payload?.models)
				? payload.models
				: []
	const ids: string[] = []
	for (const entry of list) {
		if (typeof entry === "string") {
			if (entry.trim()) {
				ids.push(entry.trim())
			}
			continue
		}
		const id = entry?.id ?? entry?.model ?? entry?.name
		if (typeof id === "string" && id.trim()) {
			ids.push(id.trim())
		}
	}
	return [...new Set<string>(ids)]
}

function getCandidateModelUrls(baseUrl: string): string[] {
	if (/\/models$/i.test(baseUrl)) {
		return [baseUrl]
	}
	const urls = [`${baseUrl}/models`]
	if (!/\/v\d+$/i.test(baseUrl)) {
		urls.push(`${baseUrl}/v1/models`)
	}
	return urls
}

/**
 * Fetches available models from an OpenAI-compatible API
 * @param controller The controller instance
 * @param request Request containing the base URL and API key
 * @returns Array of model names
 */
export async function refreshOpenAiModels(controller: Controller, request: OpenAiModelsRequest): Promise<StringArray> {
	try {
		const providerConfig = controller.getProviderConfigStore().read(parseProviderId(request.providerId || "openai"))
		// Trailing slashes would produce "<baseUrl>//models", which many
		// servers reject even though chat completions still work (the AI SDK
		// normalizes the base URL for those). Prefer live request values over
		// persisted config so typing/pasting in the UI fetches immediately.
		const baseUrl = (request.baseUrl?.trim() || providerConfig.baseUrl?.trim() || "").replace(/\/+$/, "")
		const apiKey = request.apiKey?.trim() || providerConfig.apiKey

		if (!baseUrl || !URL.canParse(baseUrl)) {
			return StringArray.create({ values: [] })
		}

		const config: AxiosRequestConfig = {
			headers: {
				...(providerConfig.headers ?? {}),
				...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
			},
		}

		const axiosSettings = getAxiosSettings()
		let lastError: unknown
		for (const url of getCandidateModelUrls(baseUrl)) {
			try {
				const response = await axios.get(url, { ...config, ...axiosSettings })
				const models = extractModelIds(response.data)
				if (models.length > 0) {
					return StringArray.create({ values: models })
				}
			} catch (error) {
				lastError = error
			}
		}

		if (lastError) {
			Logger.error("Error fetching OpenAI models:", lastError)
		}
		return StringArray.create({ values: [] })
	} catch (error) {
		Logger.error("Error fetching OpenAI models:", error)
		return StringArray.create({ values: [] })
	}
}
