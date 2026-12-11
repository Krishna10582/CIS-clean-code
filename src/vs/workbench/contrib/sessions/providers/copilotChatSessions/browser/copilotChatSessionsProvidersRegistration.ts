/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ServicesAccessor } from '../../../../../../platform/instantiation/common/instantiation.js';
import { IDisposable, DisposableStore } from '../../../../../../base/common/lifecycle.js';

/**
 * Registers the CopilotChatSessionsProvider as a sessions provider.
 * Silenced in AstraNova: local models only.
 */
export function registerCopilotChatSessionsProviders(accessor: ServicesAccessor): IDisposable {
	void accessor;
	return new DisposableStore();
}
