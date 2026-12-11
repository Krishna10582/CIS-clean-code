import { StringRequest } from "@shared/proto/cline/common"
import { DeleteSkillRequest, RuleFileRequest } from "@shared/proto/index.cline"
import { REMOTE_URI_SCHEME } from "@shared/remote-config/constants"
import { EyeIcon, InfoIcon, PenIcon, Trash2Icon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { FileServiceClient } from "@/services/grpc-client"

function isWin32Path(filePath: string): boolean {
	return /^[a-zA-Z]:\\/.test(filePath)
}

function splitPath(filePath: string): string[] {
	const win32 = isWin32Path(filePath)
	return filePath.split(win32 ? "\\" : "/")
}

function getDisplayNameFromPath(filePath: string): string {
	const parts = splitPath(filePath)
	return parts.at(-1) || filePath
}

function getSkillDisplayNameFromSkillMdPath(filePath: string): string {
	const parts = splitPath(filePath)
	const displayName = getDisplayNameFromPath(filePath)
	// Path is like /path/to/skill-name/SKILL.md, we want skill-name
	return parts.at(-2) || displayName
}

const NSE_PRESET_DETAILS: Record<string, { title: string; description: string }> = {
	"nse-airgap-offline.md": {
		title: "NSE Air-Gapped / Offline Policy",
		description: "Blocks external CDNs, Google Fonts, telemetry, and public URLs; enforces local bundled assets.",
	},
	"nse-db-sql-safety.md": {
		title: "NSE Database & SQL Safety",
		description: "Enforces parameterized bind queries (Oracle/DuckDB/SQL), bans SELECT *, and requires safe connection cleanup.",
	},
	"nse-secret-hygiene.md": {
		title: "NSE Secret & Credential Hygiene",
		description: "Prevents hardcoded passwords, API keys, JWTs, or DSNs; enforces env/config loading and masked logs.",
	},
	"nse-audit-logging.md": {
		title: "NSE Production Error & Audit Logging",
		description: "Replaces raw print()/console.log() with structured audit logging and explicit, safe exception handling.",
	},
	"nse-pr-check.md": {
		title: "/nse-pr-check — Pre-Commit & PR Audit",
		description: "Checks changes for secrets, external URLs, SQL risks, and missing error handling, then drafts a PR summary.",
	},
	"nse-sql-audit.md": {
		title: "/nse-sql-audit — Oracle & DuckDB SQL Audit",
		description: "Audits SQL queries for injection risks, missing bind variables, SELECT *, and unclosed connections.",
	},
	"nse-gen-tests.md": {
		title: "/nse-gen-tests — Offline Unit Test Generator",
		description: "Generates pytest/jest/vitest unit tests with edge cases and local mocks (zero network calls).",
	},
	"nse-onboard.md": {
		title: "/nse-onboard — Codebase & Module Explainer",
		description: "Explains a file or module in plain English: purpose, inputs/outputs, DB calls, and compliance risks.",
	},
	"nse-cis-remediation": {
		title: "NSE CIS & Air-Gap Remediation",
		description: "Playbook for replacing external CDNs, fonts, and URLs with local bundles and fixing hardcoded secrets.",
	},
	"nse-oracle-duckdb-tuning": {
		title: "NSE Oracle & DuckDB Performance",
		description: "Playbook for bind variables, batch inserts, partitioning, and memory-safe analytics on market datasets.",
	},
	"nse-offline-packaging": {
		title: "NSE Offline Packaging & Deployment",
		description: "Checklist for bundling Python/Node apps with zero public internet dependencies for NSE servers.",
	},
}

const RuleRow: React.FC<{
	rulePath: string
	enabled: boolean
	isGlobal: boolean
	ruleType: string
	toggleRule: (rulePath: string, enabled: boolean) => void
	isRemote?: boolean
	alwaysEnabled?: boolean
	description?: string
	onDeleteSkill?: () => void
}> = ({
	rulePath,
	enabled,
	isGlobal,
	toggleRule,
	ruleType,
	isRemote = false,
	alwaysEnabled = false,
	description,
	onDeleteSkill,
}) => {
	const displayName = getDisplayNameFromPath(rulePath)
	const skillDisplayName = getSkillDisplayNameFromSkillMdPath(rulePath)

	// For remote rules, the rulePath is already the display name
	const finalDisplayName = isRemote ? rulePath : ruleType === "skill" ? skillDisplayName : displayName
	if (finalDisplayName === ".nse-presets-v1.lock") {
		return null
	}
	const presetInfo = NSE_PRESET_DETAILS[finalDisplayName]
	const rowTitle = presetInfo?.title ?? finalDisplayName
	const rowDescription = presetInfo?.description ?? description
	const isNsePreset = Boolean(presetInfo)
	const isDisabled = isRemote && alwaysEnabled

	const getRuleTypeIcon = () => {
		switch (ruleType) {
			case "cursor":
				return (
					<svg
						height="16"
						style={{ verticalAlign: "middle" }}
						viewBox="0 0 24 24"
						width="16"
						xmlns="http://www.w3.org/2000/svg">
						<g fill="none" stroke="currentColor" strokeWidth="1.2">
							<path d="M12 4L5 8l7 4 7-4-7-4z" fill="rgba(255,255,255,0.2)" />
							<path d="M5 8v8l7 4v-8L5 8z" fill="rgba(255,255,255,0.1)" />
							<path d="M19 8v8l-7 4v-8l7-4z" fill="rgba(255,255,255,0.15)" />
							<line x1="5" x2="12" y1="8" y2="12" />
							<line x1="12" x2="19" y1="12" y2="8" />
							<line x1="12" x2="12" y1="12" y2="20" />
						</g>
					</svg>
				)
			case "windsurf":
				return (
					<svg
						height="16"
						style={{ verticalAlign: "middle" }}
						viewBox="0 0 24 24"
						width="16"
						xmlns="http://www.w3.org/2000/svg">
						<g fill="currentColor" stroke="currentColor" strokeWidth="1">
							<path d="M6 18L16 5L14 18H6z" fill="currentColor" />
							<line strokeWidth="1.5" x1="14" x2="16" y1="18" y2="5" />
							<path d="M4 19h12c0.5 0 1-0.3 1-1s-0.3-1-1-1H4c-0.5 0-1 0.3-1 1s0.3 1 1 1z" fill="currentColor" />
							<line strokeWidth="1" x1="14" x2="16" y1="13" y2="9" />
						</g>
					</svg>
				)
			case "agents":
				return (
					<svg
						height="16"
						style={{ verticalAlign: "middle" }}
						viewBox="0 0 24 24"
						width="16"
						xmlns="http://www.w3.org/2000/svg">
						<g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5">
							<circle cx="12" cy="8" r="3" />
							<path d="M12 14c-4 0-6 2-6 4v2h12v-2c0-2-2-4-6-4z" />
						</g>
					</svg>
				)
			default:
				return null
		}
	}

	const getRemoteUriType = () => {
		if (ruleType === "workflow") return "workflow"
		if (ruleType === "skill") return "skill"
		return "rule"
	}

	const handleEditClick = () => {
		// For remote rules/workflows/skills, use the special remote:// URI format
		const filePath = isRemote ? `${REMOTE_URI_SCHEME}${getRemoteUriType()}/${rulePath}` : rulePath
		FileServiceClient.openFile(StringRequest.create({ value: filePath })).catch((err) =>
			console.error("Failed to open file:", err),
		)
	}

	const handleDeleteClick = () => {
		if (ruleType === "skill") {
			FileServiceClient.deleteSkillFile(
				DeleteSkillRequest.create({
					skillPath: rulePath,
					isGlobal,
				}),
			)
				.then(() => onDeleteSkill?.())
				.catch((err) => console.error("Failed to delete skill:", err))
		} else {
			FileServiceClient.deleteRuleFile(
				RuleFileRequest.create({
					rulePath,
					isGlobal,
					type: ruleType || "cline",
				}),
			).catch((err) => console.error("Failed to delete rule file:", err))
		}
	}

	return (
		<div className="mb-2">
			<div className="flex flex-col px-2.5 py-2 rounded bg-text-block-background border border-white/[0.04]">
				<div className="flex items-center">
					<span className="flex-1 overflow-hidden break-words whitespace-normal flex items-center mr-2" title={rulePath}>
						{getRuleTypeIcon() && <span className="mr-1.5">{getRuleTypeIcon()}</span>}
						{isNsePreset && (
							<span className="mr-1.5 px-1.5 py-0.2 rounded text-[9px] font-semibold tracking-wider uppercase bg-blue-500/20 text-blue-300 border border-blue-400/30 shrink-0">
								NSE
							</span>
						)}
						<span className="ph-no-capture font-medium text-[12.5px] leading-tight">{rowTitle}</span>
						{ruleType === "agents" && (
							<Tooltip>
								<TooltipTrigger asChild className="cursor-help">
									<InfoIcon className="ml-1.5 opacity-70 size-[0.85rem]" />
								</TooltipTrigger>
								<TooltipContent>
									Searches recursively for all AGENTS.md files in the workspace when a top-level AGENTS.md exists
								</TooltipContent>
							</Tooltip>
						)}
					</span>

					{/* Toggle Switch */}
					<div className="flex items-center space-x-2 gap-2 shrink-0">
						<Switch
							checked={enabled}
							className="mx-1"
							disabled={isDisabled}
							key={rulePath}
							onClick={() => toggleRule(rulePath, !enabled)}
							title={isDisabled ? "This rule is required and cannot be disabled" : undefined}
						/>
						<Button
							aria-label={isRemote ? `View ${ruleType} file` : `Edit ${ruleType} file`}
							onClick={handleEditClick}
							size="xs"
							title={isRemote ? `View ${ruleType} file (read-only)` : `Edit ${ruleType} file`}
							variant="icon">
							{isRemote ? <EyeIcon /> : <PenIcon />}
						</Button>
						<Button
							aria-label={`Delete ${ruleType} file`}
							disabled={isRemote}
							onClick={handleDeleteClick}
							size="xs"
							title={`Delete ${ruleType} file`}
							variant="icon">
							<Trash2Icon />
						</Button>
					</div>
				</div>
				{rowDescription && (
					<div className="text-[11px] text-description leading-snug mt-1 pr-2">{rowDescription}</div>
				)}
			</div>
		</div>
	)
}

export default RuleRow
