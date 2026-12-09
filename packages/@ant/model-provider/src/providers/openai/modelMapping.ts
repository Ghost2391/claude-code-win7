function getModelFamily(model: string): 'haiku' | 'sonnet' | 'opus' | null {
  const lower = model.trim().toLowerCase()
  if (lower === 'haiku') return 'haiku'
  if (lower === 'opus') return 'opus'
  if (lower === 'sonnet') return 'sonnet'
  return null
}

/**
 * Whether a model string is an Anthropic/Claude model name or a bare family
 * alias — i.e. something an OpenAI-compatible endpoint can't interpret and that
 * a global `OPENAI_MODEL` override is meant to translate.
 *
 * Concrete provider model IDs (e.g. `deepseek-v4-pro`,
 * `gemini-4-hydrogen-medium`) must pass through untouched. Otherwise a stale
 * `OPENAI_MODEL` left over from a previously-active provider would hijack the
 * request, and the newly selected provider would reject it with a 404
 * "model not found".
 */
function isAnthropicModelOrAlias(model: string): boolean {
  const lower = model.trim().toLowerCase()
  if (lower === 'haiku' || lower === 'sonnet' || lower === 'opus') return true
  return lower.startsWith('claude') || lower.includes('claude-')
}

/**
 * Resolve the OpenAI model name for a given model string.
 *
 * Concrete non-Claude provider IDs (e.g. `deepseek-v4-pro`,
 * `gemini-4-hydrogen-medium`) are passed through as-is after stripping
 * client-only context-window tags (`[1m]`, `[200k]`, etc.). Anthropic/Claude
 * names and bare aliases (`sonnet` / `opus` / `haiku`) may be translated by
 * `OPENAI_MODEL` (when set) or the family env vars.
 *
 * Priority:
 * 1. OPENAI_MODEL env var (global override) — only when the incoming model is
 *    an Anthropic/Claude name or bare alias; concrete provider IDs win.
 * 2. Bare family alias -> OPENAI_DEFAULT_{FAMILY}_MODEL / ANTHROPIC_DEFAULT_{FAMILY}_MODEL
 * 3. Pass through original model name
 */
export function resolveOpenAIModel(anthropicModel: string): string {
  const cleanModel = anthropicModel.replace(/\[(\d+(?:\.\d+)?[kmKM])\]$/, '')

  if (process.env.OPENAI_MODEL && isAnthropicModelOrAlias(cleanModel)) {
    return process.env.OPENAI_MODEL
  }

  const family = getModelFamily(cleanModel)
  if (family) {
    const openaiEnvVar = `OPENAI_DEFAULT_${family.toUpperCase()}_MODEL`
    const openaiOverride = process.env[openaiEnvVar]
    if (openaiOverride) return openaiOverride

    const anthropicEnvVar = `ANTHROPIC_DEFAULT_${family.toUpperCase()}_MODEL`
    const anthropicOverride = process.env[anthropicEnvVar]
    if (anthropicOverride) return anthropicOverride
  }

  return cleanModel
}
