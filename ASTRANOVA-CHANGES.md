# AstraNova rebrand — what changed

1. **Name**: Neptune -> AstraNova (product.json, chat provider/model-picker/status bar/session labels, README).
2. **Loading indicator**: the VS Code logo shown while a query runs is replaced by an animated AstraNova mark
   (breathing four-point nova star + orbiting satellite).
   - src/vs/workbench/contrib/chat/browser/widget/chatWorkingLogo.ts
   - src/vs/workbench/contrib/chat/browser/widget/media/chatWorkingLogo.css
   - src/vs/workbench/contrib/chat/browser/chatIcons.ts, common/widget/chatColors.ts (fallback icon + colours)
3. **Cline branding** -> AstraNova in the chat extension (extensions/ai-chat): manifest titles/categories,
   compiled webview + extension bundles (user-visible text only), logos, icon.png/svg, icon font glyph,
   and the matching source in ai-chat-src.
4. **Copilot branding** -> AstraNova inside localized UI strings across src/.

Intentionally NOT renamed (would break things): command/setting/view IDs (e.g. `cline.*`, `github.copilot*`),
API/provider identifiers, HTTP client headers (`User-Agent: Cline/...`, `ai-client-type`), npm package scopes (`@cline/*`),
external URLs (cline.bot, github.com/cline/cline).
Removed: src/.../test/browser/widget/chatWorkingLogo.test.ts (tested the old VS Code logo animation).

## AI chat fixes (local Qwen / Ollama stall + loop)

Source (ai-chat-src) AND the compiled bundle (extensions/ai-chat/dist/extension.js) are both updated.

1. Ollama: stopped force-injecting `think:false` into every request.
2. Ollama default context window 32768 -> 8192 (faster cold load on small hardware; raise in settings if the prompt gets truncated).
3. Default temperature 0.3 for Ollama and third-party OpenAI-compatible endpoints (per-model override still wins).
4. Agent loop capped at 20 iterations with a friendly "send continue" message instead of spinning forever.
5. Empty-response retries 3 -> 2.
6. New AstraNova black-hole loader + live status row ("Analyzing X... · 12s") — SOURCE ONLY. Needs a webview rebuild
   (cd ai-chat-src/apps/vscode/webview-ui && npm run build, then copy build/ to extensions/ai-chat/webview-ui/build).
