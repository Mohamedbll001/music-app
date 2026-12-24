// Only the local Ubuntu deployment tool imports this module.
const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

export function workerURL(subdomain) {
  if (typeof subdomain !== 'string' || !label.test(subdomain))
    throw new Error('Expected a single workers.dev subdomain.')
  return 'https://auren-music.' + subdomain + '.workers.dev'
}

export function checkConfig(config) {
  const expected = {
    name: 'auren-music',
    main: 'server/index.ts',
    workers_dev: true,
    preview_urls: false,
    assets: { directory: './dist', run_worker_first: ['/api/*'] },
    durable_objects: { bindings: [{ name: 'SESSIONS', class_name: 'Session' }] },
    migrations: [{ tag: 'v1', new_sqlite_classes: ['Session'] }],
    observability: { enabled: false },
  }
  const extra = Object.keys(config).filter(
    (k) => !Object.hasOwn(expected, k) && k !== '$schema' && k !== 'compatibility_date',
  )
  if (
    extra.length ||
    Object.entries(expected).some(([k, v]) => JSON.stringify(config[k]) !== JSON.stringify(v))
  ) {
    throw new Error(
      'The Worker configuration differs from the reviewed workers.dev and SQLite setup. Deployment stopped.',
    )
  }
}

export function webClient(raw, callback) {
  let web
  try {
    web = JSON.parse(raw).web
  } catch {
    throw new Error('Select an unmodified Google web client JSON download.')
  }
  if (
    !web ||
    typeof web.client_id !== 'string' ||
    !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(web.client_id) ||
    typeof web.client_secret !== 'string' ||
    !/^[\x21-\x7e]{8,512}$/.test(web.client_secret)
  ) {
    throw new Error(
      'Choose OAuth client type Web application and download its JSON file, including the secret.',
    )
  }
  if (!Array.isArray(web.redirect_uris) || !web.redirect_uris.includes(callback)) {
    throw new Error(
      'The web client is missing the exact redirect URI. Add ' +
        callback +
        ' in Google Auth Platform, then download the updated JSON.',
    )
  }
  return { GOOGLE_CLIENT_ID: web.client_id, GOOGLE_CLIENT_SECRET: web.client_secret }
}

export function owner(email, sub = '') {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
    throw new Error('Enter your primary Google email address.')
  if (sub && !/^[A-Za-z0-9_-]{1,255}$/.test(sub)) throw new Error('Invalid Google subject ID.')
  return { OWNER_EMAIL: email.toLowerCase(), ...(sub ? { OWNER_SUB: sub } : {}) }
}

export async function verify(origin, requireGoogle = false) {
  if (!/^https:\/\/auren-music\.([a-z0-9-]+)\.workers\.dev$/.test(origin))
    throw new Error('Expected an Auren workers.dev URL.')
  const get = (path) =>
    fetch(origin + path, { redirect: 'error', signal: AbortSignal.timeout(15000), cache: 'no-store' })
  const [manifest, service, status, library, audio] = await Promise.all(
    ['/manifest.webmanifest', '/sw.js', '/api/status', '/api/library', '/api/audio/unavailable'].map(
      get,
    ),
  )
  if (
    !manifest.ok ||
    (await manifest.json()).name !== 'Auren Music' ||
    !service.ok ||
    !(await service.text()).includes('auren-shell-')
  )
    throw new Error('Auren PWA files were not found on the selected host.')
  const state = await status.json()
  if (
    !status.ok ||
    state.account !== null ||
    typeof state.configured !== 'boolean' ||
    [library, audio].some(
      (r) => r.status !== 401 || !r.headers.get('cache-control')?.includes('no-store'),
    )
  )
    throw new Error('Anonymous access checks failed. Do not use this deployment until checked.')
  if (requireGoogle && !state.configured)
    throw new Error('The server has not received all three Google settings.')
  return state.configured
}
