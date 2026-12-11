import { StringRequest } from "@shared/proto/cline/common"
import { VSCodeButton } from "@vscode/webview-ui-toolkit/react"
import mermaid from "mermaid"
import { useEffect, useRef, useState } from "react"
import styled from "styled-components"
import { PLATFORM_CONFIG } from "@/config/platform.config"
import { FileServiceClient } from "@/services/grpc-client"
import { useDebounceEffect } from "@/utils/useDebounceEffect"

const MERMAID_THEME = {
	background: "#1e1e1e", // VS Code dark theme background
	textColor: "#ffffff", // Main text color
	mainBkg: "#2d2d2d", // Background for nodes
	nodeBorder: "#888888", // Border color for nodes
	lineColor: "#cccccc", // Lines connecting nodes
	primaryColor: "#3c3c3c", // Primary color for highlights
	primaryTextColor: "#ffffff", // Text in primary colored elements
	primaryBorderColor: "#888888",
	secondaryColor: "#2d2d2d", // Secondary color for alternate elements
	tertiaryColor: "#454545", // Third color for special elements

	// Class diagram specific
	classText: "#ffffff",

	// State diagram specific
	labelColor: "#ffffff",

	// Sequence diagram specific
	actorLineColor: "#cccccc",
	actorBkg: "#2d2d2d",
	actorBorder: "#888888",
	actorTextColor: "#ffffff",

	// Flow diagram specific
	fillType0: "#2d2d2d",
	fillType1: "#3c3c3c",
	fillType2: "#454545",
}

mermaid.initialize({
	startOnLoad: false,
	securityLevel: "loose",
	theme: "dark",
	flowchart: {
		htmlLabels: false,
		useMaxWidth: false,
		padding: 24,
		nodeSpacing: 40,
		rankSpacing: 50,
	},
	themeVariables: {
		...MERMAID_THEME,
		fontSize: "13px",
		fontFamily: "Arial, Helvetica, sans-serif",

		// Additional styling
		noteTextColor: "#ffffff",
		noteBkgColor: "#454545",
		noteBorderColor: "#888888",

		// Improve contrast for special elements
		critBorderColor: "#ff9580",
		critBkgColor: "#803d36",

		// Task diagram specific
		taskTextColor: "#ffffff",
		taskTextOutsideColor: "#ffffff",
		taskTextLightColor: "#ffffff",

		// Numbers/sections
		sectionBkgColor: "#2d2d2d",
		sectionBkgColor2: "#3c3c3c",

		// Alt sections in sequence diagrams
		altBackground: "#2d2d2d",

		// Links
		linkColor: "#6cb6ff",

		// Borders and lines
		compositeBackground: "#2d2d2d",
		compositeBorder: "#888888",
		titleColor: "#ffffff",
	},
})

interface MermaidBlockProps {
	code: string
}

function sanitizeMermaidCode(raw: string): string {
	let cleaned = raw.trim()
	// Strip accidental markdown fences
	cleaned = cleaned.replace(/^```(?:mermaid)?\s*\r?\n/i, "").replace(/\r?\n```\s*$/i, "")
	// Normalize `subgraph ID ["Title"]` -> `subgraph ID["Title"]`
	cleaned = cleaned.replace(/^(\s*subgraph\s+[A-Za-z0-9_-]+)\s+\[/gm, "$1[")
	// Auto-quote unquoted rectangular node labels like ID[Label with (parens) & spaces]
	cleaned = cleaned.replace(
		/(\b[A-Za-z0-9_-]+)\[([^"[\]()\n][^\]\n]*)\]/g,
		(_match, id: string, label: string) => `${id}["${label.replace(/"/g, "'")}"]`,
	)
	return cleaned
}

export default function MermaidBlock({ code }: MermaidBlockProps) {
	const containerRef = useRef<HTMLDivElement>(null)
	const [isLoading, setIsLoading] = useState(false)
	const [renderError, setRenderError] = useState<string | null>(null)
	const [exportStatus, setExportStatus] = useState<string | null>(null)

	// 1) Whenever `code` changes, mark that we need to re-render a new chart
	useEffect(() => {
		setIsLoading(true)
		setRenderError(null)
		setExportStatus(null)
	}, [code])

	// 2) Debounce the actual parse/render
	useDebounceEffect(
		() => {
			if (containerRef.current) {
				containerRef.current.innerHTML = ""
			}
			const sanitized = sanitizeMermaidCode(code)
			const tryRender = async (source: string) => {
				const isValid = await mermaid.parse(source, { suppressErrors: true })
				if (!isValid) {
					throw new Error("Invalid or incomplete Mermaid syntax")
				}
				const id = `mermaid-${Math.random().toString(36).substring(2)}`
				return mermaid.render(id, source)
			}

			tryRender(sanitized)
				.catch(() => tryRender(code))
				.then(({ svg }) => {
					if (containerRef.current) {
						containerRef.current.innerHTML = svg
						const svgEl = containerRef.current.querySelector("svg")
						if (svgEl) {
							fixMermaidClippedBoxes(svgEl)
						}
						setRenderError(null)
					}
				})
				.catch((err) => {
					console.warn("Mermaid parse/render failed:", err)
					setRenderError(err instanceof Error ? err.message : "Mermaid syntax error")
				})
				.finally(() => {
					setIsLoading(false)
				})
		},
		400, // Delay 400ms
		[code], // Dependencies for scheduling
	)

	/**
	 * Called when user clicks the rendered diagram.
	 * Converts the <svg> to a PNG and sends it to the extension.
	 */
	const handleClick = async () => {
		if (!containerRef.current) {
			return
		}
		const svgEl = containerRef.current.querySelector("svg")
		if (!svgEl) {
			return
		}

		try {
			const pngDataUrl = await svgToPng(svgEl)
			FileServiceClient.openImage(StringRequest.create({ value: pngDataUrl })).catch((err) =>
				console.error("Failed to open image:", err),
			)
		} catch (err) {
			console.error("Error converting SVG to PNG:", err)
		}
	}

	const handleCopyCode = async () => {
		try {
			await navigator.clipboard.writeText(code)
		} catch (err) {
			console.error("Copy failed", err)
		}
	}

	const handleExport = async (format: "svg" | "png" | "pdf") => {
		const svgEl = containerRef.current?.querySelector("svg")
		if (!svgEl) {
			setExportStatus("Diagram is not rendered yet — cannot export.")
			return
		}
		setExportStatus(null)
		try {
			if (format === "svg") {
				const svgClone = svgEl.cloneNode(true) as SVGElement
				if (!svgClone.getAttribute("xmlns")) {
					svgClone.setAttribute("xmlns", "http://www.w3.org/2000/svg")
				}
				const svgText = new XMLSerializer().serializeToString(svgClone)
				PLATFORM_CONFIG.postMessage({ type: "astranovaExportDiagram", format: "svg", svgText } as never)
				setExportStatus("Saving SVG...")
				return
			}
			const mime = format === "pdf" ? "image/jpeg" : "image/png"
			const rendered = await svgToRaster(svgEl, mime)
			PLATFORM_CONFIG.postMessage({
				type: "astranovaExportDiagram",
				format,
				dataUrl: rendered.dataUrl,
				width: rendered.width,
				height: rendered.height,
			} as never)
			setExportStatus(`Saving ${format.toUpperCase()}...`)
		} catch (err) {
			console.error(`Failed to export ${format}:`, err)
			setExportStatus(`Export failed: ${err instanceof Error ? err.message : String(err)}`)
		}
	}

	return (
		<MermaidBlockContainer>
			{isLoading && <LoadingMessage>Generating mermaid diagram...</LoadingMessage>}
			<ButtonContainer>
				<ExportTextButton onClick={() => void handleExport("svg")} title="Export SVG">
					SVG
				</ExportTextButton>
				<ExportTextButton onClick={() => void handleExport("png")} title="Export PNG">
					PNG
				</ExportTextButton>
				<ExportTextButton onClick={() => void handleExport("pdf")} title="Export PDF">
					PDF
				</ExportTextButton>
				<StyledVSCodeButton aria-label="Copy Code" onClick={handleCopyCode} title="Copy Code">
					<span className="codicon codicon-copy"></span>
				</StyledVSCodeButton>
			</ButtonContainer>
			{exportStatus && <div className="text-[11px] text-description px-1 pt-1">{exportStatus}</div>}
			{renderError ? (
				<pre className="w-full overflow-x-auto p-3 pt-8 text-xs rounded bg-black/30 text-left whitespace-pre">{code}</pre>
			) : (
				<SvgContainer $isLoading={isLoading} onClick={handleClick} ref={containerRef} />
			)}
		</MermaidBlockContainer>
	)
}

function fixMermaidClippedBoxes(svgEl: SVGSVGElement): void {
	try {
		const nodes = svgEl.querySelectorAll<SVGGElement>("g.node")
		for (const node of nodes) {
			// Only adjust rectangular node backgrounds; skip cylinder/diamond <path> shapes
			const rect = node.querySelector<SVGRectElement>(":scope > rect.basic, :scope > rect.label-container")
			const label = node.querySelector<SVGGElement>("g.label")
			if (!rect || !label) continue

			const fo = label.querySelector<SVGForeignObjectElement>("foreignObject")
			if (fo) {
				fo.style.overflow = "visible"
			}

			const lBox = label.getBBox()
			const padX = 24
			const padY = 18
			const neededW = lBox.width + padX * 2
			const neededH = lBox.height + padY * 2
			const curW = Number(rect.getAttribute("width") || 0)
			const curH = Number(rect.getAttribute("height") || 0)

			if (neededW > curW) {
				rect.setAttribute("x", String(-neededW / 2))
				rect.setAttribute("width", String(neededW))
			}
			if (neededH > curH) {
				rect.setAttribute("y", String(-neededH / 2))
				rect.setAttribute("height", String(neededH))
			}
		}

		// Expand overall SVG viewBox so wide clusters and borders never clip at edges
		const vb = svgEl.getAttribute("viewBox")?.split(/\s+/).map(Number)
		if (vb && vb.length === 4 && vb.every(Number.isFinite)) {
			svgEl.setAttribute("viewBox", `${vb[0] - 28} ${vb[1] - 24} ${vb[2] + 56} ${vb[3] + 48}`)
		}
	} catch {
		// Ignore measurement errors on hidden containers
	}
}

async function svgToPng(svgEl: SVGElement): Promise<string> {
	const result = await svgToRaster(svgEl, "image/png")
	return result.dataUrl
}

async function svgToRaster(
	svgEl: SVGElement,
	mimeType: "image/png" | "image/jpeg",
): Promise<{ dataUrl: string; width: number; height: number }> {
	// Clone the SVG to avoid modifying the original
	const svgClone = svgEl.cloneNode(true) as SVGElement

	// Get the original viewBox
	const viewBox = svgClone.getAttribute("viewBox")?.split(" ").map(Number) || []
	const originalWidth = viewBox[2] || svgClone.clientWidth || 800
	const originalHeight = viewBox[3] || svgClone.clientHeight || 600

	const editorWidth = 2_400
	const scale = editorWidth / originalWidth
	const scaledHeight = Math.max(100, Math.round(originalHeight * scale))

	// Update SVG dimensions and embed matching font style so text never clips
	svgClone.style.maxWidth = "none"
	svgClone.setAttribute("width", `${editorWidth}`)
	svgClone.setAttribute("height", `${scaledHeight}`)
	const styleEl = document.createElementNS("http://www.w3.org/2000/svg", "style")
	styleEl.textContent = `text, tspan { font-family: Arial, Helvetica, sans-serif !important; }`
	svgClone.insertBefore(styleEl, svgClone.firstChild)

	const serializer = new XMLSerializer()
	const svgString = serializer.serializeToString(svgClone)
	const encoder = new TextEncoder()
	const bytes = encoder.encode(svgString)
	const base64 = btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))
	const svgDataUrl = `data:image/svg+xml;base64,${base64}`

	const padding = 48
	const canvas = document.createElement("canvas")
	canvas.width = editorWidth + padding * 2
	canvas.height = scaledHeight + padding * 2

	return new Promise((resolve, reject) => {
		const img = new Image()
		img.onload = () => {
			const ctx = canvas.getContext("2d")
			if (!ctx) {
				return reject("Canvas context not available")
			}

			// Fill background with Mermaid's dark theme background color
			ctx.fillStyle = MERMAID_THEME.background
			ctx.fillRect(0, 0, canvas.width, canvas.height)

			ctx.imageSmoothingEnabled = true
			ctx.imageSmoothingQuality = "high"

			ctx.drawImage(img, padding, padding, editorWidth, scaledHeight)
			resolve({
				dataUrl: canvas.toDataURL(mimeType, mimeType === "image/jpeg" ? 0.95 : 1.0),
				width: canvas.width,
				height: canvas.height,
			})
		}
		img.onerror = reject
		img.src = svgDataUrl
	})
}

const MermaidBlockContainer = styled.div`
	position: relative;
	margin: 8px 0;
`

const ButtonContainer = styled.div`
	position: absolute;
	top: 8px;
	right: 8px;
	z-index: 1;
	display: flex;
	align-items: center;
	gap: 4px;
	opacity: 0.75;
	transition: opacity 0.2s ease;

	&:hover {
		opacity: 1;
	}
`

const ExportTextButton = styled(VSCodeButton)`
	padding: 2px 6px;
	height: 24px;
	min-width: unset;
	font-size: 10px;
	font-weight: 600;
	background-color: var(--vscode-button-secondaryBackground);
	color: var(--vscode-button-secondaryForeground);
	border: 1px solid var(--vscode-button-border);
	border-radius: 3px;

	&:hover {
		background-color: var(--vscode-button-secondaryHoverBackground);
	}
`

const LoadingMessage = styled.div`
	padding: 8px 0;
	color: var(--vscode-descriptionForeground);
	font-style: italic;
	font-size: 0.9em;
`

interface SvgContainerProps {
	$isLoading: boolean
}

const SvgContainer = styled.div<SvgContainerProps>`
	opacity: ${(props) => (props.$isLoading ? 0.3 : 1)};
	min-height: 20px;
	transition: opacity 0.2s ease;
	cursor: pointer;
	display: flex;
	justify-content: center;
	overflow-x: auto;
	max-width: 100%;
`

const StyledVSCodeButton = styled(VSCodeButton)`
	padding: 4px;
	height: 24px;
	width: 24px;
	min-width: unset;
	background-color: var(--vscode-button-secondaryBackground);
	color: var(--vscode-button-secondaryForeground);
	border: 1px solid var(--vscode-button-border);
	border-radius: 3px;
	display: flex;
	align-items: center;
	justify-content: center;
	transition: all 0.2s ease;

	.codicon {
		font-size: 14px;
	}

	&:hover {
		background-color: var(--vscode-button-secondaryHoverBackground);
		border-color: var(--vscode-button-border);
		transform: translateY(-1px);
		box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
	}

	&:active {
		transform: translateY(0);
		box-shadow: none;
	}
`
