import { SVGProps } from "react"
import type { Environment } from "../../../src/shared/config-types"
import { getEnvironmentColor } from "../utils/environmentColors"

/**
 * Seasonal variant (kept for compatibility; renders the standard mark).
 * AstraNova mark: a four-point nova star circled by a dashed orbit.
 */
const ClineLogoSanta = (props: SVGProps<SVGSVGElement> & { environment?: Environment }) => {
	const { environment, ...svgProps } = props
	const fillColor = environment ? getEnvironmentColor(environment) : "var(--vscode-icon-foreground)"

	return (
		<svg fill="none" height="50" role="img" viewBox="0 0 113 113" width="50" xmlns="http://www.w3.org/2000/svg" {...svgProps}>
			<title>AstraNova</title>
			<circle cx="56.5" cy="56.5" r="53" fill="none" stroke={fillColor} strokeWidth="2.6" strokeDasharray="5 9" strokeLinecap="round" opacity={0.55} />
			<path d="M56.5 10.5C60.59 37.05 75.95 52.41 102.5 56.5C75.95 60.59 60.59 75.95 56.5 102.5C52.41 75.95 37.05 60.59 10.5 56.5C37.05 52.41 52.41 37.05 56.5 10.5Z" fill={fillColor} />
			<circle cx="56.5" cy="56.5" r="6" fill="var(--vscode-editor-background, #0b0b12)" />
		</svg>
	)
}

export default ClineLogoSanta
