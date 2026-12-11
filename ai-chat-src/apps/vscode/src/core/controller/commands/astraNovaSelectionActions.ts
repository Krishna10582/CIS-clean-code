import { getFileMentionFromPath } from "@/core/mentions"
import { HostProvider } from "@/hosts/host-provider"
import { CommandContext, Empty } from "@/shared/proto/index.cline"
import { ShowMessageType } from "@/shared/proto/index.host"
import { Controller } from "../index"

type SelectionActionKind = "tests" | "security"

const ACTION_PROMPTS: Record<SelectionActionKind, { emptyMsg: string; instruction: string }> = {
	tests: {
		emptyMsg: "Please select some code to generate unit tests for.",
		instruction:
			"Generate comprehensive unit tests (covering normal cases, edge cases, and error handling) for the following code",
	},
	security: {
		emptyMsg: "Please select some code to run a security check on.",
		instruction:
			"Perform a thorough security review (checking for injection, auth/access control issues, secret exposure, unsafe I/O, and input validation) on the following code",
	},
}

/**
 * Runs a structured AstraNova AI action on the currently selected editor code.
 */
export async function runAstraNovaSelectionAction(
	controller: Controller,
	request: CommandContext,
	kind: SelectionActionKind,
): Promise<Empty> {
	const spec = ACTION_PROMPTS[kind]
	if (!request.selectedText?.trim()) {
		HostProvider.window.showMessage({
			type: ShowMessageType.INFORMATION,
			message: spec.emptyMsg,
		})
		return {}
	}

	const fileMention = await getFileMentionFromPath(request.filePath || "")
	const prompt = `${spec.instruction} from ${fileMention}:\n\`\`\`${request.language}\n${request.selectedText}\n\`\`\``
	await controller.initTask(prompt)
	return {}
}
