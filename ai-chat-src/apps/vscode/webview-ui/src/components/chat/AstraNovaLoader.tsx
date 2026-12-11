import { memo, useId } from "react"
import "./astranova-loader.css"

interface AstraNovaLoaderProps {
	/** Rendered width/height in px. */
	size?: number
	className?: string
	/** Accessible label announced by screen readers. */
	label?: string
}

/**
 * AstraNova working indicator: a black hole with a glowing, lensed 3D split
 * accretion disk, orbiting stars, and twinkling background stars.
 * Colors are fixed (not theme-dependent) so it reads on both dark and light
 * VS Code themes.
 */
export const AstraNovaLoader = memo(({ size = 20, className, label = "Working" }: AstraNovaLoaderProps) => {
	const uid = useId().replace(/:/g, "")
	const diskGrad = `an-disk-${uid}`
	const haloGrad = `an-halo-${uid}`
	const arcGrad = `an-arc-${uid}`

	return (
		<svg
			aria-label={label}
			className={`astranova-loader${className ? ` ${className}` : ""}`}
			height={size}
			role="img"
			style={{ width: size, height: size, minWidth: size, minHeight: size }}
			viewBox="0 0 64 64"
			width={size}
			xmlns="http://www.w3.org/2000/svg">
			<defs>
				<radialGradient cx="32" cy="32" gradientUnits="userSpaceOnUse" id={haloGrad} r="30">
					<stop offset="52%" stopColor="#7c5cff" stopOpacity="0" />
					<stop offset="78%" stopColor="#7c5cff" stopOpacity="0.38" />
					<stop offset="100%" stopColor="#7c5cff" stopOpacity="0" />
				</radialGradient>
				<linearGradient gradientUnits="userSpaceOnUse" id={diskGrad} x1="6" x2="58" y1="32" y2="32">
					<stop offset="0%" stopColor="#ff9a3c" />
					<stop offset="50%" stopColor="#ffd9a0" />
					<stop offset="100%" stopColor="#a78bfa" />
				</linearGradient>
				<linearGradient gradientUnits="userSpaceOnUse" id={arcGrad} x1="18" x2="46" y1="25" y2="25">
					<stop offset="0%" stopColor="#a78bfa" stopOpacity="0.25" />
					<stop offset="50%" stopColor="#ffe9c2" stopOpacity="0.95" />
					<stop offset="100%" stopColor="#ff9a3c" stopOpacity="0.25" />
				</linearGradient>
			</defs>

			{/* Background stars */}
			<circle className="an-twinkle" cx="8" cy="12" fill="#ffffff" r="1" />
			<circle className="an-twinkle an-twinkle-2" cx="56" cy="9" fill="#cfd8ff" r="0.9" />
			<circle className="an-twinkle an-twinkle-3" cx="58" cy="50" fill="#ffffff" r="1" />
			<circle className="an-twinkle an-twinkle-2" cx="10" cy="54" fill="#ffd9a0" r="0.9" />
			<circle className="an-twinkle" cx="30" cy="4" fill="#ffffff" r="0.75" />

			{/* Gravitational halo */}
			<circle className="an-halo" cx="32" cy="32" fill={`url(#${haloGrad})`} r="30" />

			{/* Tilted accretion disk + lensed gravitational arcs + event horizon */}
			<g transform="rotate(-18 32 32)">
				{/* Back half of the accretion disk (occluded by event horizon) */}
				<path
					d="M 6 32 A 26 8 0 0 1 58 32"
					fill="none"
					opacity="0.32"
					stroke={`url(#${diskGrad})`}
					strokeLinecap="round"
					strokeWidth="2.8"
				/>
				<path
					className="an-disk-flow-back"
					d="M 58 32 A 26 8 0 0 0 6 32"
					fill="none"
					opacity="0.75"
					pathLength={60}
					stroke={`url(#${diskGrad})`}
					strokeLinecap="round"
					strokeWidth="2.4"
				/>

				{/* Lensed light arcs bending over and under the horizon */}
				<path
					d="M 18 32 A 14 14 0 0 1 46 32"
					fill="none"
					opacity="0.92"
					stroke={`url(#${arcGrad})`}
					strokeLinecap="round"
					strokeWidth="1.8"
				/>
				<path
					d="M 20 32 A 12 11 0 0 0 44 32"
					fill="none"
					opacity="0.55"
					stroke={`url(#${arcGrad})`}
					strokeLinecap="round"
					strokeWidth="1.2"
				/>

				{/* Event horizon */}
				<circle cx="32" cy="32" fill="#04020a" r="11" />
				<circle cx="32" cy="32" fill="none" opacity="0.95" r="11.4" stroke="#ffe9c2" strokeWidth="1" />

				{/* Front half of the accretion disk passing in front of the sphere */}
				<path
					d="M 6 32 A 26 8 0 0 0 58 32"
					fill="none"
					opacity="0.32"
					stroke={`url(#${diskGrad})`}
					strokeLinecap="round"
					strokeWidth="2.8"
				/>
				<path
					className="an-disk-flow"
					d="M 6 32 A 26 8 0 0 0 58 32"
					fill="none"
					pathLength={60}
					stroke={`url(#${diskGrad})`}
					strokeLinecap="round"
					strokeWidth="2.6"
				/>
			</g>

			{/* Orbiting stars */}
			<g className="an-orbit an-orbit-a">
				<circle cx="32" cy="12" fill="#ffffff" r="1.7" />
			</g>
			<g className="an-orbit an-orbit-b">
				<circle cx="32" cy="5" fill="#a78bfa" r="1.3" />
			</g>
			<g className="an-orbit an-orbit-c">
				<circle cx="32" cy="58" fill="#ffd9a0" r="1.2" />
			</g>
		</svg>
	)
})

AstraNovaLoader.displayName = "AstraNovaLoader"
