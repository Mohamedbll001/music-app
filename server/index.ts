import { DurableObject } from 'cloudflare:workers'
import { Drive, Failure } from './drive'
import {
  authorize,
  digest,
  lifetime,
  random,
  refresh,
  signIn,
  type Config,
  type Pending,
  type Grant,
} from './auth'

interface Env extends Config {
  SESSIONS: DurableObjectNamespace<Session>
}
type Identity = Pick<Grant, 'sub' | 'email' | 'access'>

// The DO binding is only available inside this Worker. Each object has a random
// session key. The browser holds an opaque handle, never Google's tokens.
export class Session extends DurableObject<Env> {
  async begin(redirect: string) {
    const pending: Pending = {
      redirect,
      nonce: random(),
      state: random(),
      verifier: random(),
      expires: Date.now() + 600000,
    }
    await this.ctx.storage.put('pending', pending)
    await this.ctx.storage.setAlarm(pending.expires)
    return authorize(pending, this.env)
  }

  async finish(state: string, code: string, redirect: string) {
    const p = await this.ctx.storage.get<Pending>('pending')
    if (!p || p.expires < Date.now() || p.redirect !== redirect || p.state !== state) return 'state'
    if (!(await this.ctx.storage.delete('pending'))) return 'state'
    try {
      const grant = await signIn(this.env, p, code)
      await this.ctx.storage.put('grant', grant)
      await this.ctx.storage.setAlarm(grant.until)
      return 'ok'
    } catch (e) {
      return e instanceof Failure && e.status === 403 ? e.message : 'oauth'
    }
  }

  async identity(): Promise<Identity | null> {
    return this.ctx.blockConcurrencyWhile(async () => {
      let grant = await this.ctx.storage.get<Grant>('grant')
      if (
        !grant ||
        grant.until <= Date.now() ||
        grant.email.toLowerCase() !== this.env.OWNER_EMAIL.trim().toLowerCase() ||
        (this.env.OWNER_SUB && grant.sub !== this.env.OWNER_SUB)
      )
        return null
      if (grant.expires < Date.now() + 60000) {
        try {
          grant = await refresh(this.env, grant)
        } catch (e) {
          if (e instanceof Failure && e.status === 401) {
            await this.ctx.storage.deleteAll()
            return null
          }
          throw e
        }
        await this.ctx.storage.put('grant', grant)
      }
      return { sub: grant.sub, email: grant.email, access: grant.access }
    })
  }

  async clear() {
    await this.ctx.storage.deleteAll()
  }
  async alarm() {
    await this.clear()
  }
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status })
}

async function route(req: Request, env: Env) {
  const url = new URL(req.url)
  const path = url.pathname
  if (!path.startsWith('/api/')) throw new Failure(404, 'Not found.')
  const secure = url.protocol === 'https:'
  if (!secure && !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Failure(400, 'Use HTTPS.')
  const prefix = secure ? '__Host-auren-' : 'auren-'
  const cookie = (kind: string, value: string, age: number) =>
    prefix +
    kind +
    '=' +
    value +
    '; HttpOnly; Path=/; SameSite=Lax; Max-Age=' +
    age +
    (secure ? '; Secure' : '')
  const session = async (kind: string) => {
    const id = req.headers
      .get('Cookie')
      ?.split(';')
      .map((x) => x.trim())
      .find((x) => x.startsWith(prefix + kind + '='))
      ?.split('=')[1]
    return id && /^[A-Za-z0-9_-]{43}$/.test(id) ? env.SESSIONS.getByName(await digest(id)) : null
  }
  const configured = !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.OWNER_EMAIL)
  const callback = url.origin + '/api/callback'
  if (path === '/api/callback' && req.method === 'GET') {
    const attempt = await session('login')
    const code = url.searchParams.get('code')
    const result = !code
      ? 'cancelled'
      : !attempt
        ? 'state'
        : await attempt.finish(url.searchParams.get('state') || '', code, callback)
    const headers = new Headers({ Location: '/?auth=' + result })
    headers.append('Set-Cookie', cookie('login', '', 0))
    if (result === 'ok') {
      const handle = req.headers
        .get('Cookie')!
        .split(';')
        .map((x) => x.trim())
        .find((x) => x.startsWith(prefix + 'login='))!
        .split('=')[1]
      headers.append('Set-Cookie', cookie('session', handle, lifetime))
    }
    return new Response(null, { status: 303, headers })
  }
  if (
    req.headers.get('Sec-Fetch-Site') === 'cross-site' ||
    (req.method === 'POST' &&
      (req.headers.get('Origin') !== url.origin || req.headers.get('X-Auren') !== '1'))
  )
    throw new Failure(403, 'Open Auren directly.')
  if (path === '/api/login' && req.method === 'POST') {
    if (!configured) return json({ configured: false }, 503)
    const id = random()
    const location = await env.SESSIONS.getByName(await digest(id)).begin(callback)
    const response = json({ location })
    response.headers.append('Set-Cookie', cookie('login', id, 600))
    return response
  }
  const current = await session('session')
  if (path === '/api/logout' && req.method === 'POST') {
    await current?.clear()
    const response = json({ ok: true })
    response.headers.append('Set-Cookie', cookie('session', '', 0))
    return response
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new Failure(405, 'Method unavailable.')
  const owner = configured && current ? await current.identity() : null
  if (path === '/api/status')
    return json({ configured, account: owner ? { id: owner.sub, email: owner.email } : null })
  if (!owner) throw new Failure(401, 'Please reconnect Google Drive.')
  const drive = new Drive(owner.access)
  if (path === '/api/library')
    return json(
      await drive.page(
        url.searchParams.get('folder') || '',
        url.searchParams.get('cursor') || undefined,
      ),
    )
  if (path.startsWith('/api/audio/')) return drive.stream(path.slice(11), req)
  throw new Failure(404, 'Unknown endpoint.')
}

export default {
  async fetch(req: Request, env: Env) {
    let response: Response
    try {
      response = await route(req, env)
    } catch (e) {
      response =
        e instanceof Failure
          ? json({ error: e.message }, e.status)
          : json({ error: 'Could not reach Google. Try again later.' }, 502)
    }
    response.headers.set('Cache-Control', 'private, no-store')
    response.headers.set('X-Content-Type-Options', 'nosniff')
    response.headers.set('Cross-Origin-Resource-Policy', 'same-origin')
    response.headers.set('Referrer-Policy', 'no-referrer')
    response.headers.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
    return response
  },
}
