import { describe, test, expect, beforeEach, afterEach, mock } from 'bun:test'
import { logMock } from '../../../../tests/mocks/log.js'

mock.module('src/utils/log.ts', logMock)
mock.module('bun:bundle', () => ({ feature: () => false }))

let stored: Record<string, unknown> = {}
mock.module('src/utils/settings/settings.js', () => ({
  getInitialSettings: () => stored,
  updateSettingsForSource: (
    _source: string,
    patch: Record<string, unknown>,
  ) => {
    stored = { ...stored, ...patch }
    return { error: null }
  },
}))

// Load once, after the mocks above. The import chain is heavy (it pulls in the
// API clients); doing it per-test hits bun's 5s hook timeout on the first test.
const { resetSessionProviderProfileForTesting } = await import(
  '../providerProfiles.js'
)

const envKeys = [
  'ANTHROPIC_BASE_URL',
  'OPENAI_BASE_URL',
  'GEMINI_BASE_URL',
  'GROK_BASE_URL',
  'ANTHROPIC_AUTH_TOKEN',
  'OPENAI_API_KEY',
  'GEMINI_API_KEY',
  'GROK_API_KEY',
  'OPENAI_DEFAULT_HAIKU_MODEL',
  'OPENAI_DEFAULT_SONNET_MODEL',
  'OPENAI_DEFAULT_OPUS_MODEL',
  'GEMINI_DEFAULT_HAIKU_MODEL',
  'GEMINI_DEFAULT_SONNET_MODEL',
  'GEMINI_DEFAULT_OPUS_MODEL',
] as const
const savedEnv: Record<string, string | undefined> = {}

beforeEach(() => {
  stored = {}
  resetSessionProviderProfileForTesting()
  for (const key of envKeys) {
    savedEnv[key] = process.env[key]
    delete process.env[key]
  }
})

afterEach(() => {
  for (const key of envKeys) {
    if (savedEnv[key] !== undefined) process.env[key] = savedEnv[key]
    else delete process.env[key]
  }
  delete process.env.ANTHROPIC_DEFAULT_HAIKU_MODEL
  delete process.env.GROK_DEFAULT_SONNET_MODEL
})

describe('providerProfiles', () => {
  test('remembers model choices per profile without changing defaults', async () => {
    const {
      saveProviderProfile,
      activateProviderProfile,
      rememberSelectedModel,
      getActiveProviderProfile,
      getProfileDefaultModel,
    } = await import('../providerProfiles.js')
    const first = saveProviderProfile({
      name: 'First',
      modelType: 'openai',
      customModels: ['c1', 'c2'],
    })
    const second = saveProviderProfile({
      name: 'Second',
      modelType: 'openai',
      customModels: ['d1'],
    })
    activateProviderProfile(first)
    rememberSelectedModel('c2')
    activateProviderProfile(second)
    expect(getActiveProviderProfile()?.lastSelectedModel).toBeUndefined()
    activateProviderProfile(first)
    expect(getActiveProviderProfile()?.lastSelectedModel).toBe('c2')
    expect(getProfileDefaultModel(getActiveProviderProfile()!)).toBe('c1')
    rememberSelectedModel(null)
    expect(getActiveProviderProfile()?.lastSelectedModel).toBeUndefined()
  })

  test('preserves environment configuration without an active profile', async () => {
    const { materializeActiveProvider } = await import('../providerProfiles.js')
    process.env.OPENAI_API_KEY = 'external-key'
    process.env.OPENAI_BASE_URL = 'https://external.example.com'
    materializeActiveProvider()
    expect(process.env.OPENAI_API_KEY).toBe('external-key')
    expect(process.env.OPENAI_BASE_URL).toBe('https://external.example.com')
  })

  test('restores underlying environment after repeated overlays and deactivation', async () => {
    const {
      saveProviderProfile,
      activateProviderProfile,
      materializeActiveProvider,
      deactivateProviderProfile,
    } = await import('../providerProfiles.js')
    process.env.OPENAI_API_KEY = 'external-key'
    const id = saveProviderProfile({
      name: 'Overlay',
      modelType: 'openai',
      apiKey: 'profile-key',
      baseURL: 'https://profile.example.com',
    })
    activateProviderProfile(id)
    materializeActiveProvider()
    expect(process.env.OPENAI_API_KEY).toBe('profile-key')
    deactivateProviderProfile()
    expect(process.env.OPENAI_API_KEY).toBe('external-key')
    expect(process.env.OPENAI_BASE_URL).toBeUndefined()
  })

  test('preserves refreshed settings beneath an active profile', async () => {
    const {
      saveProviderProfile,
      activateProviderProfile,
      materializeActiveProvider,
      deleteProviderProfile,
    } = await import('../providerProfiles.js')
    process.env.OPENAI_API_KEY = 'old-key'
    const id = saveProviderProfile({
      name: 'Overlay',
      modelType: 'openai',
      apiKey: 'profile-key',
    })
    activateProviderProfile(id)
    process.env.OPENAI_API_KEY = 'updated-key'
    materializeActiveProvider()
    expect(process.env.OPENAI_API_KEY).toBe('profile-key')
    deleteProviderProfile(id)
    expect(process.env.OPENAI_API_KEY).toBe('updated-key')
  })

  test('getProfileModelType falls back to settings.modelType ?? anthropic', async () => {
    const { getProfileModelType } = await import('../providerProfiles.js')
    expect(getProfileModelType({})).toBe('anthropic')
    expect(getProfileModelType({ modelType: 'gemini' })).toBe('gemini')
  })

  test('getProfileModelType prefers the active profile modelType', async () => {
    const { getProfileModelType } = await import('../providerProfiles.js')
    expect(
      getProfileModelType({
        modelType: 'openai',
        activeProviderProfile: 'p1',
        providerProfiles: [{ id: 'p1', name: 'DeepSeek', modelType: 'openai' }],
      }),
    ).toBe('openai')
    expect(
      getProfileModelType({
        modelType: 'openai',
        activeProviderProfile: 'p2',
        providerProfiles: [{ id: 'p2', name: 'Gemini', modelType: 'gemini' }],
      }),
    ).toBe('gemini')
  })

  test('saveProviderProfile persists and returns an id', async () => {
    const { saveProviderProfile, getProviderProfiles } = await import(
      '../providerProfiles.js'
    )
    const id = saveProviderProfile({
      name: 'DeepSeek',
      modelType: 'openai',
      baseURL: 'https://api.deepseek.com',
      sonnetModel: 'deepseek-v4-pro',
    })
    expect(id).toBeTypeOf('string')
    const profiles = getProviderProfiles()
    expect(profiles).toHaveLength(1)
    expect(profiles[0]!.sonnetModel).toBe('deepseek-v4-pro')
    expect(profiles[0]!.id).toBe(id)
  })

  test('activateProviderProfile materializes base url + api key + models into env', async () => {
    const { saveProviderProfile, activateProviderProfile } = await import(
      '../providerProfiles.js'
    )
    const id = saveProviderProfile({
      name: 'DeepSeek',
      modelType: 'openai',
      baseURL: 'https://api.deepseek.com',
      apiKey: 'sk-secret',
      haikuModel: 'deepseek-v4-flash',
      sonnetModel: 'deepseek-v4-pro',
      opusModel: 'deepseek-v4-pro',
    })
    activateProviderProfile(id)
    expect(process.env.OPENAI_BASE_URL).toBe('https://api.deepseek.com')
    expect(process.env.OPENAI_API_KEY).toBe('sk-secret')
    expect(process.env.OPENAI_DEFAULT_HAIKU_MODEL).toBe('deepseek-v4-flash')
    expect(process.env.OPENAI_DEFAULT_SONNET_MODEL).toBe('deepseek-v4-pro')
    expect(process.env.OPENAI_DEFAULT_OPUS_MODEL).toBe('deepseek-v4-pro')
  })

  test('materializeActiveProvider maps anthropic profile to ANTHROPIC_* env', async () => {
    const {
      saveProviderProfile,
      activateProviderProfile,
      getActiveProviderProfile,
    } = await import('../providerProfiles.js')
    const id = saveProviderProfile({
      name: 'Proxy',
      modelType: 'anthropic',
      baseURL: 'https://proxy.example.com',
      apiKey: 'tok-123',
      sonnetModel: 'claude-sonnet-4-6',
    })
    activateProviderProfile(id)
    expect(getActiveProviderProfile()?.id).toBe(id)
    expect(process.env.ANTHROPIC_BASE_URL).toBe('https://proxy.example.com')
    expect(process.env.ANTHROPIC_AUTH_TOKEN).toBe('tok-123')
    expect(process.env.ANTHROPIC_DEFAULT_SONNET_MODEL).toBe('claude-sonnet-4-6')
  })

  test('deleteProviderProfile removes it and deactivates when active', async () => {
    const {
      saveProviderProfile,
      activateProviderProfile,
      deleteProviderProfile,
      getProviderProfiles,
      getActiveProviderProfile,
    } = await import('../providerProfiles.js')
    const id = saveProviderProfile({
      name: 'Temp',
      modelType: 'grok',
    })
    activateProviderProfile(id)
    expect(getActiveProviderProfile()).toBeDefined()
    deleteProviderProfile(id)
    expect(getProviderProfiles()).toHaveLength(0)
    expect(getActiveProviderProfile()).toBeUndefined()
  })

  test('getProfileDefaultModel picks sonnet, then opus, haiku, customModels', async () => {
    const { getProfileDefaultModel } = await import('../providerProfiles.js')
    const base = { id: 'p', name: 'P', modelType: 'openai' as const }
    expect(
      getProfileDefaultModel({
        ...base,
        sonnetModel: 's',
        opusModel: 'o',
        haikuModel: 'h',
      }),
    ).toBe('s')
    expect(
      getProfileDefaultModel({ ...base, opusModel: 'o', haikuModel: 'h' }),
    ).toBe('o')
    expect(getProfileDefaultModel({ ...base, haikuModel: 'h' })).toBe('h')
    expect(getProfileDefaultModel({ ...base, customModels: ['m'] })).toBe('m')
    expect(
      getProfileDefaultModel({ ...base, customModels: [{ value: 'v' }] }),
    ).toBe('v')
    expect(getProfileDefaultModel(base)).toBeUndefined()
  })

  test('deactivateProviderProfile clears the active id', async () => {
    const {
      saveProviderProfile,
      activateProviderProfile,
      deactivateProviderProfile,
      getActiveProviderProfileId,
    } = await import('../providerProfiles.js')
    const id = saveProviderProfile({ name: 'X', modelType: 'openai' })
    activateProviderProfile(id)
    expect(getActiveProviderProfileId()).toBe(id)
    deactivateProviderProfile()
    expect(getActiveProviderProfileId()).toBeUndefined()
  })

  test('resolveProfileAndModel resolves explicit profile prefix', async () => {
    const { saveProviderProfile, resolveProfileAndModel } = await import(
      '../providerProfiles.js'
    )
    const id = saveProviderProfile({
      name: 'DeepSeek',
      modelType: 'openai',
      sonnetModel: 'deepseek-chat',
    })
    const res = resolveProfileAndModel(`profile:${id}:deepseek-chat`)
    expect(res.profileId).toBe(id)
    expect(res.modelName).toBe('deepseek-chat')
    expect(res.profile?.name).toBe('DeepSeek')
  })

  test('resolveProfileAndModel resolves bare model belonging to another profile', async () => {
    const {
      saveProviderProfile,
      activateProviderProfile,
      resolveProfileAndModel,
    } = await import('../providerProfiles.js')
    const p1 = saveProviderProfile({
      name: 'Profile1',
      modelType: 'openai',
      sonnetModel: 'p1-sonnet',
    })
    const p2 = saveProviderProfile({
      name: 'Profile2',
      modelType: 'openai',
      sonnetModel: 'p2-sonnet',
      customModels: ['p2-custom'],
    })
    activateProviderProfile(p1)

    // Asking for a model belonging to p2 should resolve p2
    const res = resolveProfileAndModel('p2-custom')
    expect(res.profileId).toBe(p2)
    expect(res.modelName).toBe('p2-custom')
    expect(res.profile?.name).toBe('Profile2')

    // Asking for a model belonging to p1 should resolve p1
    const res1 = resolveProfileAndModel('p1-sonnet')
    expect(res1.profileId).toBe(p1)
    expect(res1.modelName).toBe('p1-sonnet')
  })

  test('resolveProfileAndModel resolves by profile id or profile name', async () => {
    const { saveProviderProfile, resolveProfileAndModel } = await import(
      '../providerProfiles.js'
    )
    const id = saveProviderProfile({
      name: 'MyDeepSeek',
      modelType: 'openai',
      sonnetModel: 'deepseek-v4',
    })
    const resById = resolveProfileAndModel(id)
    expect(resById.profileId).toBe(id)
    expect(resById.modelName).toBe('deepseek-v4')

    const resByName = resolveProfileAndModel('mydeepseek')
    expect(resByName.profileId).toBe(id)
    expect(resByName.modelName).toBe('deepseek-v4')
  })

  test('switchProfile activates the profile and materializes its env', async () => {
    const { saveProviderProfile, switchProfile, getActiveProviderProfileId } =
      await import('../providerProfiles.js')
    const id = saveProviderProfile({
      name: 'SwitchTarget',
      modelType: 'openai',
      baseURL: 'https://switched.example.com',
      apiKey: 'sk-switched',
    })
    const switched = switchProfile(id)
    expect(switched?.name).toBe('SwitchTarget')
    expect(getActiveProviderProfileId()).toBe(id)
    expect(process.env.OPENAI_BASE_URL).toBe('https://switched.example.com')
    expect(process.env.OPENAI_API_KEY).toBe('sk-switched')
  })

  // Regression: two terminals share ~/.claude/settings.json. Session A
  // switching profile writes activeProviderProfile, and session B's settings
  // watcher re-materializes the env from that file. Without a session pin,
  // B's process.env flipped to A's provider while B's in-memory model
  // override still belonged to B's provider — requests then carried B's model
  // name to A's endpoint ("model does not exist").
  test('materialize ignores a profile switch made by another session', async () => {
    const {
      saveProviderProfile,
      materializeActiveProvider,
      getActiveProviderProfileId,
      getProfileModelType,
    } = await import('../providerProfiles.js')

    const a = saveProviderProfile({
      name: 'ProviderA',
      modelType: 'openai',
      baseURL: 'https://a.example.com',
      apiKey: 'sk-a',
      sonnetModel: 'a-model',
    })
    const b = saveProviderProfile({
      name: 'ProviderB',
      modelType: 'openai',
      baseURL: 'https://b.example.com',
      apiKey: 'sk-b',
      sonnetModel: 'b-model',
    })

    // Session startup: A is the persisted active profile.
    stored.activeProviderProfile = a
    materializeActiveProvider()
    expect(process.env.OPENAI_BASE_URL).toBe('https://a.example.com')

    // Another session switches to B in the shared settings file, and this
    // session's file watcher re-applies the environment.
    stored.activeProviderProfile = b
    materializeActiveProvider()

    expect(getActiveProviderProfileId()).toBe(a)
    expect(process.env.OPENAI_BASE_URL).toBe('https://a.example.com')
    expect(process.env.OPENAI_API_KEY).toBe('sk-a')
    expect(process.env.OPENAI_DEFAULT_SONNET_MODEL).toBe('a-model')
    expect(getProfileModelType()).toBe('openai')
  })

  test('deleting the active profile clears its env instead of leaking it', async () => {
    const {
      saveProviderProfile,
      materializeActiveProvider,
      deleteProviderProfile,
      getProfileModelType,
    } = await import('../providerProfiles.js')

    const id = saveProviderProfile({
      name: 'Doomed',
      modelType: 'openai',
      baseURL: 'https://doomed.example.com',
      apiKey: 'sk-doomed',
      sonnetModel: 'doomed-model',
    })
    stored.activeProviderProfile = id
    stored.modelType = 'openai'
    materializeActiveProvider()
    expect(process.env.OPENAI_BASE_URL).toBe('https://doomed.example.com')

    deleteProviderProfile(id)

    // No profile is active any more, so its endpoint/key/model must be gone —
    // otherwise the fallback modelType would send requests to a dead endpoint.
    expect(process.env.OPENAI_BASE_URL).toBeUndefined()
    expect(process.env.OPENAI_API_KEY).toBeUndefined()
    expect(process.env.OPENAI_DEFAULT_SONNET_MODEL).toBeUndefined()
    expect(getProfileModelType()).toBe('openai')
  })

  test('an explicit switch in this session still takes effect', async () => {
    const {
      saveProviderProfile,
      materializeActiveProvider,
      activateProviderProfile,
      getActiveProviderProfileId,
      getProfileModelType,
    } = await import('../providerProfiles.js')

    const a = saveProviderProfile({
      name: 'ProviderA',
      modelType: 'openai',
      baseURL: 'https://a.example.com',
    })
    const b = saveProviderProfile({
      name: 'ProviderB',
      modelType: 'gemini',
      baseURL: 'https://b.example.com',
    })

    stored.activeProviderProfile = a
    materializeActiveProvider()
    expect(getProfileModelType()).toBe('openai')

    activateProviderProfile(b)
    expect(getActiveProviderProfileId()).toBe(b)
    expect(getProfileModelType()).toBe('gemini')
    expect(process.env.GEMINI_BASE_URL).toBe('https://b.example.com')
  })

  test('session-scoped switches do not write settings.json unless persist is true', async () => {
    const {
      saveProviderProfile,
      materializeActiveProvider,
      activateProviderProfile,
      deactivateProviderProfile,
      rememberSelectedModel,
      setSessionModelType,
      getActiveProviderProfileId,
      getProfileModelType,
      getProviderProfiles,
    } = await import('../providerProfiles.js')

    const a = saveProviderProfile({
      name: 'ProviderA',
      modelType: 'openai',
      customModels: ['m1', 'm2'],
    })
    const b = saveProviderProfile({
      name: 'ProviderB',
      modelType: 'gemini',
      customModels: ['g1'],
    })

    stored.activeProviderProfile = a
    stored.modelType = 'anthropic'
    materializeActiveProvider()

    activateProviderProfile(b)
    rememberSelectedModel('g1')
    expect(getActiveProviderProfileId()).toBe(b)
    expect(stored.activeProviderProfile).toBe(a)
    expect(
      getProviderProfiles().find(p => p.id === b)?.lastSelectedModel,
    ).toBeUndefined()

    deactivateProviderProfile()
    expect(getActiveProviderProfileId()).toBeUndefined()
    expect(stored.activeProviderProfile).toBe(a)

    setSessionModelType('grok')
    expect(getProfileModelType()).toBe('grok')
    expect(stored.modelType).toBe('anthropic')

    stored.modelType = 'openai'
    setSessionModelType(null)
    expect(getProfileModelType()).toBe('anthropic')
    expect(stored.modelType).toBe('openai')

    activateProviderProfile(b, { persist: true })
    rememberSelectedModel('g1', { persist: true })
    expect(stored.activeProviderProfile).toBe(b)
    expect(getProviderProfiles().find(p => p.id === b)?.lastSelectedModel).toBe(
      'g1',
    )
  })
})
