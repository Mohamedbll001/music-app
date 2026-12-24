import { base64url, createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose'
import { driveScope, Failure } from './drive'

export interface Config {
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
  OWNER_EMAIL: string
  OWNER_SUB?: string
}
export interface Pending {
  state: string
  verifier: string
  nonce: string
  expires: number
  redirect: string
}
export interface Grant {
  sub: string
  email: string
  access: string
  refresh: string
  expires: number
  until: number
}
export const lifetime = 30 * 86400
export const random = () => base64url.encode(crypto.getRandomValues(new Uint8Array(32)))
export const digest = async (v: string) =>
  base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))))
const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'))

export function isOwner(identity: JWTPayload, env: Config) {
  const email = typeof identity.email === 'string' && identity.email.toLowerCase()
  return !!(
    identity.sub &&
    email &&
    identity.email_verified === true &&
    email === env.OWNER_EMAIL.trim().toLowerCase() &&
    (env.OWNER_SUB ? env.OWNER_SUB === identity.sub : email.endsWith('@gmail.com') || identity.hd)
  )
}

export async function authorize(pending: Pending, env: Config) {
  return (
    'https://accounts.google.com/o/oauth2/v2/auth?' +
    new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      response_type: 'code',
      redirect_uri: pending.redirect,
      scope: 'openid email ' + driveScope,
      state: pending.state,
      nonce: pending.nonce,
      access_type: 'offline',
      prompt: 'select_account consent',
      code_challenge_method: 'S256',
      code_challenge: await digest(pending.verifier),
    })
  )
}

type Tokens = {
  access_token: string
  expires_in: number
  refresh_token?: string
  id_token?: string
  scope?: string
  error?: string
}
async function exchange(env: Config, params: Record<string, string>) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      ...params,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
    }),
  })
  const data = (await response.json()) as Tokens
  if (data.error === 'invalid_grant') throw new Failure(401, 'Reconnect Google Drive to continue.')
  if (!response.ok || !data.access_token || !data.expires_in)
    throw new Failure(502, 'Google sign-in is unavailable. Check the OAuth configuration.')
  return data
}

export async function signIn(env: Config, pending: Pending, code: string): Promise<Grant> {
  const data = await exchange(env, {
    code,
    code_verifier: pending.verifier,
    redirect_uri: pending.redirect,
    grant_type: 'authorization_code',
  })
  if (!data.id_token || !data.refresh_token || !data.scope?.split(' ').includes(driveScope))
    throw new Failure(403, 'permission')
  const { payload } = await jwtVerify(data.id_token, keys, {
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    audience: env.GOOGLE_CLIENT_ID,
    algorithms: ['RS256'],
    requiredClaims: ['exp', 'iat', 'sub', 'nonce'],
  })
  if (
    payload.nonce !== pending.nonce ||
    (payload.azp && payload.azp !== env.GOOGLE_CLIENT_ID) ||
    !isOwner(payload, env)
  )
    throw new Failure(403, 'owner')
  return {
    access: data.access_token,
    refresh: data.refresh_token,
    expires: Date.now() + data.expires_in * 1000,
    sub: payload.sub!,
    email: String(payload.email),
    until: Date.now() + lifetime * 1000,
  }
}

export async function refresh(env: Config, grant: Grant): Promise<Grant> {
  const data = await exchange(env, { grant_type: 'refresh_token', refresh_token: grant.refresh })
  return {
    ...grant,
    access: data.access_token,
    expires: Date.now() + data.expires_in * 1000,
    refresh: data.refresh_token || grant.refresh,
  }
}
