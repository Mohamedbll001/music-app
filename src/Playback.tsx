import { useSyncExternalStore, type CSSProperties } from 'react'
import {
  Pause,
  Play,
  SkipBack,
  SkipForward,
  LoaderCircle,
  ListMusic,
  Repeat,
  Repeat1,
  Shuffle,
  Heart,
  Disc3,
  Ellipsis,
  ArrowUp,
  ArrowDown,
  X,
} from 'lucide-react'
import { type Track, clock } from './model'
import type { Player } from './player'
import { Modal } from './shared'

export function Cover({ track, large = false }: { track?: Track; large?: boolean }) {
  return (
    <div className={'cover ' + (large ? 'large' : '')}>
      {track?.artwork ? (
        <img alt="" loading={large ? 'eager' : 'lazy'} src={track.artwork} />
      ) : (
        <Disc3 size={large ? 85 : 24} />
      )}
    </div>
  )
}

export function Label({ track }: { track: Track }) {
  return (
    <div className="label min-w-0">
      <strong className="truncate">{track.title}</strong>
      <span className="truncate">{track.artist}</span>
    </div>
  )
}

export function Like({ active, click }: { active: boolean; click: () => void }) {
  return (
    <button
      className={'control ' + (active ? 'active' : '')}
      onClick={click}
      aria-label={active ? 'Remove from favorites' : 'Add to favorites'}
    >
      <Heart size={21} fill={active ? 'currentColor' : 'none'} />
    </button>
  )
}

function Transport({ player: p, full = false }: { player: Player; full?: boolean }) {
  const Icon = p.waiting ? LoaderCircle : p.playing ? Pause : Play
  const { shuffle, repeat } = p.queue
  return (
    <div className="transport flex items-center">
      {full && (
        <button
          className={'control ' + (shuffle ? 'active' : '')}
          aria-pressed={shuffle}
          aria-label="Shuffle"
          onClick={p.shuffle}
        >
          <Shuffle size={22} />
        </button>
      )}
      <button className="control back" aria-label="Previous" onClick={p.previous}>
        <SkipBack fill="currentColor" size={full ? 28 : 19} />
      </button>
      <button
        className="control play"
        aria-label={p.playing || p.waiting ? 'Pause' : 'Play'}
        onClick={p.toggle}
      >
        <Icon
          className={p.waiting ? 'animate-spin' : ''}
          size={full ? 31 : 23}
          fill={p.waiting ? 'none' : 'currentColor'}
        />
      </button>
      <button className="control" aria-label="Next" onClick={() => p.next()}>
        <SkipForward fill="currentColor" size={full ? 28 : 19} />
      </button>
      {full && (
        <button
          className={'control ' + (repeat !== 'off' ? 'active' : '')}
          aria-label={'Repeat ' + repeat}
          onClick={p.repeat}
        >
          {repeat === 'one' ? <Repeat1 size={23} /> : <Repeat size={23} />}
        </button>
      )}
    </div>
  )
}

type PlaybackProps = {
  player: Player
  open: () => void
  queue: () => void
  close: () => void
  menu: (track: Track) => void
  expanded: boolean
}
export function Playback({ player: p, open, queue, close, menu, expanded }: PlaybackProps) {
  useSyncExternalStore(p.subscribe, p.snapshot)
  const t = p.current
  if (!t) return null
  const lib = p.library
  const percent = Math.min(100, (100 * p.queue.time) / (p.duration || 1)) + '%'
  const style = { '--tone': t.color || '#6f4385', '--progress': percent } as CSSProperties
  const like = <Like click={() => lib.favorite(t.id)} active={lib.prefs.favorites.includes(t.id)} />
  return (
    <>
      <div className="mini" style={style}>
        <button
          className="mini-title flex items-center gap-3 min-w-0 text-left"
          aria-label="Now playing"
          onClick={open}
        >
          <Cover track={t} />
          <Label track={t} />
        </button>
        {like}
        <Transport player={p} />
        <button className="control" aria-label="Queue" onClick={queue}>
          <ListMusic size={22} />
        </button>
        <div className="mini-progress" />
      </div>
      {expanded && (
        <Modal title="Now playing" close={close} extra="now">
          <div className="now-body" style={style}>
            <Cover large track={t} />
            <div className="now-label flex items-center gap-1">
              <Label track={t} />
              {like}
              <button className="control" onClick={() => menu(t)} aria-label="Song options">
                <Ellipsis />
              </button>
            </div>
            {t.album && <p className="text-sm text-white/70 truncate mt-1">{t.album}</p>}
            <input
              type="range"
              aria-label="Seek"
              className="seek"
              min="0"
              max={p.duration || p.queue.time || 1}
              step=".1"
              value={p.queue.time}
              onChange={(e) => p.seek(e.currentTarget.valueAsNumber)}
            />
            <div className="flex justify-between text-xs tabular-nums text-white/70">
              <span>{clock(p.queue.time)}</span>
              <span>{clock(p.duration)}</span>
            </div>
            {p.error && (
              <p className="auth-error" role="alert">
                {p.error}
              </p>
            )}
            {lib.note && !p.error && (
              <div className="playback-note" role="status">
                {lib.note}
              </div>
            )}
            <Transport player={p} full />
            <button className="secondary w-full" onClick={queue}>
              <ListMusic size={20} />
              Queue · {p.queue.index + 1} of {p.queue.order.length}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}

export function QueueList({ player: p, close }: { player: Player; close: () => void }) {
  useSyncExternalStore(p.subscribe, p.snapshot)
  const { order, index } = p.queue
  return (
    <Modal title="Playback queue" close={close}>
      <div className="flex items-center justify-between mb-3">
        <p className="detail">{order.length - index - 1} up next</p>
        <button
          className={'control ' + (p.queue.shuffle ? 'active' : '')}
          aria-label="Shuffle queue"
          onClick={p.shuffle}
        >
          <Shuffle size={20} />
        </button>
      </div>
      {order.map((id, i) => {
        const t = p.library.tracks.get(id)
        return (
          t && (
            <div key={i} className="flex gap-1 items-center py-2">
              <button
                aria-label={'Play ' + t.title}
                className={
                  'grow flex items-center gap-2 min-w-0 text-left ' + (i === index ? 'active' : '')
                }
                onClick={() => p.select(i)}
              >
                <Cover track={t} />
                <Label track={t} />
              </button>
              {i > index && (
                <div className="queue-actions flex">
                  <button
                    className="control"
                    aria-label="Move up"
                    onClick={() => p.edit(i, -1)}
                    disabled={i === index + 1}
                  >
                    <ArrowUp size={17} />
                  </button>
                  <button
                    className="control"
                    aria-label="Move down"
                    onClick={() => p.edit(i, 1)}
                    disabled={i === order.length - 1}
                  >
                    <ArrowDown size={17} />
                  </button>
                  <button
                    className="control"
                    aria-label="Remove from queue"
                    onClick={() => p.edit(i, 0)}
                  >
                    <X size={17} />
                  </button>
                </div>
              )}
            </div>
          )
        )
      })}
    </Modal>
  )
}
