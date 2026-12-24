import { it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { webClient, owner, workerURL, checkConfig } from '../../scripts/free-config.mjs'

const cfg = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'))
const redirect = workerURL('example') + '/api/callback'

it('accepts the reviewed workers.dev and SQLite config and stops on additions', () => {
  expect(() => checkConfig(cfg)).not.toThrow()
  expect(() => checkConfig({ ...cfg, routes: ['example.com/*'] })).toThrow()
  expect(() => checkConfig({ ...cfg, workers_dev: false })).toThrow()
  expect(() => checkConfig({ ...cfg, migrations: [{ tag: 'v1', new_classes: ['Session'] }] })).toThrow()
})
it('restricts the deployment origin to a workers.dev label', () => {
  expect(redirect).toBe('https://auren-music.example.workers.dev/api/callback')
  for (const bad of ['test/path', 'demo.co', 'foo@attacker', 'foo--', ''])
    expect(() => workerURL(bad)).toThrow()
})
it('accepts only the exact web callback and imports two OAuth values', () => {
  const web = {
    client_id: 'unit-test.apps.googleusercontent.com',
    client_secret: 'unit-test-only',
    redirect_uris: [redirect],
    project_id: 'unused',
  }
  expect(webClient(JSON.stringify({ web }), redirect)).toEqual({
    GOOGLE_CLIENT_ID: web.client_id,
    GOOGLE_CLIENT_SECRET: web.client_secret,
  })
  expect(() => webClient(JSON.stringify({ installed: web }), redirect)).toThrow()
  expect(() => webClient(JSON.stringify({ web }), redirect + '/')).toThrow()
  expect(() => webClient('not json', redirect)).toThrow()
  expect(() => webClient(JSON.stringify({ web: { ...web, client_secret: '' } }), redirect)).toThrow()
})
it('restricts owner values', () => {
  expect(owner('Primary@EXAMPLE.ORG', '123')).toEqual({
    OWNER_EMAIL: 'primary@example.org',
    OWNER_SUB: '123',
  })
  expect(() => owner('bad address')).toThrow()
})
