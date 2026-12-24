import { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { CircleHelp, FolderOpen, LockKeyhole, Download, ChevronRight } from 'lucide-react'
import '@fontsource-variable/dm-sans/index.css'
import '@fontsource/instrument-serif/latin-400-italic.css'
import './style.css'
import { Library } from './library'
import { Player } from './player'
import { getJSON } from './model'
import { Brand, Google, Guide, login, type GuideName } from './shared'
import { Music } from './Music'

const auth = new URLSearchParams(location.search).get('auth')
const errors: Record<string, string> = {
  state: 'Sign-in expired or switched browsers. Retry from this window with cookies enabled.',
  cancelled: 'Sign-in was cancelled.',
  oauth: 'Google could not complete sign-in. Check your OAuth settings.',
  owner: 'This account isn’t the configured owner.',
  permission: 'Please allow read-only access to Google Drive.',
}
if (auth) history.replaceState({}, '', location.pathname)

function Welcome({ open, message }: { open: (files: File[]) => void; message: string }) {
  const picker = useRef<HTMLInputElement>(null)
  const [guide, setGuide] = useState<GuideName>()
  const [error, setError] = useState(message)
  const [busy, setBusy] = useState(false)
  useEffect(() => setError(message), [message])
  return (
    <main className="welcome">
      <div className="scene" aria-hidden="true" />
      <header className="flex items-center justify-between">
        <Brand />
        <button className="how" onClick={() => setGuide('how')}>
          <CircleHelp size={17} />
          How it works
        </button>
      </header>
      <section className="invitation">
        <h1>
          Your music.
          <br />
          <em>Your space.</em>
        </h1>
        <p>Stream your personal library from Google Drive and take your favorites offline.</p>
        <div className="welcome-actions">
          <button
            className="google"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              await login(() => setGuide('setup'), setError)
              setBusy(false)
            }}
          >
            <Google />
            {busy ? 'Connecting…' : 'Continue with Google'}
          </button>
          <button
            className="local"
            onClick={() => (localStorage.getItem('imports') ? open([]) : picker.current?.click())}
          >
            <FolderOpen size={19} />
            {localStorage.getItem('imports') ? 'Open local library' : 'Open local files'}
          </button>
          <input
            hidden
            ref={picker}
            type="file"
            multiple
            accept=".mp3,.m4a,audio/mpeg,audio/mp4"
            onChange={(e) => {
              if (e.target.files?.length) open(Array.from(e.target.files))
            }}
          />
          {error && (
            <div className="auth-error" role="alert">
              {error}
            </div>
          )}
        </div>
      </section>
      <footer className="flex items-center justify-between">
        <button onClick={() => setGuide('privacy')}>
          <LockKeyhole size={15} />
          Private by design
          <ChevronRight size={14} />
        </button>
        <button onClick={() => setGuide('install')}>
          <Download size={16} />
          Install app
        </button>
      </footer>
      {guide && <Guide name={guide} close={() => setGuide(undefined)} />}
    </main>
  )
}

type AppState = { library: Library; player: Player; email: string; connected: boolean }
async function start(scope: string, connected = false, email = '') {
  const library = new Library(scope)
  await library.load()
  const player = new Player(library)
  localStorage.setItem('scope', scope)
  if (connected) void library.sync()
  if (errors[auth || '']) library.notify(errors[auth!])
  return { library, player, email, connected }
}

function App() {
  const [state, setState] = useState<AppState>()
  const [error, setError] = useState(errors[auth || ''] || '')
  const [loading, setLoading] = useState(!!localStorage.getItem('scope') || auth === 'ok')
  useEffect(() => {
    const init = async () => {
      const scope = localStorage.getItem('scope')
      if (scope === 'local' && auth !== 'ok') return setState(await start(scope))
      if (scope && !navigator.onLine) return setState(await start(scope))
      const status = await getJSON<{ account?: { id: string; email: string } }>(
        'status',
        AbortSignal.timeout(10000),
      ).catch(() => null)
      if (status?.account) setState(await start(status.account.id, true, status.account.email))
      else if (scope) setState(await start(scope))
      else if (auth === 'ok') setError('Session unavailable. Please try connecting again.')
    }
    const resetOnLogout = (e: StorageEvent) => {
      if (e.key === 'scope' && e.newValue === null) location.replace('/')
    }
    window.addEventListener('storage', resetOnLogout)
    init()
      .catch(() => setError('Unable to open storage. Enable site data and try again.'))
      .finally(() => setLoading(false))
    return () => window.removeEventListener('storage', resetOnLogout)
  }, [])
  if (loading)
    return (
      <main className="splash">
        <Brand />
      </main>
    )
  if (!state)
    return (
      <Welcome
        message={error}
        open={async (files) => {
          try {
            const local = await start('local')
            localStorage.setItem('imports', '1')
            setState(local)
            if (files.length) void local.library.add(files)
          } catch {
            setError('Enable site storage to open local files.')
          }
        }}
      />
    )
  return (
    <Music
      {...state}
      onExit={async (clear) => {
        const { player, library } = state
        if (!library.local) {
          const result = await getJSON<{ ok: boolean }>('logout', undefined, true).catch(() => null)
          if (!result?.ok) {
            library.notify('Connect to the internet to sign out securely.')
            return
          }
        }
        player.close(clear)
        if (clear) {
          try {
            await library.clear()
          } catch {
            library.notify('Clear site data in browser settings to finish removing saved music.')
            return
          }
          if (library.local) localStorage.removeItem('imports')
        }
        library.close()
        localStorage.removeItem('scope')
        location.replace('/')
      }}
    />
  )
}

createRoot(document.getElementById('root')!).render(<App />)
if ('serviceWorker' in navigator && import.meta.env.PROD)
  navigator.serviceWorker.register('/sw.js').catch(() => console.warn('Offline launch unavailable.'))
