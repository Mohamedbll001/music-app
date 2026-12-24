import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { fromFile, mediaUrl, scan, sameVersion, type Preferences, type Track } from './model'

interface Schema extends DBSchema {
  tracks: { key: string; value: Track }
  audio: { key: string; value: ArrayBuffer }
  settings: { key: string; value: Preferences }
}
export async function database(scope: string) {
  return openDB<Schema>('auren-' + scope, 1, {
    upgrade(db) {
      db.createObjectStore('tracks', { keyPath: 'id' })
      db.createObjectStore('audio')
      db.createObjectStore('settings')
    },
  })
}

export class Observable {
  private listeners = new Set<() => void>()
  private version = 0
  snapshot = () => this.version
  subscribe = (callback: () => void) => {
    this.listeners.add(callback)
    return () => {
      this.listeners.delete(callback)
    }
  }
  changed = () => {
    this.version++
    this.listeners.forEach((fn) => fn())
  }
}

export class Library extends Observable {
  tracks = new Map<string, Track>()
  prefs: Preferences = { favorites: [], playlists: [] }
  syncStatus = ''
  error = ''
  note = ''
  downloads = new Set<string>()
  private controller = new AbortController()
  private tagController = new AbortController()
  // A tag read and a full download can finish while a scan is in flight.
  // Serialize only the short IndexedDB commits, never the network requests.
  private writing = Promise.resolve()
  private commit(work: () => Promise<void>) {
    const done = this.writing.then(() => {
      this.signal.throwIfAborted()
      return work()
    })
    this.writing = done.catch(() => {})
    return done
  }
  private timer?: number
  private db!: IDBPDatabase<Schema>
  constructor(readonly scope: string) {
    super()
  }
  get local() {
    return this.scope === 'local'
  }
  get signal() {
    return this.controller.signal
  }

  async load() {
    this.db = await database(this.scope)
    const [tracks, prefs] = await Promise.all([
      this.db.getAll('tracks'),
      this.db.get('settings', 'prefs'),
    ])
    this.tracks = new Map(tracks.map((t) => [t.id, t]))
    if (prefs) this.prefs = prefs
    this.changed()
  }
  async clear() {
    this.controller.abort()
    this.tagController.abort()
    await this.writing
    const tx = this.db.transaction(['tracks', 'audio', 'settings'], 'readwrite')
    await Promise.all([
      tx.done,
      ...Array.from(tx.objectStoreNames, (store) => tx.objectStore(store).clear()),
    ])
    this.tracks.clear()
  }
  close() {
    this.controller.abort()
    this.tagController.abort()
    clearTimeout(this.timer)
    this.db?.close()
  }
  notify = (message: string) => {
    this.note = message
    this.changed()
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => {
      this.note = ''
      this.changed()
    }, 3200)
  }
  update(data: Partial<Preferences>) {
    this.prefs = { ...this.prefs, ...data }
    if (!this.signal.aborted)
      this.db
        .put('settings', this.prefs, 'prefs')
        .catch(() => this.notify('Could not save changes. Check device storage.'))
    this.changed()
  }
  favorite(id: string) {
    const list = this.prefs.favorites
    this.update({ favorites: list.includes(id) ? list.filter((x) => x !== id) : [id, ...list] })
  }
  resolve(ids: string[]) {
    return ids.map((id) => this.tracks.get(id)).filter((t): t is Track => !!t)
  }
  async sync() {
    if (this.local || this.syncStatus || this.signal.aborted) return
    this.error = ''
    this.syncStatus = 'Looking for music…'
    this.tagController.abort()
    this.changed()
    try {
      const files = await scan(this.signal, (count) => {
        this.syncStatus = 'Found ' + count + ' songs…'
        this.changed()
      })
      await this.commit(async () => {
        const next = new Map(
          files.map(({ folder, ...f }) => [f.id, fromFile(f, folder, this.tracks.get(f.id))]),
        )
        const tx = this.db.transaction(['tracks', 'audio'], 'readwrite')
        const writes: Promise<unknown>[] = []
        for (const [id, old] of this.tracks) {
          const current = next.get(id)
          if (!current) writes.push(tx.objectStore('tracks').delete(id))
          if (old.offline && (!current || !sameVersion(old, current)))
            writes.push(tx.objectStore('audio').delete(id))
        }
        for (const t of next.values()) {
          const old = this.tracks.get(t.id)
          if (!old || !sameVersion(t, old) || old.folder !== t.folder || t.name !== old.name)
            writes.push(tx.objectStore('tracks').put(t))
        }
        await Promise.all([...writes, tx.done])
        this.tracks = next
        this.update({ lastSync: Date.now() })
      })
      this.signal.throwIfAborted()
      this.tagController = new AbortController()
      void this.readTags(
        [...this.tracks.values()].filter((t) => !t.tagged),
        this.tagController.signal,
      ).catch(() => this.notify('Unable to load the metadata reader.'))
    } catch (e) {
      this.error =
        e instanceof TypeError
          ? 'Could not reach Drive. Your downloads are still available.'
          : (e as Error).message
    } finally {
      this.syncStatus = ''
      this.changed()
    }
  }
  private async readTags(tracks: Track[], signal: AbortSignal) {
    if (!tracks.length) return
    const { metadata } = await import('./metadata')
    for (const track of tracks) {
      if (signal.aborted || !navigator.onLine) return
      try {
        const tags = await metadata(track, signal)
        await this.commit(async () => {
          const current = this.tracks.get(track.id)
          if (signal.aborted || !current || !sameVersion(current, track)) return
          const updated = { ...current, ...tags }
          await this.db.put('tracks', updated)
          this.tracks.set(track.id, updated)
          this.changed()
        })
      } catch {
        /* Keep the filename and retry unreadable tags on the next sync. */
      }
    }
  }
  bytes(id: string) {
    return this.db.get('audio', id)
  }
  private async store(track: Track, bytes?: ArrayBuffer) {
    return this.commit(async () => {
      if (bytes && bytes.byteLength !== track.size) throw new Error('Incomplete audio file.')
      const current = this.tracks.get(track.id)
      if (!this.local && (!current || !sameVersion(track, current)))
        throw new Error('The song changed. Try again.')
      const item = { ...(this.local ? track : current!), offline: !!bytes }
      const tx = this.db.transaction(['tracks', 'audio'], 'readwrite')
      const audio = tx.objectStore('audio')
      const tracks = tx.objectStore('tracks')
      await Promise.all([
        tx.done,
        bytes ? audio.put(bytes, track.id) : audio.delete(track.id),
        !bytes && this.local ? tracks.delete(track.id) : tracks.put(item),
      ])
      if (!bytes && this.local) this.tracks.delete(track.id)
      else this.tracks.set(item.id, item)
      this.changed()
    })
  }
  async download(t: Track) {
    if (this.downloads.has(t.id)) return
    this.downloads.add(t.id)
    this.changed()
    try {
      if (t.offline) {
        await this.store(t)
        this.notify(this.local ? 'Removed from this device' : 'Removed download')
      } else {
        void navigator.storage?.persist?.().catch(() => false)
        const res = await fetch(mediaUrl(t), { signal: this.signal })
        if (!res.ok) throw new Error('Download failed. Check Drive access.')
        const bytes = await res.arrayBuffer()
        await this.store(t, bytes)
        this.notify('Available offline')
      }
    } catch (e) {
      this.notify(e instanceof DOMException ? 'Check your device storage.' : (e as Error).message)
    } finally {
      this.downloads.delete(t.id)
      this.changed()
    }
  }
  async add(files: File[]) {
    if (!this.local || this.syncStatus) return
    const music = files.filter((f) => /\.(m4a|mp3)$/i.test(f.name) && f.size)
    if (!music.length) return this.notify('Choose MP3 or M4A files.')
    try {
      this.syncStatus = 'Importing…'
      this.changed()
      const { metadata } = await import('./metadata')
      for (const file of music) {
        const id = 'local-' + file.name + '-' + file.size + '-' + file.lastModified
        const track = fromFile(
          { id, name: file.name, size: file.size, modified: new Date(file.lastModified).toISOString() },
          'On this device',
        )
        const tags = await metadata(track, this.signal, file).catch(() => ({}))
        await this.store({ ...track, ...tags }, await file.arrayBuffer())
      }
    } catch {
      this.notify('Import interrupted. Check available storage.')
    } finally {
      this.syncStatus = ''
      this.changed()
    }
  }
}
