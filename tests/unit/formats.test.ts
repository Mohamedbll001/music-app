import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { parseFromTokenizer } from 'music-metadata'
import { DriveReader } from '../../src/metadata'
import { fromFile } from '../../src/model'

afterEach(() => vi.unstubAllGlobals())

it.each(['mp3', 'm4a'])(
  'extracts %s tags and artwork from a seekable source without reading the whole file',
  async (ext) => {
    const dir = mkdtempSync(join(tmpdir(), 'auren-codecs-'))
    const name = 'audio.' + ext
    try {
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'anullsrc=r=44100:cl=stereo',
        '-i',
        'public/icon-180.png',
        '-map',
        '0:a',
        '-map',
        '1:v',
        '-t',
        ext === 'mp3' ? '60' : '480',
        '-c:a',
        ext === 'mp3' ? 'libmp3lame' : 'aac',
        '-c:v',
        'copy',
        '-disposition:v',
        'attached_pic',
        '-metadata',
        'title=Tag test',
        '-metadata',
        'artist=Test artist',
        '-metadata',
        'album=Test album',
        join(dir, name),
      ])
      const bytes = readFileSync(join(dir, name))
      let total = 0
      vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
        const [start, end] = new Headers(init.headers).get('Range')!.slice(6).split('-').map(Number)
        total += end - start + 1
        return new Response(bytes.subarray(start, end + 1), {
          status: 206,
          headers: { 'Content-Range': 'bytes ' + start + '-' + end + '/' + bytes.length },
        })
      })
      const t = fromFile({ name, id: 'file', size: bytes.length, modified: '2026-01-01' }, 'My Music')
      const result = await parseFromTokenizer(new DriveReader(t, new AbortController().signal))
      expect(result.common.title).toBe('Tag test')
      expect(result.common.artist).toBe('Test artist')
      expect(result.common.album).toBe('Test album')
      expect(result.common.picture?.[0].data.length).toBeGreaterThan(0)
      expect(total).toBeLessThan(bytes.length)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
  15000,
)
