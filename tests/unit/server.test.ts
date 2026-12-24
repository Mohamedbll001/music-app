import { afterEach, expect, it, vi } from 'vitest'
import { Drive, driveScope } from '../../server/drive'
import { authorize, isOwner, random } from '../../server/auth'

const config = {
  OWNER_EMAIL: 'owner@gmail.com',
  GOOGLE_CLIENT_ID: 'id',
  GOOGLE_CLIENT_SECRET: 'unused-test-value',
}
const identity = { email_verified: true, sub: '123', email: config.OWNER_EMAIL }
const drive = new Drive('unit-test')
const album = {
  id: 'album',
  name: 'My Music',
  parents: ['root'],
  mimeType: 'application/vnd.google-apps.folder',
  shared: false,
  ownedByMe: true,
  trashed: false,
}
const song = {
  ...album,
  id: 'track',
  name: 'audio.M4A',
  mimeType: 'audio/mp4',
  parents: ['album'],
  capabilities: { canDownload: true },
  size: '50',
}
function upstream(...items: unknown[]) {
  const fn = vi.fn(async (_url: string, _init: { headers: Headers }) => {
    const x = items.shift()
    if (!x) throw new Error('Unexpected request')
    return x instanceof Response ? x : Response.json(x)
  })
  vi.stubGlobal('fetch', fn)
  return fn
}
afterEach(() => vi.unstubAllGlobals())

it('rejects an unexpected or unverified owner and requires a pinned ID for third-party email', () => {
  expect(isOwner(identity, config)).toBe(true)
  expect(isOwner({ ...identity, email: 'stranger@gmail.com' }, config)).toBe(false)
  expect(isOwner({ ...identity, email_verified: false }, config)).toBe(false)
  const email = 'owner@example.net'
  const external = { ...config, OWNER_EMAIL: email }
  expect(isOwner({ ...identity, email }, external)).toBe(false)
  expect(isOwner({ ...identity, email }, { ...external, OWNER_SUB: '123' })).toBe(true)
  expect(isOwner({ ...identity, email, hd: 'example.net' }, external)).toBe(true)
  expect(isOwner(identity, { ...config, OWNER_SUB: '999' })).toBe(false)
})

it('authorizes exactly the three required scopes and sends a challenge, never the verifier', async () => {
  const verifier = random()
  const url = new URL(
    await authorize(
      {
        verifier,
        redirect: 'https://localhost/api/callback',
        nonce: random(),
        state: random(),
        expires: 1000,
      },
      config,
    ),
  )
  expect(url.origin).toBe('https://accounts.google.com')
  expect(url.searchParams.get('code_challenge_method')).toBe('S256')
  expect(url.searchParams.get('scope')).toBe('openid email ' + driveScope)
  expect(url.href).not.toContain(verifier)
  expect(url.href).not.toContain(config.GOOGLE_CLIENT_SECRET)
})
it.each([[], [album, album], [{ ...album, shared: true }], [{ ...album, ownedByMe: false }]])(
  'fails closed on missing, duplicate and shared roots %j',
  async (...files) => {
    upstream({ files })
    await expect(drive.root()).rejects.toThrow()
  },
)
it('lists only owned audio and folders, respecting page tokens and excluding shortcuts', async () => {
  const api = upstream(
    { files: [album] },
    {
      files: [
        song,
        { ...song, name: 'note.txt' },
        { ...song, shared: true },
        { ...song, mimeType: 'application/vnd.google-apps.shortcut' },
        { ...song, parents: ['another'] },
        { ...album, id: 'nested', parents: ['album'] },
      ],
      nextPageToken: 'next',
    },
  )
  const page = await drive.page('', 'token')
  expect(page.tracks.map((t) => t.id)).toEqual(['track'])
  expect(page.folders.map((f) => f.id)).toEqual(['nested'])
  expect(page.cursor).toBe('next')
  expect(api.mock.calls[1][0]).toContain('pageToken=token')
})
it('rejects items outside the root and shared ancestors before requesting media', async () => {
  const api = upstream(
    { files: [album] },
    { ...song, parents: ['other'] },
    { ...album, id: 'other', shared: true },
  )
  await expect(drive.stream('track', new Request('https://test/'))).rejects.toMatchObject({
    status: 403,
  })
  expect(api).toHaveBeenCalledTimes(3)
})
it('does not accept an arbitrary Drive query or multi-range', async () => {
  const api = upstream({ files: [album] })
  await expect(drive.page("x' or 'root")).rejects.toMatchObject({ status: 400 })
  await expect(
    drive.stream('track', new Request('https://test/', { headers: { Range: 'bytes=2-3,4-5' } })),
  ).rejects.toMatchObject({ status: 416 })
  expect(api).toHaveBeenCalledTimes(1)
})
it('forwards a seek range and returns the original partial body and media headers only', async () => {
  const api = upstream(
    { files: [album] },
    song,
    new Response('abc', {
      status: 206,
      headers: { 'Content-Range': 'bytes 2-4/50', 'X-Private': 'private' },
    }),
  )
  const res = await drive.stream(
    'track',
    new Request('https://test/', { headers: { Range: 'bytes=2-4' } }),
  )
  expect(api.mock.calls[2][1].headers.get('Range')).toBe('bytes=2-4')
  expect(res.status).toBe(206)
  expect(res.headers.get('Content-Type')).toBe('audio/mp4')
  expect(res.headers.get('Content-Range')).toBe('bytes 2-4/50')
  expect(res.headers.has('X-Private')).toBe(false)
  expect(await res.text()).toBe('abc')
})
