/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, append, getWindow } from '../../../../../base/browser/dom.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { IAccessibilityService } from '../../../../../platform/accessibility/common/accessibility.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { ChatConfiguration, ChatProgressAnimation } from '../../common/constants.js';
import './media/chatWorkingLogo.css';

let gradientIdPool = 0;

/** Length of one full disk-flow cycle of the AstraNova loader, in milliseconds. */
const astraNovaCycleDuration = 2400;

/**
 * Background twinkling stars: [cx, cy, r, fill, extraClass].
 * Coordinates sit in the 64x64 viewBox used across the application.
 */
const astraNovaStars: ReadonlyArray<readonly [string, string, string, string, string]> = [
	['8', '12', '1', '#ffffff', 'an-twinkle'],
	['56', '9', '0.9', '#cfd8ff', 'an-twinkle an-twinkle-2'],
	['58', '50', '1', '#ffffff', 'an-twinkle an-twinkle-3'],
	['10', '54', '0.9', '#ffd9a0', 'an-twinkle an-twinkle-2'],
	['30', '4', '0.75', '#ffffff', 'an-twinkle'],
];

/**
 * The AstraNova "working" indicator: unified 64x64 black-hole loader with a
 * breathing gravitational halo, tilted 3D split accretion disk with flowing light,
 * lensed gravitational arcs, orbiting stars, and twinkling background stars.
 * Motion is pure CSS (see chatWorkingLogo.css) and pauses when inactive or when
 * reduced motion is requested.
 */
export class ChatWorkingLogo extends Disposable {
	readonly domNode: HTMLElement;
	readonly drawDurationMs = astraNovaCycleDuration;

	private active = false;

	constructor(
		animation: ChatProgressAnimation,
		_quality: 'stable' | 'insider' = 'stable',
		private readonly animationOptions: {
			readonly isMotionReduced?: () => boolean;
		} = {},
	) {
		super();
		this.domNode = $('span.chat-working-logo', { 'aria-hidden': 'true' });

		const id = ++gradientIdPool;
		const haloGrad = `astranova-halo-${id}`;
		const diskGrad = `astranova-disk-${id}`;
		const arcGrad = `astranova-arc-${id}`;

		const wrapper = append(this.domNode, $('span.chat-working-logo-face'));
		wrapper.appendChild($.SVG<SVGSVGElement>('svg', {
			class: 'astranova-loader',
			viewBox: '0 0 64 64',
			width: '100%',
			height: '100%',
			focusable: 'false',
			'shape-rendering': 'geometricPrecision',
		},
			$.SVG<SVGDefsElement>('defs', undefined,
				$.SVG<SVGRadialGradientElement>('radialGradient', { id: haloGrad, cx: '32', cy: '32', r: '30', gradientUnits: 'userSpaceOnUse' },
					$.SVG<SVGStopElement>('stop', { offset: '0.52', 'stop-color': '#7c5cff', 'stop-opacity': '0' }),
					$.SVG<SVGStopElement>('stop', { offset: '0.78', 'stop-color': '#7c5cff', 'stop-opacity': '0.38' }),
					$.SVG<SVGStopElement>('stop', { offset: '1', 'stop-color': '#7c5cff', 'stop-opacity': '0' }),
				),
				$.SVG<SVGLinearGradientElement>('linearGradient', { id: diskGrad, x1: '6', y1: '32', x2: '58', y2: '32', gradientUnits: 'userSpaceOnUse' },
					$.SVG<SVGStopElement>('stop', { offset: '0', 'stop-color': '#ff9a3c' }),
					$.SVG<SVGStopElement>('stop', { offset: '0.5', 'stop-color': '#ffd9a0' }),
					$.SVG<SVGStopElement>('stop', { offset: '1', 'stop-color': '#a78bfa' }),
				),
				$.SVG<SVGLinearGradientElement>('linearGradient', { id: arcGrad, x1: '18', y1: '25', x2: '46', y2: '25', gradientUnits: 'userSpaceOnUse' },
					$.SVG<SVGStopElement>('stop', { offset: '0', 'stop-color': '#a78bfa', 'stop-opacity': '0.25' }),
					$.SVG<SVGStopElement>('stop', { offset: '0.5', 'stop-color': '#ffe9c2', 'stop-opacity': '0.95' }),
					$.SVG<SVGStopElement>('stop', { offset: '1', 'stop-color': '#ff9a3c', 'stop-opacity': '0.25' }),
				),
			),
			// Background twinkling stars
			...astraNovaStars.map(([cx, cy, r, fill, className]) =>
				$.SVG<SVGCircleElement>('circle', { class: className, cx, cy, r, fill })),
			// Gravitational halo
			$.SVG<SVGCircleElement>('circle', { class: 'an-halo', cx: '32', cy: '32', r: '30', fill: `url(#${haloGrad})` }),
			// Tilted accretion disk + lensed gravitational arcs + event horizon
			$.SVG<SVGGElement>('g', { transform: 'rotate(-18 32 32)' },
				// Back half of the accretion disk (occluded by event horizon)
				$.SVG<SVGPathElement>('path', { d: 'M 6 32 A 26 8 0 0 1 58 32', fill: 'none', opacity: '0.32', stroke: `url(#${diskGrad})`, 'stroke-linecap': 'round', 'stroke-width': '2.8' }),
				$.SVG<SVGPathElement>('path', { class: 'an-disk-flow-back', d: 'M 58 32 A 26 8 0 0 0 6 32', fill: 'none', pathLength: '60', opacity: '0.75', stroke: `url(#${diskGrad})`, 'stroke-linecap': 'round', 'stroke-width': '2.4' }),
				// Lensed gravitational arcs over and under the horizon
				$.SVG<SVGPathElement>('path', { d: 'M 18 32 A 14 14 0 0 1 46 32', fill: 'none', opacity: '0.92', stroke: `url(#${arcGrad})`, 'stroke-linecap': 'round', 'stroke-width': '1.8' }),
				$.SVG<SVGPathElement>('path', { d: 'M 20 32 A 12 11 0 0 0 44 32', fill: 'none', opacity: '0.55', stroke: `url(#${arcGrad})`, 'stroke-linecap': 'round', 'stroke-width': '1.2' }),
				// Event horizon core + photon ring
				$.SVG<SVGCircleElement>('circle', { cx: '32', cy: '32', r: '11', fill: '#04020a' }),
				$.SVG<SVGCircleElement>('circle', { cx: '32', cy: '32', r: '11.4', fill: 'none', opacity: '0.95', stroke: '#ffe9c2', 'stroke-width': '1' }),
				// Front half of the accretion disk passing in front of the sphere
				$.SVG<SVGPathElement>('path', { d: 'M 6 32 A 26 8 0 0 0 58 32', fill: 'none', opacity: '0.32', stroke: `url(#${diskGrad})`, 'stroke-linecap': 'round', 'stroke-width': '2.8' }),
				$.SVG<SVGPathElement>('path', { class: 'an-disk-flow', d: 'M 6 32 A 26 8 0 0 0 58 32', fill: 'none', pathLength: '60', stroke: `url(#${diskGrad})`, 'stroke-linecap': 'round', 'stroke-width': '2.6' }),
			),
			// Orbiting stars at different radii and speeds
			$.SVG<SVGGElement>('g', { class: 'an-orbit an-orbit-a' },
				$.SVG<SVGCircleElement>('circle', { cx: '32', cy: '12', r: '1.7', fill: '#ffffff' }),
			),
			$.SVG<SVGGElement>('g', { class: 'an-orbit an-orbit-b' },
				$.SVG<SVGCircleElement>('circle', { cx: '32', cy: '5', r: '1.3', fill: '#a78bfa' }),
			),
			$.SVG<SVGGElement>('g', { class: 'an-orbit an-orbit-c' },
				$.SVG<SVGCircleElement>('circle', { cx: '32', cy: '58', r: '1.2', fill: '#ffd9a0' }),
			),
		));

		this.setAnimation(animation);
		this.setActive(true);
		this.refreshMotion();
	}

	setAnimation(animation: ChatProgressAnimation): void {
		this.domNode.classList.toggle('chat-working-logo-no-icon', animation === ChatProgressAnimation.DrawMonochromeNoIcon);
		this.domNode.dataset.animation = animation;
	}

	setActive(active: boolean): void {
		if (this.active === active) {
			return;
		}
		this.active = active;
		this.domNode.classList.toggle('chat-working-logo-active', active);
	}

	protected refreshMotion(): void {
		this.domNode.classList.toggle('chat-working-logo-reduced-motion', this.isMotionReduced());
	}

	protected refreshAppearance(): void {
		// Colours are baked into the artwork; nothing to refresh.
	}

	override dispose(): void {
		this.domNode.remove();
		super.dispose();
	}

	private isMotionReduced(): boolean {
		if (this.domNode.closest('.disable-animations')) {
			return true;
		}
		if (this.domNode.closest('.monaco-enable-motion')) {
			return false;
		}
		if (this.domNode.closest('.monaco-reduce-motion')) {
			return true;
		}
		return this.animationOptions.isMotionReduced?.() ?? getWindow(this.domNode).matchMedia('(prefers-reduced-motion: reduce)').matches;
	}
}

export class ChatWorkingProgressLogo extends ChatWorkingLogo {
	constructor(
		quality: 'stable' | 'insider',
		@IConfigurationService configurationService: IConfigurationService,
		@ILogService logService: ILogService,
		@IAccessibilityService accessibilityService: IAccessibilityService,
		@IThemeService themeService: IThemeService,
	) {
		super(getConfiguredProgressAnimation(configurationService, logService), quality, {
			isMotionReduced: () => accessibilityService.isMotionReduced(),
		});
		this._register(configurationService.onDidChangeConfiguration(event => {
			if (event.affectsConfiguration(ChatConfiguration.PersistentProgress)) {
				this.setAnimation(getConfiguredProgressAnimation(configurationService, logService));
			}
		}));
		this._register(accessibilityService.onDidChangeReducedMotion(() => this.refreshMotion()));
		this._register(themeService.onDidColorThemeChange(() => this.refreshAppearance()));
	}
}

const warnedUnsupportedAnimations = new Set<string>();

export function getConfiguredProgressAnimation(configurationService: IConfigurationService, logService: ILogService): ChatProgressAnimation {
	const animation = configurationService.getValue<string | undefined>(ChatConfiguration.PersistentProgress);
	switch (animation) {
		case undefined:
			return ChatProgressAnimation.Off;
		case ChatProgressAnimation.Off:
		case ChatProgressAnimation.Draw:
		case ChatProgressAnimation.DrawMonochrome:
		case ChatProgressAnimation.DrawMonochromeNoIcon:
			return animation;
		case 'ribbon':
		case 'weave':
		case 'orbit':
		case 'accordion':
		case 'dial':
			return ChatProgressAnimation.Draw;
		default: {
			const key = String(animation);
			if (!warnedUnsupportedAnimations.has(key)) {
				warnedUnsupportedAnimations.add(key);
				logService.warn('ChatWorkingProgressLogo: unsupported progress animation, using Off', animation);
			}
			return ChatProgressAnimation.Off;
		}
	}
}
