function getModelFamily(model: string): 'haiku' | 'sonnet' | 'opus' | null {
  if (/haiku/i.test(model)) return 'haiku'
  if (/opus/i.test(model)) return 'opus'
  if (/sonnet/i.test(model)) return 'sonnet'
  return null
}

/**
 * Whether the model is an Anthropic/Claude name or bare alias. A global
 * `GEMINI_MODEL` should only translate those; concrete Gemini model IDs win so
 * a stale value from a previously-active provider can't cause a 404.
 */
function isAnthropicModelOrAlias(model: string): boolean {
  const lower = model.trim().toLowerCase()
  if (lower === 'haiku' || lower === 'sonnet' || lower === 'opus') return true
  return lower.startsWith('claude') || lower.includes('claude-')
}

export function resolveGeminiModel(anthropicModel: string): string {
  const cleanModel = anthropicModel.replace(/\[1m\]$/i, '')

  if (process.env.GEMINI_MODEL && isAnthropicModelOrAlias(cleanModel)) {
    return process.env.GEMINI_MODEL
  }

  const family = getModelFamily(cleanModel)

  if (!family) {
    return cleanModel
  }

  const geminiEnvVar = `GEMINI_DEFAULT_${family.toUpperCase()}_MODEL`
  const geminiModel = process.env[geminiEnvVar]
  if (geminiModel) {
    return geminiModel
  }

  const sharedEnvVar = `ANTHROPIC_DEFAULT_${family.toUpperCase()}_MODEL`
  const resolvedModel = process.env[sharedEnvVar]
  if (resolvedModel) {
    return resolvedModel
  }

  throw new Error(
    `Gemini provider requires GEMINI_MODEL or ${geminiEnvVar} (or ${sharedEnvVar} for backward compatibility) to be configured.`,
  )
}
