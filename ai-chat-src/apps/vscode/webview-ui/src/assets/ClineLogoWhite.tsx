import { SVGProps } from "react"

/**
 * White logo for dark surfaces.
 * AstraNova mark: a four-point nova star circled by a dashed orbit.
 */
const ClineLogoWhite = (props: SVGProps<SVGSVGElement>) => {
	return (
		<svg fill="none" height="50" role="img" viewBox="0 0 113 113" width="50" xmlns="http://www.w3.org/2000/svg" {...props}>
			<title>AstraNova</title>
			<circle cx="56.5" cy="56.5" r="53" fill="none" stroke={"white"} strokeWidth="2.6" strokeDasharray="5 9" strokeLinecap="round" opacity={0.55} />
			<path d="M56.5 10.5C60.59 37.05 75.95 52.41 102.5 56.5C75.95 60.59 60.59 75.95 56.5 102.5C52.41 75.95 37.05 60.59 10.5 56.5C37.05 52.41 52.41 37.05 56.5 10.5Z" fill={"white"} />
			<circle cx="56.5" cy="56.5" r="6" fill="var(--vscode-editor-background, #0b0b12)" />
		</svg>
	)
}

export default ClineLogoWhite
