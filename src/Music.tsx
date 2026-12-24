import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import {
  CircleCheck,
  Cloud,
  CloudOff,
  FolderPlus,
  Heart,
  LibraryBig,
  ListMusic,
  Search,
  Download,
  Play,
  Shuffle,
  Ellipsis,
  Settings,
  RefreshCw,
  Plus,
  ArrowLeft,
  Trash2,
  ArrowDownToLine,
  ListPlus,
  ListEnd,
  ListStart,
  Disc3,
  LogOut,
  LoaderCircle,
  ShieldCheck,
  Smartphone,
  FolderOpen,
  ChevronRight,
  Music2,
  Pencil,
  MinusCircle,
} from 'lucide-react'
import { clock, search, type Playlist, type Track } from './model'
import type { Library } from './library'
import type { Player } from './player'
import { Cover, Label, Like, Playback, QueueList } from './Playback'
import { Brand, Guide, login, Modal, type GuideName } from './shared'

const pages = [
  ['Library', LibraryBig],
  ['Search', Search],
  ['Favorites', Heart],
  ['Playlists', ListMusic],
  ['Downloads', Download],
] as const
type Page = (typeof pages)[number][0]
type Sheet =
  | 'settings'
  | 'queue'
  | 'menu'
  | 'choose'
  | 'playlist'
  | 'delete'
  | 'exit'
  | 'remove'
  | GuideName
type Props = {
  library: Library
  player: Player
  email: string
  connected: boolean
  onExit: (clear: boolean) => void
}
const count = (n: number) => n + ' song' + (n === 1 ? '' : 's')

export function Music({ library: lib, player: p, email, connected, onExit }: Props) {
  useSyncExternalStore(lib.subscribe, lib.snapshot)
  const [page, setPage] = useState<Page>('Library')
  const [picked, pick] = useState<string>()
  const [term, setTerm] = useState('')
  const [sheet, show] = useState<Sheet>()
  const [selected, select] = useState<string>()
  const [expanded, expand] = useState(false)
  const [online, setOnline] = useState(navigator.onLine)
  const [name, setName] = useState('')
  const [editing, setEditing] = useState(false)
  const [limit, setLimit] = useState(100)
  const picker = useRef<HTMLInputElement>(null)
  const { favorites, playlists, lastSync } = lib.prefs
  const playlist = playlists.find((x) => x.id === picked)
  const item = selected ? lib.tracks.get(selected) : undefined
  const all = [...lib.tracks.values()].sort((a, b) => b.modified.localeCompare(a.modified))
  const offline = all.filter((t) => t.offline)
  const list = playlist
    ? lib.resolve(playlist.songs)
    : page === 'Search'
      ? search(all, term)
      : page === 'Favorites'
        ? lib.resolve(favorites)
        : page === 'Downloads'
          ? offline
          : all
  const isLists = page === 'Playlists' && !playlist
  const allowSync = connected && !lib.local
  const active = useSyncExternalStore(p.subscribe, () => p.current?.id + '-' + p.playing)
  const busy = !!lib.syncStatus
  const close = () => show(undefined)
  const navigate = (next: Page, id?: string) => {
    setPage(next)
    pick(id)
    setTerm('')
    setLimit(100)
    close()
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    function restore() {
      setOnline(true)
      if (allowSync) void lib.sync()
      else if (!lib.local) location.reload()
    }
    function offline() {
      setOnline(false)
    }
    function resume() {
      if (
        document.visibilityState === 'visible' &&
        navigator.onLine &&
        allowSync &&
        Date.now() - (lib.prefs.lastSync || 0) > 300000
      )
        void lib.sync()
    }
    window.addEventListener('online', restore)
    window.addEventListener('offline', offline)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.removeEventListener('online', restore)
      window.removeEventListener('offline', offline)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [allowSync, lib])

  function menu(t: Track) {
    select(t.id)
    show('menu')
  }
  function addTo(pl: Playlist) {
    if (!item) return
    if (pl.songs.includes(item.id)) lib.notify('Already in ' + pl.name)
    else {
      lib.update({
        playlists: playlists.map((x) => (x.id === pl.id ? { ...x, songs: [...x.songs, item.id] } : x)),
      })
      lib.notify('Added to ' + pl.name)
    }
    close()
  }
  function create(edit = false, withTrack = false) {
    setName(edit ? playlist?.name || '' : '')
    setEditing(edit)
    if (!withTrack) select(undefined)
    show('playlist')
  }
  function submit() {
    if (!name.trim()) return
    if (editing)
      lib.update({
        playlists: playlists.map((x) => (x.id === picked ? { ...x, name: name.trim() } : x)),
      })
    else {
      const pl = { id: crypto.randomUUID(), name: name.trim(), songs: item ? [item.id] : [] }
      lib.update({ playlists: [pl, ...playlists] })
      lib.notify(item ? 'Added to ' + pl.name : 'Playlist created')
    }
    close()
  }
  const connect = () => login(() => show('setup'), lib.notify)
  const add = (
    <button className="secondary" disabled={busy} onClick={() => picker.current?.click()}>
      <Plus size={18} />
      Add files
    </button>
  )
  const sync = (
    <button className="secondary" disabled={busy || !online} onClick={() => void lib.sync()}>
      <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
      Sync
    </button>
  )
  const newPlaylist = (
    <button className="primary" onClick={() => create()}>
      <Plus size={19} />
      New playlist
    </button>
  )
  const cards = playlists.map((pl) => {
    const tracks = lib.resolve(pl.songs)
    return (
      <button
        className="playlist-row"
        key={pl.id}
        onClick={() => (sheet === 'choose' ? addTo(pl) : navigate('Playlists', pl.id))}
      >
        <Cover track={tracks[0]} />
        <div className="grow min-w-0">
          <h3 className="truncate">{pl.name}</h3>
          <p>{count(tracks.length)}</p>
        </div>
        <ChevronRight size={19} />
      </button>
    )
  })
  const blank = {
    Library: lib.local
      ? 'Add MP3 and M4A files from this device.'
      : 'Upload MP3 or M4A files to My Music in Google Drive, then tap Sync.',
    Search: term ? 'Try a different song, artist or album.' : 'Your library is empty.',
    Favorites: 'Tap the heart on any song to keep it here.',
    Playlists: playlist
      ? 'Open a song’s menu and choose Add to playlist.'
      : 'Create a playlist to collect songs for any mood.',
    Downloads: 'Choose Download in a song’s menu to keep it on this device.',
  }
  return (
    <div className={'workspace ' + (p.current ? 'has-player' : '')} data-active={active}>
      <aside>
        <Brand />
        <nav aria-label="Main">
          {pages.map(([label, Icon]) => (
            <button
              key={label}
              aria-current={page === label ? 'page' : undefined}
              onClick={() => navigate(label)}
            >
              <Icon size={22} />
              {label}
            </button>
          ))}
        </nav>
        <button className="settings-link" onClick={() => show('settings')}>
          <Settings size={20} />
          Settings
        </button>
      </aside>
      <main className="library">
        <header className="flex justify-between items-center gap-2">
          <Brand />
          <div className="status flex gap-2 items-center">
            {lib.local ? (
              <FolderOpen size={17} />
            ) : online && connected ? (
              <Cloud size={18} />
            ) : (
              <CloudOff size={18} />
            )}
            {lib.syncStatus ||
              (lib.local
                ? 'On this device'
                : !online
                  ? 'Offline'
                  : connected
                    ? 'My Music'
                    : 'Disconnected')}
          </div>
          <div className="flex items-center gap-2">
            {lib.local ? (
              add
            ) : allowSync ? (
              sync
            ) : (
              <button className="secondary" onClick={connect}>
                Reconnect
              </button>
            )}
            <button aria-label="Settings" className="circle" onClick={() => show('settings')}>
              <Settings size={19} />
            </button>
          </div>
        </header>
        {!online && !lib.local && (
          <p className="notice">Offline · {count(offline.length)} saved on this device</p>
        )}
        {lib.error && (
          <p className="notice" role="alert">
            {lib.error}
          </p>
        )}
        {!connected && !lib.local && online && (
          <p className="notice">Reconnect Google Drive to stream and sync your music.</p>
        )}
        {playlist && (
          <button className="flex gap-2 items-center mb-4 text-sm" onClick={() => navigate('Playlists')}>
            <ArrowLeft size={17} />
            Playlists
          </button>
        )}
        <section
          className={'library-title ' + (page === 'Search' || isLists ? 'compact' : '')}
          style={{ '--tone': list[0]?.color || '#835790' } as CSSProperties}
        >
          <div className="min-w-0">
            <h1>{playlist?.name || page}</h1>
            {page === 'Search' ? (
              <label className="search flex items-center gap-3">
                <Search size={20} />
                <input
                  type="search"
                  autoFocus
                  placeholder="Songs, artists, albums or folders"
                  value={term}
                  onChange={(e) => {
                    setTerm(e.target.value)
                    setLimit(100)
                  }}
                />
              </label>
            ) : isLists ? (
              newPlaylist
            ) : (
              <>
                <p className="detail">
                  {count(list.length)}
                  {page === 'Downloads'
                    ? ' · ' + (offline.reduce((sum, t) => sum + t.size, 0) / 1048576).toFixed(1) + ' MB'
                    : ''}
                </p>
                <div className="flex items-center gap-2 mt-5">
                  {!!list.length && (
                    <>
                      <button className="primary" onClick={() => p.play(list, 0, false)}>
                        <Play size={17} fill="currentColor" />
                        Play
                      </button>
                      <button
                        className="secondary"
                        onClick={() => p.play(list, Math.floor(Math.random() * list.length), true)}
                      >
                        <Shuffle size={17} />
                        Shuffle
                      </button>
                    </>
                  )}
                  {playlist && (
                    <>
                      <button
                        className="circle"
                        aria-label="Rename playlist"
                        onClick={() => create(true)}
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        className="circle"
                        aria-label="Delete playlist"
                        onClick={() => show('delete')}
                      >
                        <Trash2 size={16} />
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
          {page !== 'Search' && !isLists && list.length > 0 && <Cover track={list[0]} large />}
        </section>
        {!isLists && list.length > 0 ? (
          <div className="songs">
            <h2>
              {page === 'Search' ? count(list.length) : page === 'Library' ? 'Recently added' : 'Songs'}
            </h2>
            {list.slice(0, limit).map((track, i) => (
              <div
                className={'song flex items-center ' + (p.current?.id === track.id ? 'selected' : '')}
                key={track.id}
              >
                <button
                  className="song-info"
                  aria-label={'Play ' + track.title}
                  onClick={() => p.play(list, i)}
                >
                  <Cover track={track} />
                  <Label track={track} />
                  <span className="album truncate">{track.album}</span>
                  {!lib.local && track.offline && <CircleCheck size={15} className="active" />}
                  <span className="duration">{track.duration ? clock(track.duration) : ''}</span>
                </button>
                <Like active={favorites.includes(track.id)} click={() => lib.favorite(track.id)} />
                <button
                  className="control"
                  aria-label={'Options for ' + track.title}
                  onClick={() => menu(track)}
                >
                  <Ellipsis size={21} />
                </button>
              </div>
            ))}
            {limit < list.length && (
              <button className="secondary mt-5" onClick={() => setLimit(limit + 100)}>
                Show more
              </button>
            )}
          </div>
        ) : isLists && cards.length ? (
          <div>{cards}</div>
        ) : (
          <div className="empty">
            {busy ? (
              <LoaderCircle className="animate-spin" size={38} />
            ) : isLists ? (
              <FolderPlus size={44} />
            ) : (
              <Disc3 size={44} />
            )}
            <h2>
              {busy
                ? lib.syncStatus
                : isLists
                  ? 'No playlists yet'
                  : page === 'Search' && term
                    ? 'No matches'
                    : 'No songs yet'}
            </h2>
            {!busy && <p className="detail">{blank[page]}</p>}
            {!busy && page === 'Library' && (lib.local ? add : allowSync ? sync : null)}
          </div>
        )}
        <input
          hidden
          type="file"
          ref={picker}
          aria-label="Import music"
          multiple
          accept=".mp3,.m4a,audio/mpeg,audio/mp4"
          onChange={(e) => {
            void lib.add(Array.from(e.target.files || []))
            e.target.value = ''
            navigate('Library')
          }}
        />
      </main>
      <Playback
        player={p}
        open={() => expand(true)}
        close={() => expand(false)}
        expanded={expanded}
        queue={() => show('queue')}
        menu={menu}
      />
      {sheet === 'queue' && <QueueList player={p} close={close} />}
      {sheet === 'menu' && item && (
        <Modal title="Song options" close={close}>
          <div className="flex gap-3 items-center">
            <Cover track={item} />
            <Label track={item} />
          </div>
          <p className="detail mb-4">
            {item.folder} · {item.name.split('.').at(-1)?.toUpperCase()} ·{' '}
            {(item.size / 1048576).toFixed(1)} MB
          </p>
          <div className="menu">
            <button
              onClick={() => {
                p.enqueue(item.id, true)
                close()
              }}
            >
              <ListStart />
              Play next
            </button>
            <button
              onClick={() => {
                p.enqueue(item.id, false)
                close()
              }}
            >
              <ListEnd />
              Add to queue
            </button>
            <button onClick={() => show('choose')}>
              <ListPlus />
              Add to playlist
            </button>
            {playlist?.songs.includes(item.id) && (
              <button
                onClick={() => {
                  lib.update({
                    playlists: playlists.map((pl) =>
                      pl === playlist ? { ...pl, songs: pl.songs.filter((id) => id !== item.id) } : pl,
                    ),
                  })
                  close()
                }}
              >
                <MinusCircle />
                Remove from playlist
              </button>
            )}
            <button
              disabled={lib.downloads.has(item.id)}
              onClick={() => {
                if (lib.local) show('remove')
                else {
                  void lib.download(item)
                  close()
                }
              }}
            >
              {lib.downloads.has(item.id) ? (
                <>
                  <LoaderCircle className="animate-spin" />
                  Downloading…
                </>
              ) : item.offline ? (
                <>
                  <Trash2 />
                  {lib.local ? 'Remove from device' : 'Remove download'}
                </>
              ) : (
                <>
                  <ArrowDownToLine />
                  Download
                </>
              )}
            </button>
          </div>
        </Modal>
      )}
      {sheet === 'choose' && (
        <Modal title="Add to playlist" close={close}>
          <div className="mb-4">{newPlaylistButton()}</div>
          {cards}
        </Modal>
      )}
      {sheet === 'playlist' && (
        <Modal title={editing ? 'Rename playlist' : 'New playlist'} close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <label className="search flex items-center gap-3 mb-5">
              <Music2 size={20} />
              <input
                required
                autoFocus
                maxLength={80}
                placeholder="Playlist name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <button disabled={!name.trim()} className="primary w-full">
              {editing ? 'Save' : 'Create'}
            </button>
          </form>
        </Modal>
      )}
      {sheet === 'settings' && (
        <Modal title="Settings" close={close}>
          <h3 className="truncate">{lib.local ? 'On this device' : email || 'Drive disconnected'}</h3>
          <p className="detail mb-4">
            {lib.local
              ? 'Imported files stay in this browser.'
              : lastSync
                ? 'Last synced ' + new Date(lastSync).toLocaleString()
                : 'Waiting for first sync'}
          </p>
          <div className="menu">
            <button onClick={connect}>
              <Cloud />
              {lib.local ? 'Connect Google Drive' : 'Reconnect Google Drive'}
            </button>
            <button onClick={() => show('privacy')}>
              <ShieldCheck />
              Your privacy
            </button>
            <button onClick={() => show('install')}>
              <Smartphone />
              Install app
            </button>
            {lib.local && (
              <button onClick={() => onExit(false)}>
                <LogOut />
                Back to welcome
              </button>
            )}
            <button onClick={() => show('exit')}>
              <Trash2 />
              {lib.local ? 'Clear local library' : 'Sign out and clear this device'}
            </button>
          </div>
        </Modal>
      )}
      {(sheet === 'privacy' || sheet === 'install' || sheet === 'setup') && (
        <Guide name={sheet} close={close} />
      )}
      {(sheet === 'delete' || sheet === 'exit' || sheet === 'remove') && (
        <Modal
          title={
            sheet === 'delete'
              ? 'Delete playlist?'
              : sheet === 'remove'
                ? 'Remove song?'
                : lib.local
                  ? 'Clear local library?'
                  : 'Sign out?'
          }
          close={close}
        >
          <p className="detail">
            {sheet === 'delete'
              ? 'Your songs will stay in the library.'
              : sheet === 'remove'
                ? 'This removes the imported copy from this browser.'
                : 'This clears this library’s downloads, playlists, favorites and queue on this device. Your original files stay untouched.'}
          </p>
          <button
            className="primary mt-6 w-full"
            onClick={() => {
              if (sheet === 'delete') {
                lib.update({ playlists: playlists.filter((pl) => pl !== playlist) })
                navigate('Playlists')
              } else if (sheet === 'remove' && item) void lib.download(item)
              else void onExit(true)
              close()
            }}
          >
            Confirm
          </button>
        </Modal>
      )}
      {lib.note && !expanded && (
        <div className="toast" role="status">
          {lib.note}
        </div>
      )}
    </div>
  )

  function newPlaylistButton() {
    return (
      <button className="secondary" onClick={() => create(false, true)}>
        <Plus size={19} />
        New playlist
      </button>
    )
  }
}
