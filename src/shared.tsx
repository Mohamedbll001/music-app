import { useId, useEffect, useRef, type ReactNode } from 'react'
import {
  X,
  ShieldCheck,
  Cloud,
  FolderOpen,
  Smartphone,
  ArrowDownToLine,
  Settings2,
  HardDrive,
} from 'lucide-react'
import { getJSON } from './model'

export function Brand() {
  const gradient = useId()
  return (
    <div className="brand flex items-center">
      <svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={gradient} x2="1" y2="1">
            <stop stopColor="#ad92ff" />
            <stop offset="1" stopColor="#ffc0da" />
          </linearGradient>
        </defs>
        <path
          d="M3 17v7 M8.6 12v13 M14.3 6v24 M20 3v33 M25.7 9v20 M31.4 14v11 M37 17v6"
          stroke={'url(#' + gradient + ')'}
          strokeWidth="3.75"
          strokeLinecap="round"
        />
      </svg>
      Auren Music
    </div>
  )
}

export function Modal({
  children,
  close,
  title,
  extra = '',
}: {
  children: ReactNode
  close: () => void
  title: string
  extra?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={'sheet ' + extra}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="sheet-inner">
        <div className="flex items-center justify-between gap-2 mb-4">
          <h2>{title}</h2>
          <button className="circle" aria-label="Close" onClick={close}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export type GuideName = 'privacy' | 'how' | 'install' | 'setup'
export function Guide({ name, close }: { name: GuideName; close: () => void }) {
  const titles = {
    how: 'How Auren works',
    privacy: 'Your privacy',
    install: 'Install Auren Music',
    setup: 'Connect Google Drive',
  }
  const content = {
    how: [
      [
        FolderOpen,
        'Start with My Music',
        'Create a private folder called “My Music” directly inside My Drive. Upload your MP3 and M4A files. You can organize them into subfolders.',
      ],
      [
        Cloud,
        'Connect Google Drive',
        'Sign in with the owner account. Auren scans your folder when you open the app. Tap Sync to refresh it anytime.',
      ],
      [
        ArrowDownToLine,
        'Listen anywhere',
        'Open a song’s menu and choose Download to keep it on this device. Favorites and playlists also stay on this device.',
      ],
    ],
    privacy: [
      [
        ShieldCheck,
        'Read-only Drive access',
        'Google’s permission covers viewing and downloading all Drive files. Automatic discovery of new uploads requires this scope. Auren filters access to your unshared files under My Music. It cannot edit or delete Drive files.',
      ],
      [
        Cloud,
        'Only your account',
        'The private server checks your Google identity, holds access tokens and relays audio. It does not save music. You can revoke access in your Google Account.',
      ],
      [
        HardDrive,
        'On this device',
        'Anyone with this unlocked browser can use saved music. Signing out clears the Drive library here. Local imports stay separate and never go to Drive.',
      ],
    ],
    install: [
      [
        Smartphone,
        'On your iPhone',
        'Open the HTTPS address in Safari. Tap Share, then Add to Home Screen. Turn on Open as Web App if shown, then tap Add.',
      ],
      [
        Cloud,
        'Open from your Home Screen',
        'Sign in and download music from the installed app. Safari and the installed app can have separate storage.',
      ],
      [
        HardDrive,
        'Keep your originals',
        'Your device may clear saved music when storage is low. Background audio and lock screen controls depend on iOS.',
      ],
    ],
    setup: [
      [
        Settings2,
        'Google sign-in isn’t configured',
        'This server needs its own Google OAuth client and an owner email. Follow the Google Cloud steps in the project README.',
      ],
      [Cloud, 'Authorized redirect URI', window.location.origin + '/api/callback'],
      [
        FolderOpen,
        'Listen now',
        'You can open MP3 or M4A files from this device while you set up Drive. They stay in this browser.',
      ],
    ],
  } as const
  return (
    <Modal title={titles[name]} close={close}>
      {content[name].map(([Icon, title, desc]) => (
        <div key={title} className="help-line flex gap-4">
          <Icon size={22} />
          <div>
            <h3>{title}</h3>
            <p>{desc}</p>
          </div>
        </div>
      ))}
      <button className="primary w-full mt-3" onClick={close}>
        Got it
      </button>
    </Modal>
  )
}

export function Google() {
  return (
    <svg height="21" width="21" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.09-1.92 3.27-4.75 3.27-8.09Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.76c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      />
      <path fill="#FBBC05" d="M5.84 14.11a6.6 6.6 0 0 1 0-4.22V7.05H2.18a11 11 0 0 0 0 9.9Z" />
      <path
        fill="#EA4335"
        d="M12 5.36c1.62 0 3.07.56 4.21 1.65l3.15-3.15A10.56 10.56 0 0 0 12 1a11 11 0 0 0-9.82 6.05l3.66 2.84C6.71 7.29 9.14 5.36 12 5.36Z"
      />
    </svg>
  )
}

export async function login(onSetup: () => void, onError: (msg: string) => void) {
  try {
    const { configured } = await getJSON<{ configured: boolean }>('status')
    if (!configured) return onSetup()
    const { location } = await getJSON<{ location: string }>('login', undefined, true)
    window.location.assign(location)
  } catch {
    onError('Can’t reach the sign-in server. Check your connection and try again.')
  }
}
