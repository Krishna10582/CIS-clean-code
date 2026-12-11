import type { ClineMessage } from "@shared/ExtensionMessage"
import { memo, useEffect, useMemo, useState } from "react"
import { ThinkingRow } from "./ThinkingRow"
import { buildThinkingTitle, deriveThinkingStatus } from "./thinkingStatus"

interface ThinkingStatusRowProps {
	clineMessages: ClineMessage[]
}

/**
 * The "waiting on the model" row: AstraNova loader + a live status line
 * ("Analyzing App.tsx... · 12s"). Only used while no reasoning text has
 * streamed yet; once reasoning arrives the normal ThinkingRow takes over.
 */
export const ThinkingStatusRow = memo(({ clineMessages }: ThinkingStatusRowProps) => {
	const [elapsed, setElapsed] = useState(0)

	useEffect(() => {
		const startedAt = Date.now()
		const id = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000)
		return () => clearInterval(id)
	}, [])

	const status = useMemo(() => deriveThinkingStatus(clineMessages), [clineMessages])
	const title = buildThinkingTitle(status, elapsed)

	return <ThinkingRow isExpanded={false} isStreaming={true} isVisible={true} showChevron={false} showTitle={true} title={title} />
})

ThinkingStatusRow.displayName = "ThinkingStatusRow"
