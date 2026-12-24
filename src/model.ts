export type SourceFile = { id: string; name: string; size: number; modified: string }
export interface Track extends SourceFile {
  title: string
  artist: string
  album: string
  folder: string
  duration?: number
  artwork?: string
  color?: string
  tagged?: boolean
  offline?: boolean
}
export type Playlist = { id: string; name: string; songs: string[] }
export interface Preferences {
  favorites: string[]
  playlists: Playlist[]
  lastSync?: number
}
interface Page {
  root: string
  cursor?: string
  folders: { id: string; name: string }[]
  tracks: SourceFile[]
}

export const mediaUrl = (t: Track) => '/api/audio/' + encodeURIComponent(t.id)
export const mime = (t: SourceFile) => (/\.m4a$/i.test(t.name) ? 'audio/mp4' : 'audio/mpeg')
export const filename = (file: SourceFile) => file.name.replace(/\.(mp3|m4a)$/i, '')
export const sameVersion = (a: SourceFile, b: SourceFile) =>
  a.id === b.id && a.modified === b.modified && a.size === b.size
export const clock = (value = 0) =>
  Number.isFinite(value)
    ? Math.floor(value / 60) + ':' + String(Math.floor(value % 60)).padStart(2, '0')
    : '0:00'

export function fromFile(f: SourceFile, folder: string, old?: Track): Track {
  const prev = old && sameVersion(f, old) ? old : null
  const title = prev && prev.title !== filename(prev) ? prev.title : filename(f)
  return { artist: 'Unknown artist', album: '', ...prev, ...f, title, folder }
}

export async function getJSON<T>(path: string, signal?: AbortSignal, post = false): Promise<T> {
  const response = await fetch('/api/' + path, {
    signal,
    cache: 'no-store',
    ...(post ? { method: 'POST', headers: { 'X-Auren': '1' } } : {}),
  })
  const body = await response.json()
  if (!response.ok) throw new Error(body.error || 'Unable to connect. Try again.')
  return body as T
}

export async function scan(signal: AbortSignal, progress: (n: number) => void) {
  const pending = [{ id: '', path: 'My Music' }]
  const seen = new Set<string>()
  const files = new Map<string, SourceFile & { folder: string }>()
  let root = ''
  for (let i = 0; i < pending.length; i++) {
    const { id, path } = pending[i]
    if (seen.has(id)) continue
    seen.add(id)
    let cursor = ''
    do {
      const params = new URLSearchParams({ folder: id, cursor })
      const page: Page = await getJSON('library?' + params, signal)
      if (root && root !== page.root) throw new Error('My Music changed during sync. Please retry.')
      root = page.root
      seen.add(root)
      for (const folder of page.folders)
        pending.push({ id: folder.id, path: path + ' / ' + folder.name })
      for (const entry of page.tracks) files.set(entry.id, { ...entry, folder: path })
      progress(files.size)
      cursor = page.cursor || ''
    } while (cursor)
  }
  return [...files.values()]
}

export function search(tracks: Track[], query: string) {
  const terms = query.trim().toLowerCase().split(/\s+/)
  return tracks.filter((t) => {
    const words = [t.title, t.artist, t.album, t.name, t.folder].join(' ').toLowerCase()
    return terms.every((term) => words.includes(term))
  })
}
