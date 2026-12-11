/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { $ } from '../../../../../../base/browser/dom.js';
import { mainWindow } from '../../../../../../base/browser/window.js';
import { DeferredPromise } from '../../../../../../base/common/async.js';
import { CancellationToken, CancellationTokenSource } from '../../../../../../base/common/cancellation.js';
import { isCancellationError } from '../../../../../../base/common/errors.js';
import { toDisposable } from '../../../../../../base/common/lifecycle.js';
import { isLinuxWebKit } from '../../../../../../base/test/browser/linuxWebKit.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../../base/test/common/utils.js';
import { ChatWorkingLogoAtlasCache, IChatWorkingLogoAtlas, createChatWorkingLogoAtlas, getChatWorkingLogoAtlasKeyframes, loadChatWorkingLogoAtlasImage } from '../../../browser/widget/chatWorkingLogoAtlas.js';
import { CHAT_WORKING_LOGO_DRAW_PAINT_ORDER, chatWorkingLogoFacePaths, getChatWorkingLogoDrawFrame } from '../../../browser/widget/chatWorkingLogoDraw.js';
import { ChatWorkingLogo } from '../../../browser/widget/chatWorkingLogo.js';
import { ChatProgressAnimation } from '../../../common/constants.js';

suite('ChatWorkingLogoAtlas', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	/**
	 * Tests that rasterize real atlases decode every frame, which can take tens of seconds on slow CI agents.
	 * Keep this above the runner's 30s CI default.
	 */
	const atlasGenerationTimeout = 60_000;

	/**
	 * Mocha does not stop a test body after it times out. Teardown cancels this token so that pending
	 * atlas work ends with the test instead of leaking disposables into later tests.
	 */
	function cancelOnTeardown(): CancellationToken {
		const source = new CancellationTokenSource();
		store.add(toDisposable(() => source.dispose(true)));
		return source.token;
	}

	function atlas(dispose: () => void = () => { }): IChatWorkingLogoAtlas {
		return Object.assign(toDisposable(dispose), { url: 'test', width: 560, height: 448, frameWidth: 24, frameHeight: 24 });
	}

	test('shares generation and reuses a released atlas until the cache is disposed', async () => {
		let created = 0;
		let disposed = 0;
		const cache = store.add(new ChatWorkingLogoAtlasCache(mainWindow, async () => {
			created++;
			return atlas(() => disposed++);
		}));
		const options = { width: 24, height: 24, color: '#007acc' };
		const first = store.add(cache.acquire(options));
		const second = store.add(cache.acquire(options));
		const result = await first.object;
		await second.object;
		first.dispose();
		second.dispose();
		const again = store.add(cache.acquire(options));
		const reused = result === await again.object;
		again.dispose();
		cache.dispose();
		assert.deepStrictEqual({ created, disposed, reused, sharedPromise: first.object === second.object }, {
			created: 1, disposed: 1, reused: true, sharedPromise: true,
		});
	});

	test('evicts unused atlases without revoking active ones or exceeding the pixel budget', async () => {
		const disposed: string[] = [];
		const cache = store.add(new ChatWorkingLogoAtlasCache(mainWindow, async (_window, options) => atlas(() => disposed.push(options.color))));
		const first = store.add(cache.acquire({ width: 64, height: 64, color: 'first' }));
		const second = store.add(cache.acquire({ width: 64, height: 64, color: 'second' }));
		await Promise.all([first.object, second.object]);
		assert.throws(() => cache.acquire({ width: 64, height: 64, color: 'third' }), /pixel cache is full/);
		first.dispose();
		const third = store.add(cache.acquire({ width: 64, height: 64, color: 'third' }));
		await third.object;
		assert.deepStrictEqual(disposed, ['first']);
	});

	test('canceling the last pending reference discards late results', async () => {
		const pending = new DeferredPromise<IChatWorkingLogoAtlas>();
		let token = CancellationToken.None;
		let disposed = 0;
		const cache = store.add(new ChatWorkingLogoAtlasCache(mainWindow, (_window, _options, requestToken) => {
			token = requestToken;
			return pending.p;
		}));
		const first = store.add(cache.acquire({ width: 12, height: 12, color: '#007acc' }));
		const second = store.add(cache.acquire({ width: 12, height: 12, color: '#007acc' }));
		first.dispose();
		const canceledWithOneOwner = token.isCancellationRequested;
		second.dispose();
		const rejected = assert.rejects(first.object, isCancellationError);
		await pending.complete(atlas(() => disposed++));
		await rejected;
		assert.deepStrictEqual({ canceledWithOneOwner, canceled: token.isCancellationRequested, disposed }, {
			canceledWithOneOwner: false, canceled: true, disposed: 1,
		});
	});

	test('releases failed entries so a later request can retry', async () => {
		let attempts = 0;
		const failure = new Error('atlas failed');
		const cache = store.add(new ChatWorkingLogoAtlasCache(mainWindow, async () => {
			if (++attempts === 1) {
				throw failure;
			}
			return atlas();
		}));
		const options = { width: 12, height: 12, color: '#007acc' };
		const failed = store.add(cache.acquire(options));
		await assert.rejects(failed.object, error => error === failure);
		failed.dispose();
		await store.add(cache.acquire(options)).object;
		assert.strictEqual(attempts, 2);
	});

	test('reports ready and in-flight atlases, keeps released ready ones, and forgets released pending ones', async () => {
		const generations: DeferredPromise<IChatWorkingLogoAtlas>[] = [];
		const cache = store.add(new ChatWorkingLogoAtlasCache(mainWindow, () => {
			const generation = new DeferredPromise<IChatWorkingLogoAtlas>();
			generations.push(generation);
			return generation.p;
		}));
		const options = { width: 12, height: 12, color: '#007acc' };
		const empty = cache.has(options);
		const pending = store.add(cache.acquire(options));
		const inFlight = cache.has(options);
		pending.dispose();
		const releasedPending = cache.has(options);
		const canceled = assert.rejects(pending.object, isCancellationError);
		await generations[0].complete(atlas());
		await canceled;
		const ready = store.add(cache.acquire(options));
		await generations[1].complete(atlas());
		await ready.object;
		ready.dispose();
		assert.deepStrictEqual({ empty, inFlight, releasedPending, releasedReady: cache.has(options), generations: generations.length }, {
			empty: false, inFlight: true, releasedPending: false, releasedReady: true, generations: 2,
		});
	});

	test('rejects unsupported dimensions and canceled generation explicitly', async () => {
		const cache = store.add(new ChatWorkingLogoAtlasCache(mainWindow));
		for (const width of [0, -1, 1.5, 129, NaN, Infinity]) {
			assert.throws(() => cache.acquire({ width, height: 24, color: '#007acc' }), /dimensions/);
		}
		await assert.rejects(createChatWorkingLogoAtlas(mainWindow, { width: 24, height: 24, color: '#007acc' }, CancellationToken.Cancelled), isCancellationError);
	});

	// WebKit on Linux (Playwright's port) reads the atlas canvas back as blank pixels, unlike Chromium and WebKit on macOS.
	// mocha's test.skip returns no test to set the timeout of.
	(isLinuxWebKit ? test.skip : test)('uses padded, native-resolution tiles and 120 Hz stepped transforms', async () => {
		const token = cancelOnTeardown();
		const resource = store.add(await createChatWorkingLogoAtlas(mainWindow, { width: 24, height: 24, color: '#007acc' }, token));
		const image = $<HTMLImageElement>('img');
		await loadChatWorkingLogoAtlasImage(image, resource.url, token);
		const canvas = $<HTMLCanvasElement>('canvas');
		canvas.width = resource.width;
		canvas.height = resource.height;
		const context = canvas.getContext('2d', { willReadFrequently: true });
		assert.ok(context);
		context.drawImage(image, 0, 0);
		const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
		let paddingHasContent = false;
		for (let y = 0; y < canvas.height; y++) {
			for (let x = 0; x < canvas.width; x++) {
				if (x % 28 < 2 || x % 28 >= 26 || y % 28 < 2 || y % 28 >= 26) {
					paddingHasContent ||= pixels[(y * canvas.width + x) * 4 + 3] !== 0;
				}
			}
		}
		const keyframes = getChatWorkingLogoAtlasKeyframes(resource, 12, 12);
		assert.deepStrictEqual({
			imageSize: [image.naturalWidth, image.naturalHeight],
			frameSize: [resource.frameWidth, resource.frameHeight],
			paddingHasContent,
			keyframes: [0, 19, 20, 319, 320].map(index => keyframes[index]),
		}, {
			imageSize: [560, 448],
			frameSize: [24, 24],
			paddingHasContent: false,
			keyframes: [
				{ offset: 0, transform: 'translate3d(-1px, -1px, 0)', easing: 'steps(1, end)' },
				{ offset: 19 / 320, transform: 'translate3d(-267px, -1px, 0)', easing: 'steps(1, end)' },
				{ offset: 20 / 320, transform: 'translate3d(-1px, -15px, 0)', easing: 'steps(1, end)' },
				{ offset: 319 / 320, transform: 'translate3d(-267px, -211px, 0)', easing: 'steps(1, end)' },
				{ offset: 1, transform: 'translate3d(-1px, -1px, 0)' },
			],
		});
		const held = context.getImageData(0 * 28 + 2, 8 * 28 + 2, 24, 24).data;
		const expected = $<HTMLCanvasElement>('canvas');
		expected.width = expected.height = 24;
		const expectedContext = expected.getContext('2d', { willReadFrequently: true });
		assert.ok(expectedContext);
		const svg = $.SVG<SVGSVGElement>('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: '6 6 84 84', width: 24, height: 24 },
			...chatWorkingLogoFacePaths.map(d => $.SVG<SVGPathElement>('path', { d, fill: '#007acc' })));
		const source = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
		store.add(toDisposable(() => URL.revokeObjectURL(source)));
		await loadChatWorkingLogoAtlasImage(image, source, token);
		expectedContext.drawImage(image, 0, 0);
		assert.deepStrictEqual(held, expectedContext.getImageData(0, 0, 24, 24).data);

		const logo = store.add(new ChatWorkingLogo(ChatProgressAnimation.Draw, 'stable', { isMotionReduced: () => true }));
		const animatedSvg = logo.domNode.querySelector<SVGSVGElement>('.chat-working-logo-draw-container > svg')!;
		animatedSvg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
		animatedSvg.setAttribute('width', '24');
		animatedSvg.setAttribute('height', '24');
		animatedSvg.style.color = '#007acc';
		for (const index of [0, 1, 20, 63, 127, 176, 203, 244, 287, 319]) {
			const frame = getChatWorkingLogoDrawFrame(index / 320);
			for (const band of CHAT_WORKING_LOGO_DRAW_PAINT_ORDER) {
				animatedSvg.querySelector(`.chat-working-logo-draw-band-${band}`)!.setAttribute('d', frame.paths[band]);
			}
			const source = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(animatedSvg)], { type: 'image/svg+xml' }));
			try {
				await loadChatWorkingLogoAtlasImage(image, source, token);
				expectedContext.clearRect(0, 0, 24, 24);
				expectedContext.drawImage(image, 0, 0);
				assert.deepStrictEqual(context.getImageData(index % 20 * 28 + 2, Math.floor(index / 20) * 28 + 2, 24, 24).data, expectedContext.getImageData(0, 0, 24, 24).data, `Frame ${index}`);
			} finally {
				URL.revokeObjectURL(source);
			}
		}
	})?.timeout(atlasGenerationTimeout);
});
