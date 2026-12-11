/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/astraNovaIntro.css';
import { $, addDisposableListener, append } from '../../base/browser/dom.js';
import { StandardKeyboardEvent } from '../../base/browser/keyboardEvent.js';
import { KeyCode } from '../../base/common/keyCodes.js';
import { DisposableStore, IDisposable, toDisposable } from '../../base/common/lifecycle.js';

export interface IAstraNovaIntroController extends IDisposable {
	/**
	 * Signals that the workbench layout and startup restore have completed so
	 * the intro may finish once its minimum cinematic duration has elapsed.
	 */
	markAppReady(): void;
}

const MIN_CINEMATIC_MS = 3000;
const MIN_REDUCED_MOTION_MS = 450;
const FALLBACK_READY_MS = 12000;

const INTRO_STARS: ReadonlyArray<readonly [string, string, string, string, string]> = [
	['12%', '20%', '1.3', '#f8fafc', 'astranova-intro-star'],
	['22%', '76%', '1.1', '#fda4af', 'astranova-intro-star delay-1'],
	['33%', '16%', '0.9', '#ffffff', 'astranova-intro-star delay-2'],
	['74%', '21%', '1.4', '#bae6fd', 'astranova-intro-star delay-1'],
	['84%', '36%', '1.0', '#ffffff', 'astranova-intro-star'],
	['78%', '75%', '1.2', '#fda4af', 'astranova-intro-star delay-2'],
	['16%', '49%', '0.9', '#bae6fd', 'astranova-intro-star delay-2'],
	['88%', '63%', '1.1', '#e2e8f0', 'astranova-intro-star delay-1'],
];

/**
 * Adopts the instant `#astranova-boot-intro` element rendered by workbench HTML
 * (or creates a fallback overlay if launched without one) and keeps it visible
 * until BOTH the application finishes restoring AND the minimum intro duration elapses.
 */
export function attachAstraNovaIntro(parent: HTMLElement, targetWindow: Window): IAstraNovaIntroController {
	const disposables = new DisposableStore();
	const doc = targetWindow.document;
	const reducedMotion = targetWindow.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
	const minDurationMs = reducedMotion ? MIN_REDUCED_MOTION_MS : MIN_CINEMATIC_MS;

	const bootElement = doc.getElementById('astranova-boot-intro');
	const bootStyleElement = doc.getElementById('astranova-boot-intro-style');
	// If the HTML rendered #astranova-boot-intro at frame 0, count elapsed time
	// from navigation start so we don't artificially double-wait.
	const elapsedSinceBoot = bootElement ? Math.max(0, targetWindow.performance?.now?.() ?? 0) : 0;

	const overlay = bootElement ?? createFallbackIntroElement(parent, reducedMotion);
	if (reducedMotion) {
		overlay.classList.add('reduced-motion');
	}

	let appReady = false;
	let minElapsed = elapsedSinceBoot >= minDurationMs;
	let dismissed = false;
	let minTimer: ReturnType<typeof setTimeout> | undefined;
	let removeTimer: ReturnType<typeof setTimeout> | undefined;
	let safetyTimer: ReturnType<typeof setTimeout> | undefined;

	const clearTimers = () => {
		if (minTimer !== undefined) {
			clearTimeout(minTimer);
			minTimer = undefined;
		}
		if (removeTimer !== undefined) {
			clearTimeout(removeTimer);
			removeTimer = undefined;
		}
		if (safetyTimer !== undefined) {
			clearTimeout(safetyTimer);
			safetyTimer = undefined;
		}
	};

	const cleanupDom = () => {
		clearTimers();
		overlay.remove();
		bootStyleElement?.remove();
	};

	const tryDismiss = () => {
		if (dismissed || !appReady || !minElapsed) {
			return;
		}
		dismissed = true;
		clearTimers();
		overlay.classList.add('is-leaving');
		removeTimer = setTimeout(() => {
			disposables.dispose();
		}, reducedMotion ? 260 : 720);
	};

	disposables.add(toDisposable(cleanupDom));

	// Only allow manual click / key skip once the application has launched cleanly
	disposables.add(addDisposableListener(overlay, 'pointerdown', () => {
		if (appReady) {
			minElapsed = true;
			tryDismiss();
		}
	}));
	disposables.add(addDisposableListener(targetWindow, 'keydown', (e: KeyboardEvent) => {
		if (!appReady) {
			return;
		}
		const event = new StandardKeyboardEvent(e);
		if (event.equals(KeyCode.Escape) || event.equals(KeyCode.Enter) || event.equals(KeyCode.Space)) {
			minElapsed = true;
			tryDismiss();
		}
	}));

	if (!minElapsed) {
		minTimer = setTimeout(() => {
			minElapsed = true;
			tryDismiss();
		}, Math.max(0, minDurationMs - elapsedSinceBoot));
	}

	// Hard safety cap so an unreachable remote/extension never locks the window forever
	safetyTimer = setTimeout(() => {
		appReady = true;
		minElapsed = true;
		tryDismiss();
	}, FALLBACK_READY_MS);

	return {
		markAppReady(): void {
			if (appReady) {
				return;
			}
			appReady = true;
			overlay.classList.add('is-ready');
			tryDismiss();
		},
		dispose(): void {
			disposables.dispose();
		},
	};
}

function createFallbackIntroElement(parent: HTMLElement, reducedMotion: boolean): HTMLElement {
	const overlay = $('div.astranova-intro-overlay', {
		id: 'astranova-boot-intro',
		'aria-hidden': 'true',
		'data-testid': 'astranova-intro-overlay',
	});
	if (reducedMotion) {
		overlay.classList.add('reduced-motion');
	}

	append(overlay, $('div.astranova-intro-nebula'));

	const starsSvg = $.SVG<SVGSVGElement>('svg', {
		class: 'astranova-intro-stars',
		focusable: 'false',
	},
		...INTRO_STARS.map(([cx, cy, r, fill, className]) =>
			$.SVG<SVGCircleElement>('circle', { class: className, cx, cy, r, fill })
		)
	);
	overlay.appendChild(starsSvg);

	const stage = append(overlay, $('div.astranova-intro-stage'));
	const emblemWrap = append(stage, $('div.astranova-intro-emblem-wrap'));
	append(emblemWrap, $('div.astranova-intro-wave'));
	append(emblemWrap, $('div.astranova-intro-wave.wave-2'));
	append(emblemWrap, $('div.astranova-intro-rays'));

	const brand = append(stage, $('div.astranova-intro-brand'));
	const wordmark = append(brand, $('h1.astranova-intro-wordmark'));
	const astraSpan = append(wordmark, $('span.astranova-intro-astra'));
	astraSpan.textContent = 'ASTRA';
	const novaSpan = append(wordmark, $('span.astranova-intro-nova'));
	novaSpan.textContent = 'NOVA';

	append(brand, $('div.astranova-intro-rule'));
	const subtitle = append(brand, $('div.astranova-intro-subtitle'));
	subtitle.textContent = 'NSE\'s Brahmastra';
	const track = append(brand, $('div.astranova-intro-progress-track'));
	append(track, $('div.astranova-intro-progress-bar'));

	parent.appendChild(overlay);
	return overlay;
}
