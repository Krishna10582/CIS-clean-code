import { BooleanRequest } from "@shared/proto/cline/common"
import { VSCodeButton } from "@vscode/webview-ui-toolkit/react"
import { memo, useEffect, useState } from "react"
import ApiOptions from "@/components/settings/ApiOptions"
import { useExtensionState } from "@/context/ExtensionStateContext"
import { StateServiceClient } from "@/services/grpc-client"
import { validateApiConfiguration } from "@/utils/validate"

const WelcomeView = memo(() => {
	const { apiConfiguration, mode } = useExtensionState()
	const [apiErrorMessage, setApiErrorMessage] = useState<string | undefined>(undefined)

	const disableLetsGoButton = apiErrorMessage != null

	const handleSubmit = async () => {
		try {
			await StateServiceClient.setWelcomeViewCompleted(BooleanRequest.create({ value: true }))
		} catch (error) {
			console.error("Failed to update API configuration or complete welcome view:", error)
		}
	}

	useEffect(() => {
		setApiErrorMessage(validateApiConfiguration(mode, apiConfiguration))
	}, [apiConfiguration, mode])

	return (
		<div className="fixed inset-0 p-0 flex flex-col">
			<div className="h-full px-5 overflow-auto flex flex-col gap-2.5 pt-4">
				<h2 className="text-lg font-semibold">AI Chat Setup</h2>
				<p className="text-(--vscode-descriptionForeground)">
					Configure your local Ollama or self-hosted API provider to start chatting.
				</p>

				<div className="mt-2">
					<ApiOptions currentMode={mode} showModelOptions={false} />
					<VSCodeButton className="mt-2 w-full" disabled={disableLetsGoButton} onClick={handleSubmit}>
						Start Chatting
					</VSCodeButton>
				</div>
			</div>
		</div>
	)
})

export default WelcomeView
