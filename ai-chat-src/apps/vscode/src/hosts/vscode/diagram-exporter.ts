import * as fs from "node:fs/promises"
import * as path from "node:path"
import * as vscode from "vscode"

export interface ExportDiagramPayload {
	type: "astranovaExportDiagram"
	format: "svg" | "png" | "pdf"
	svgText?: string
	dataUrl?: string
	width?: number
	height?: number
}

function decodeBase64DataUrl(dataUrl: string): Buffer {
	const idx = dataUrl.indexOf(",")
	const b64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl
	return Buffer.from(b64, "base64")
}

/**
 * Builds a minimal, standards-compliant single-page PDF 1.4 embedding a JPEG image
 * completely offline with zero external dependencies.
 */
function buildPdfFromJpeg(jpegBytes: Buffer, imgWidth: number, imgHeight: number): Buffer {
	const safeW = Math.max(1, Math.round(imgWidth))
	const safeH = Math.max(1, Math.round(imgHeight))
	// Fit onto landscape/portrait page in PDF points (max 842pt wide)
	const maxPt = 792
	const scale = Math.min(1, maxPt / Math.max(safeW, safeH))
	const pageW = Math.max(100, Math.round(safeW * scale))
	const pageH = Math.max(100, Math.round(safeH * scale))

	const objects: Buffer[] = []
	objects.push(Buffer.from("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n", "ascii"))
	objects.push(Buffer.from("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n", "ascii"))
	objects.push(
		Buffer.from(
			`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
			"ascii",
		),
	)

	const imgHeader = Buffer.from(
		`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${safeW} /Height ${safeH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
		"ascii",
	)
	const imgFooter = Buffer.from("\nendstream\nendobj\n", "ascii")
	objects.push(Buffer.concat([imgHeader, jpegBytes, imgFooter]))

	const drawCmd = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`
	objects.push(Buffer.from(`5 0 obj\n<< /Length ${drawCmd.length} >>\nstream\n${drawCmd}endstream\nendobj\n`, "ascii"))

	const header = Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "binary")
	const chunks: Buffer[] = [header]
	const offsets: number[] = [0]
	let cursor = header.length

	for (const obj of objects) {
		offsets.push(cursor)
		chunks.push(obj)
		cursor += obj.length
	}

	const xrefStart = cursor
	const xrefLines = [`xref`, `0 ${objects.length + 1}`, `0000000000 65535 f `]
	for (let i = 1; i < offsets.length; i++) {
		xrefLines.push(`${String(offsets[i]).padStart(10, "0")} 00000 n `)
	}
	const trailer = [
		...xrefLines,
		"trailer",
		`<< /Size ${objects.length + 1} /Root 1 0 R >>`,
		"startxref",
		String(xrefStart),
		"%%EOF",
		"",
	].join("\n")
	chunks.push(Buffer.from(trailer, "ascii"))

	return Buffer.concat(chunks)
}

/**
 * Saves a rendered Mermaid diagram from the webview to SVG, PNG, or PDF locally.
 */
export async function handleExportDiagram(payload: ExportDiagramPayload): Promise<void> {
	const ext = payload.format
	const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
	const defaultName = `astranova-architecture.${ext}`
	const defaultUri = workspaceRoot ? vscode.Uri.file(path.join(workspaceRoot, defaultName)) : undefined

	const filterLabel = ext.toUpperCase()
	const targetUri = await vscode.window.showSaveDialog({
		defaultUri,
		filters: { [filterLabel]: [ext] },
		saveLabel: `Export Diagram (${filterLabel})`,
	})
	if (!targetUri) {
		return
	}

	try {
		if (ext === "svg" && payload.svgText) {
			await fs.writeFile(targetUri.fsPath, payload.svgText, "utf8")
		} else if (ext === "png" && payload.dataUrl) {
			await fs.writeFile(targetUri.fsPath, decodeBase64DataUrl(payload.dataUrl))
		} else if (ext === "pdf" && payload.dataUrl) {
			const jpegBytes = decodeBase64DataUrl(payload.dataUrl)
			const pdfBuffer = buildPdfFromJpeg(jpegBytes, payload.width ?? 1800, payload.height ?? 1000)
			await fs.writeFile(targetUri.fsPath, pdfBuffer)
		} else {
			vscode.window.showErrorMessage(`AstraNova: Missing rendered diagram data for ${filterLabel} export.`)
			return
		}

		const action = await vscode.window.showInformationMessage(
			`AstraNova: Exported diagram to ${path.basename(targetUri.fsPath)}`,
			"Open File",
		)
		if (action === "Open File") {
			await vscode.commands.executeCommand("vscode.open", targetUri)
		}
	} catch (error) {
		vscode.window.showErrorMessage(`AstraNova: Failed to export ${filterLabel}: ${String(error)}`)
	}
}
