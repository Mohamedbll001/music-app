import { Library, Observable } from './library'
import { mediaUrl, mime, type Track } from './model'

type Repeat = 'off' | 'all' | 'one'
export type Queue = {
  order: string[]
  base: string[]
  index: number
  repeat: Repeat
  shuffle: boolean
  time: number
}

export function shuffled<T>(list: T[]) {
  const result = list.slice()
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[j], result[i]] = [result[i], result[j]]
  }
  return result
}

export function advance(q: Queue, ended: boolean) {
  if (q.repeat === 'one' && ended) return q.index
  if (q.index + 1 < q.order.length) return q.index + 1
  return q.repeat === 'all' ? 0 : -1
}

export class Player extends Observable {
  readonly audio = new Audio()
  queue: Queue = { order: [], base: [], index: 0, repeat: 'off', shuffle: false, time: 0 }
  playing = false
  waiting = false
  error = ''
  private url = ''
  private generation = 0
  private loaded = ''
  private lastSave = 0
  private progressKey: string
  private queueKey: string
  private unsubscribe: () => void
  private lastTrack?: Track
  private seekingTo?: number
  get current() {
    return this.library.tracks.get(this.queue.order[this.queue.index])
  }
  get duration() {
    return Number.isFinite(this.audio.duration) ? this.audio.duration : this.current?.duration || 0
  }

  constructor(readonly library: Library) {
    super()
    this.progressKey = 'position-' + library.scope
    this.queueKey = 'queue-' + library.scope
    try {
      const raw = localStorage.getItem(this.queueKey)
      if (raw) this.queue = JSON.parse(raw)
      this.queue.time = Number(localStorage.getItem(this.progressKey)) || 0
    } catch {
      /* Safari may disable persistent storage. */
    }
    const a = this.audio
    a.preload = 'metadata'
    a.onloadedmetadata = () => {
      if (this.seekingTo && this.seekingTo < this.duration) a.currentTime = this.seekingTo
      this.seekingTo = undefined
      this.changed()
    }
    a.ontimeupdate = () => {
      if (!this.loaded || this.seekingTo !== undefined) return
      this.queue.time = a.currentTime
      if (Date.now() - this.lastSave > 3000) this.saveTime()
      this.changed()
    }
    a.onplaying = () => {
      this.playing = true
      this.waiting = false
      this.error = ''
      this.sessionState()
      this.changed()
    }
    a.onwaiting = () => {
      this.waiting = true
      this.changed()
    }
    a.onpause = () => {
      this.playing = false
      this.waiting = false
      this.saveTime()
      this.sessionState()
      this.changed()
    }
    a.onended = () => this.next(true)
    a.onerror = () => {
      if (this.loaded)
        this.fail('Can’t play this song. Check your connection, Drive access and audio format.')
    }
    this.unsubscribe = library.subscribe(this.reconcile)
    this.reconcile()
    this.bindSession()
    window.addEventListener('pagehide', this.saveTime)
    document.addEventListener('visibilitychange', this.saveTime)
  }

  private reconcile = () => {
    const q = this.queue
    const exists = (id: string) => this.library.tracks.has(id)
    if (q.order.some((id) => !exists(id))) {
      const missing = !this.current
      const index = q.order.slice(0, q.index).filter(exists).length
      q.order = q.order.filter(exists)
      q.base = q.base.filter(exists)
      q.index = Math.min(index, Math.max(0, q.order.length - 1))
      if (missing) {
        this.reset()
        q.time = 0
      }
      this.save()
    }
    if (this.current !== this.lastTrack) {
      this.lastTrack = this.current
      this.sessionState()
      this.changed()
    }
  }

  private saveTime = () => {
    this.lastSave = Date.now()
    try {
      localStorage.setItem(this.progressKey, String(this.queue.time))
    } catch {
      /* Best effort. */
    }
    this.sessionState()
  }
  private save() {
    try {
      localStorage.setItem(this.queueKey, JSON.stringify(this.queue))
    } catch {
      this.library.notify('Queue could not be saved.')
    }
    this.saveTime()
    this.changed()
  }
  private reset() {
    this.generation++
    this.loaded = ''
    this.audio.pause()
    this.audio.removeAttribute('src')
    this.audio.load()
    if (this.url) URL.revokeObjectURL(this.url)
    this.url = ''
    this.playing = false
    this.waiting = false
    this.error = ''
    this.seekingTo = undefined
  }
  private fail(message: string) {
    this.error = message
    this.playing = false
    this.waiting = false
    this.changed()
    this.library.notify(message)
  }

  private async start() {
    const t = this.current
    if (!t) return
    if (!t.offline && !navigator.onLine) {
      this.fail('This song isn’t downloaded. Choose a song from Downloads.')
      return
    }
    const generation = this.generation
    this.waiting = true
    this.error = ''
    this.changed()
    try {
      if (this.loaded !== t.id || this.audio.error) {
        let source = mediaUrl(t)
        if (t.offline) {
          const bytes = await this.library.bytes(t.id)
          if (generation !== this.generation) return
          if (!bytes) throw new Error('Download missing')
          if (this.url) URL.revokeObjectURL(this.url)
          source = this.url = URL.createObjectURL(new Blob([bytes], { type: mime(t) }))
        }
        this.seekingTo = this.queue.time
        this.loaded = t.id
        this.audio.src = source
      }
      await this.audio.play()
    } catch (e) {
      if (generation !== this.generation || (e as Error).name === 'AbortError') return
      this.fail(
        (e as Error).name === 'NotAllowedError'
          ? 'Tap play to resume audio.'
          : 'Can’t play this song. Check the file or reconnect Drive.',
      )
    }
  }
  toggle = () => {
    if (this.waiting || this.playing) {
      this.generation++
      this.audio.pause()
      this.waiting = false
      this.playing = false
      this.changed()
    } else void this.start()
  }
  play = (tracks: Track[], index = 0, mix = this.queue.shuffle) => {
    if (!tracks.length) return
    const base = tracks.map((t) => t.id)
    const order = mix ? [base[index], ...shuffled(base.filter((_, i) => i !== index))] : base.slice()
    this.queue = { ...this.queue, base, order, shuffle: mix }
    this.select(mix ? 0 : index)
  }
  select = (index: number) => {
    if (!this.queue.order[index]) return
    this.reset()
    this.queue.index = index
    this.queue.time = 0
    this.save()
    void this.start()
  }
  next = (ended = false) => {
    const index = advance(this.queue, ended)
    if (index >= 0) this.select(index)
    else if (ended) {
      this.audio.pause()
      this.seek(0)
      this.playing = false
      this.changed()
    } else this.library.notify('End of queue')
  }
  previous = () => {
    if (this.queue.time > 3 || this.queue.index === 0) this.seek(0)
    else this.select(this.queue.index - 1)
  }
  seek = (value: number) => {
    const time = Math.max(0, Math.min(value, this.duration || value))
    this.queue.time = time
    if (this.loaded && this.audio.readyState >= 1) this.audio.currentTime = time
    else this.seekingTo = time
    this.saveTime()
    this.changed()
  }
  shuffle = () => {
    const q = this.queue
    if (!q.order.length) return
    const current = q.order[q.index]
    q.shuffle = !q.shuffle
    q.order = q.shuffle
      ? [current, ...shuffled(q.order.filter((_, i) => i !== q.index))]
      : q.base.slice()
    q.index = q.order.indexOf(current)
    this.save()
  }
  repeat = () => {
    const q = this.queue
    q.repeat = q.repeat === 'off' ? 'all' : q.repeat === 'all' ? 'one' : 'off'
    this.save()
    this.library.notify({ off: 'Repeat off', all: 'Repeat all', one: 'Repeat one' }[q.repeat])
  }
  enqueue = (id: string, first: boolean) => {
    const q = this.queue
    const at = first ? q.index + 1 : q.order.length
    const original = first ? q.base.indexOf(q.order[q.index]) + 1 : q.base.length
    q.order.splice(at, 0, id)
    q.base.splice(original, 0, id)
    this.save()
    this.library.notify(first ? 'Playing next' : 'Added to queue')
  }
  edit = (index: number, delta: 0 | 1 | -1) => {
    const q = this.queue
    if (index <= q.index || index + delta <= q.index || index + delta >= q.order.length) return
    const [id] = q.order.splice(index, 1)
    if (delta) q.order.splice(index + delta, 0, id)
    else q.base.splice(q.base.lastIndexOf(id), 1)
    if (!q.shuffle) q.base = q.order.slice()
    this.save()
  }

  private sessionState() {
    if (!('mediaSession' in navigator)) return
    const session = navigator.mediaSession
    const t = this.current
    try {
      if (!t) {
        session.metadata = null
        session.playbackState = 'none'
        return
      }
      if (
        session.metadata?.title !== t.title ||
        session.metadata.artist !== t.artist ||
        session.metadata.artwork?.[0]?.src !== t.artwork
      ) {
        session.metadata = new MediaMetadata({
          title: t.title,
          artist: t.artist,
          album: t.album,
          artwork: t.artwork ? [{ src: t.artwork, type: 'image/jpeg' }] : [],
        })
      }
      session.playbackState = this.playing ? 'playing' : 'paused'
      if (this.duration > 0)
        session.setPositionState({
          duration: this.duration,
          position: Math.min(this.duration, this.queue.time),
          playbackRate: 1,
        })
    } catch {
      /* Media Session support varies across iOS releases. */
    }
  }
  private bindSession(remove = false) {
    if (!('mediaSession' in navigator)) return
    const handlers: Partial<Record<MediaSessionAction, MediaSessionActionHandler>> = {
      play: () => {
        void this.start()
      },
      pause: () => this.audio.pause(),
      nexttrack: () => this.next(),
      previoustrack: this.previous,
      seekto: (e) => this.seek(e.seekTime ?? 0),
      seekforward: (e) => this.seek(this.queue.time + (e.seekOffset ?? 10)),
      seekbackward: (e) => this.seek(this.queue.time - (e.seekOffset ?? 10)),
    }
    for (const [action, handler] of Object.entries(handlers)) {
      try {
        navigator.mediaSession.setActionHandler(action as MediaSessionAction, remove ? null : handler)
      } catch {
        /* Unsupported action. */
      }
    }
  }
  close(clear = false) {
    this.unsubscribe()
    this.reset()
    window.removeEventListener('pagehide', this.saveTime)
    document.removeEventListener('visibilitychange', this.saveTime)
    this.bindSession(true)
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = null
    if (clear) {
      localStorage.removeItem(this.progressKey)
      localStorage.removeItem(this.queueKey)
    }
  }
}
