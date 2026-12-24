import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'

test('only public shell and configuration status are available anonymously', async ({
  page,
  request,
}) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /Your music/ })).toBeVisible()
  await page.getByText('Continue with Google').click()
  await expect(page.getByText('Google sign-in isn’t configured')).toBeVisible()
  await page.getByText('Got it').click()
  await page.getByText('Private by design').click()
  await expect(page.getByText('Read-only Drive access')).toBeVisible()
  for (const path of ['/api/library', '/api/audio/unknown']) {
    const res = await request.get(path)
    expect(res.status()).toBe(401)
    expect(res.headers()['cache-control']).toContain('no-store')
  }
  expect((await request.post('/api/login')).status()).toBe(403)
  const callback = await request.get('/api/callback?code=invalid&state=no-session', { maxRedirects: 0 })
  expect(callback.headers().location).toBe('/?auth=state')
  const vars = await request.get('/.dev.vars')
  expect(vars.status()).toBe(404)
})

test('real browser import, tags, playback, seek, playlists, queue and offline restart', async ({
  page,
  context,
}, info) => {
  // Temporary silence with embedded tags for decoder tests. Never bundled.
  const files = ['mp3', 'm4a'].map((ext, i) => {
    const filename = info.outputPath('audio.' + ext)
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=44100:cl=stereo',
      '-i',
      'public/icon-512.png',
      '-map',
      '0:a',
      '-map',
      '1:v',
      '-t',
      '32',
      '-c:a',
      i ? 'aac' : 'libmp3lame',
      '-c:v',
      'copy',
      '-disposition:v',
      'attached_pic',
      '-metadata',
      'title=Decoder ' + (i + 1),
      '-metadata',
      'artist=Audio test',
      '-metadata',
      'album=Codec checks',
      filename,
    ])
    return filename
  })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.locator('input[type=file]').setInputFiles(files)
  await expect(page.getByText('Decoder 1')).toBeVisible()
  await expect(page.getByText('Decoder 2')).toBeVisible()
  await expect(page.locator('.song img')).toHaveCount(2)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Search').click()
  await page.getByRole('searchbox').fill('decoder 1')
  await expect(page.locator('.song')).toHaveCount(1)
  await button('Add to favorites').click()
  await button('Options for Decoder 1').click()
  await button('Add to playlist').click()
  await button('New playlist').click()
  await page.getByPlaceholder('Playlist name').fill('Browser test')
  await button('Create').click()
  await button('Playlists').click()
  await page.getByText('Browser test', { exact: true }).click()
  await expect(button('Play Decoder 1')).toBeVisible()
  await button('Favorites').click()
  await button('Play Decoder 1').click()
  await expect(button('Pause')).toBeVisible()
  await button('Now playing').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Pause' }).click()
  await page.getByRole('slider').fill('12')
  await expect(page.getByText('0:12', { exact: true })).toBeVisible()
  await button('Repeat off').click()
  await expect(button('Repeat all')).toBeVisible()
  await button('Close').click()
  await button('Library').click()
  await button('Options for Decoder 2').click()
  await button('Play next').click()
  await button('Queue').click()
  await expect(dialog.getByText('Decoder 2')).toBeVisible()
  await button('Close').click()
  await context.setOffline(true)
  await page.reload()
  await expect(button('Now playing')).toBeVisible()
  await button('Now playing').click()
  await expect(page.getByText('0:12', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Pause' })).toBeVisible()
  await expect(dialog.getByText('0:13', { exact: true })).toBeVisible()
  await button('Close').click()
  await button('Next').click()
  await expect(page.locator('.mini-title')).toContainText('Decoder 2')
  if (await page.evaluate(() => !!new Audio().canPlayType('audio/mp4; codecs="mp4a.40.2"'))) {
    await button('Now playing').click()
    await expect(dialog.getByText('0:01', { exact: true })).toBeVisible()
    await button('Close').click()
  }
  await button('Downloads').click()
  await expect(page.locator('.song')).toHaveCount(2)
  expect(errors).toEqual([])
})
