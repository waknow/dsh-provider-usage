/**
 * Browser-half regression: the provider ring must read the service the
 * composer's model selector already shows, not the Host's global "highest
 * used" provider, while a new Session has no message yet.
 *
 * `client.js` is a ModuleLoader factory over React; this file renders the
 * registered entry with a minimal hook runtime, so the choice is checked in
 * node --test without a browser.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath, pathToFileURL } from 'node:url'

const CLIENT = fileURLToPath(new URL('../client.js', import.meta.url))

/* ------------------------------------------------------------------ stubs */

const cells = []
const effects = []
let hookIndex = 0

/**
 * Shallow dependency comparison for the hook runtime.
 * @param {unknown} left - previous dependencies.
 * @param {unknown} right - next dependencies.
 * @returns {boolean} whether both lists match.
 */
function sameDeps(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) {
    if (!Object.is(left[index], right[index])) return false
  }
  return true
}

/** The slice of React the bundle uses. */
const react = {
  Fragment: Symbol('fragment'),
  createElement(type, props, ...children) {
    return { type, props: Object.assign({}, props, { children }) }
  },
  useState(initial) {
    const at = hookIndex
    hookIndex += 1
    if (!(at in cells)) cells[at] = typeof initial === 'function' ? initial() : initial
    return [cells[at], function () {}]
  },
  useMemo(factory, deps) {
    const at = hookIndex
    hookIndex += 1
    const kept = cells[at]
    if (kept === undefined || !sameDeps(kept.deps, deps)) cells[at] = { deps, value: factory() }
    return cells[at].value
  },
  useRef(initial) {
    const at = hookIndex
    hookIndex += 1
    if (!(at in cells)) cells[at] = { current: initial }
    return cells[at]
  },
  useEffect(effect) {
    effects.push(effect)
  },
  useSyncExternalStore(_subscribe, getSnapshot) {
    return getSnapshot()
  },
  Component: class Component {
    constructor(props) {
      this.props = props
      this.state = {}
    }

    setState(patch) {
      Object.assign(this.state, patch)
    }
  },
}

/** Usage snapshot the stubbed Host route answers: OpenCode is the global leader. */
const STATE = {
  fetchedAt: Date.now(),
  providers: [
    {
      id: 'opencode', kind: 'opencode', name: 'OpenCode Go', status: 'ok',
      windows: [{ id: 'monthly', percent: 41 }],
      primary: { windowId: 'monthly', percent: 41 },
    },
    {
      id: 'ollama', kind: 'ollama', name: 'Ollama Cloud', status: 'ok',
      windows: [{ id: 'period', percent: 62 }],
      primary: { windowId: 'period', percent: 62 },
    },
  ],
  selection: { providerId: 'opencode', windowId: 'monthly', percent: 41 },
  overview: {},
}

globalThis.document = {
  hidden: false,
  documentElement: { getAttribute: () => 'zh-CN' },
  head: { appendChild() {} },
  getElementById: () => null,
  createElement: () => ({ id: '', textContent: '', parentNode: null }),
  addEventListener() {},
  removeEventListener() {},
}
globalThis.fetch = async () => ({ ok: true, json: async () => ({ ok: true, value: activeState }) })

let captured = null
let activeState = STATE
let importSeq = 0
globalThis.window = {
  __ModuleLoader__: {
    load(spec) { captured = spec },
  },
}

let registeredComponent = null

/**
 * Load a fresh bundle instance whose route answers one snapshot.
 * @param {Record<string, unknown>} state - snapshot the stubbed Host returns.
 * @returns {Promise<Record<string, unknown>>} the plugin face.
 */
async function loadPlugin(state) {
  activeState = state
  captured = null
  importSeq += 1
  await import(pathToFileURL(CLIENT).href + '?case=' + importSeq)
  return captured.factory(name => (name === 'react' ? react : { createPortal: () => null }))
}

/**
 * Mount the bundle against stub slot and locale faces.
 * @param {unknown} service - the modelDirectories face, or null to omit it.
 * @param {Record<string, unknown>} plugin - the loaded plugin face.
 * @returns {Function} the registered entry component.
 */
function mount(service, plugin) {
  registeredComponent = null
  plugin.apply({
    get: name => (name === 'modelDirectories' ? service : undefined),
    slots: {
      inject(_name, factory) { factory() },
      register(_definition, component) { registeredComponent = component; return () => {} },
    },
    locale: { register: () => () => {}, bind: () => () => '' },
    effect: () => () => {},
  })
  return registeredComponent
}

/**
 * The stubbed per-Session model directory the composer seat reads.
 * @param {{ provider: string, model: string }} current - the selection the selector shows.
 * @returns {{ store: { getSnapshot: () => Record<string, unknown>, subscribe: () => () => void } }} the directory.
 */
function directoryOf(current) {
  const snapshot = {
    current, groups: [], failures: [], status: 'ready', pending: null, error: null, routable: true,
  }
  return {
    store: {
      getSnapshot: () => snapshot,
      subscribe: () => () => {},
    },
  }
}

/**
 * Render the registered entry, settle its stubbed usage probe, then render again.
 * @param {Function} component - the registered guarded entry.
 * @param {Record<string, unknown>} props - slot props.
 * @returns {Promise<{ element: Record<string, any>, cleanups: Array<Function> }>} rendered tree and cleanups.
 */
async function renderEntry(component, props) {
  cells.length = 0
  const instance = new component(props)
  const guarded = component.prototype.render.call(instance)
  hookIndex = 0
  effects.length = 0
  guarded.type(guarded.props)
  const cleanups = effects.map(effect => effect()).filter(cleanup => typeof cleanup === 'function')
  await new Promise(resolve => setTimeout(resolve, 20))
  hookIndex = 0
  effects.length = 0
  const element = guarded.type(guarded.props)
  cleanups.push(...effects.map(effect => effect()).filter(cleanup => typeof cleanup === 'function'))
  return { element, cleanups }
}

/* ------------------------------------------------------------------ tests */

test('blank Session rings the provider its model selector shows', async () => {
  const plugin = await loadPlugin(STATE)
  const entry = mount({ directoryFor: () => directoryOf({ provider: 'ollama', model: 'kimi-k2' }) }, plugin)
  const { element, cleanups } = await renderEntry(entry, {
    sessionId: 'session-blank',
    t: key => key,
    useProjection: () => ({ lastUsed: null, next: null }),
  })
  for (const cleanup of cleanups) cleanup()
  const trigger = element.props.children[0]
  assert.equal(element.props['data-dsh-provider-usage'], 'ollama')
  assert.match(String(trigger.props['aria-label']), /Ollama Cloud/)
  assert.match(String(trigger.props['aria-label']), /62%/)
})

test('a recorded Session selection outranks the catalog default', async () => {
  const plugin = await loadPlugin(STATE)
  const entry = mount({ directoryFor: () => directoryOf({ provider: 'opencode', model: 'other' }) }, plugin)
  const { element, cleanups } = await renderEntry(entry, {
    sessionId: 'session-recorded',
    t: key => key,
    useProjection: () => ({ lastUsed: null, next: { provider: 'ollama', model: 'kimi-k2' } }),
  })
  for (const cleanup of cleanups) cleanup()
  assert.equal(element.props['data-dsh-provider-usage'], 'ollama')
})

test('without the model directory the Host fallback still applies', async () => {
  const plugin = await loadPlugin(STATE)
  const entry = mount(null, plugin)
  const { element, cleanups } = await renderEntry(entry, {
    sessionId: 'session-legacy',
    t: key => key,
    useProjection: () => ({ lastUsed: null, next: null }),
  })
  for (const cleanup of cleanups) cleanup()
  assert.equal(element.props['data-dsh-provider-usage'], 'opencode')
})

test('an unrecognized provider hides the entry instead of borrowing a reading', async () => {
  const plugin = await loadPlugin(STATE)
  const directory = directoryOf({ provider: 'deepseek', model: 'deepseek-chat' })
  directory.store.getSnapshot().groups = [{ id: 'deepseek', name: 'DeepSeek', models: [] }]
  const entry = mount({ directoryFor: () => directory }, plugin)
  const { element, cleanups } = await renderEntry(entry, {
    sessionId: 'session-unknown',
    t: key => key,
    useProjection: () => ({ lastUsed: null, next: { provider: 'deepseek', model: 'deepseek-chat' } }),
  })
  for (const cleanup of cleanups) cleanup()
  assert.equal(element, null)
})

test('a provider whose probe failed hides the entry instead of borrowing a reading', async () => {
  const failing = {
    ...STATE,
    providers: [
      STATE.providers[0],
      {
        id: 'ollama', kind: 'ollama', name: 'Ollama Cloud', status: 'error',
        windows: [], error: { code: 'unauthorized', message: 'denied' },
      },
    ],
  }
  const plugin = await loadPlugin(failing)
  const entry = mount({ directoryFor: () => directoryOf({ provider: 'ollama', model: 'kimi-k2' }) }, plugin)
  const { element, cleanups } = await renderEntry(entry, {
    sessionId: 'session-error',
    t: key => key,
    useProjection: () => ({ lastUsed: null, next: { provider: 'ollama', model: 'kimi-k2' } }),
  })
  for (const cleanup of cleanups) cleanup()
  assert.equal(element, null)
})

test('an Open Design provider without its Control Key keeps a logo-only entry', async () => {
  const state = {
    ...STATE,
    providers: [
      STATE.providers[0],
      {
        id: 'opendesign', kind: 'opendesign', name: 'Open Design', status: 'error',
        windows: [], error: { code: 'control-key-required', message: 'missing key' },
        controlKey: { configured: false, source: 'none', writable: true },
      },
    ],
    selection: { providerId: 'opencode', windowId: 'monthly', percent: 41 },
  }
  const plugin = await loadPlugin(state)
  const entry = mount({ directoryFor: () => directoryOf({ provider: 'opendesign', model: 'claude-haiku-5.5' }) }, plugin)
  const { element, cleanups } = await renderEntry(entry, {
    sessionId: 'session-opendesign-missing-key',
    t: key => key,
    useProjection: () => ({ lastUsed: null, next: { provider: 'opendesign', model: 'claude-haiku-5.5' } }),
  })
  for (const cleanup of cleanups) cleanup()
  assert.equal(element.props['data-dsh-provider-usage'], 'opendesign')
  const trigger = element.props.children[0]
  const mark = trigger.props.children[0]
  assert.equal(mark.props.kind, 'opendesign')
  assert.equal(mark.props.id, 'opendesign')
  assert.equal(trigger.props.children[1], null)
  assert.equal(trigger.props.children[2], null)
  assert.match(String(trigger.props['aria-label']), /Open Design/)
  const rendered = mark.type(mark.props)
  assert.match(rendered.props.className, /dsh-pu-logo--opendesign/)
})

test('an Open Design provider renders its own logo and reading', async () => {
  const state = {
    ...STATE,
    providers: [{
      id: 'opendesign', kind: 'opendesign', name: 'Open Design', status: 'ok',
      windows: [{ id: 'rolling', percent: 32.5 }, { id: 'weekly', percent: 6 }],
      primary: { windowId: 'rolling', percent: 32.5 },
    }],
    selection: { providerId: 'opendesign', windowId: 'rolling', percent: 32.5 },
  }
  const plugin = await loadPlugin(state)
  const entry = mount({ directoryFor: () => directoryOf({ provider: 'opendesign', model: 'claude-haiku-5.5' }) }, plugin)
  const { element, cleanups } = await renderEntry(entry, {
    sessionId: 'session-opendesign',
    t: key => key,
    useProjection: () => ({ lastUsed: null, next: { provider: 'opendesign', model: 'claude-haiku-5.5' } }),
  })
  for (const cleanup of cleanups) cleanup()
  assert.equal(element.props['data-dsh-provider-usage'], 'opendesign')
  const trigger = element.props.children[0]
  const mark = trigger.props.children[0]
  assert.equal(mark.props.kind, 'opendesign')
  const rendered = mark.type(mark.props)
  assert.match(rendered.props.className, /dsh-pu-logo--opendesign/)
  assert.match(String(trigger.props['aria-label']), /33%/)
})
