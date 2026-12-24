// Interactive Ubuntu deployment. No billing endpoints or billing scopes.
import { spawnSync, spawn } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync, rmSync, statSync, existsSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { checkConfig, webClient, owner, verify, workerURL } from './free-config.mjs'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
process.umask(0o077)
const wrangler = resolve('node_modules/.bin/wrangler')
const env = {
  ...process.env,
  PATH: join(homedir(), '.local/bin') + ':' + process.env.PATH,
  WRANGLER_HIDE_BANNER: 'true',
  WRANGLER_SEND_METRICS: 'false',
  WRANGLER_WRITE_LOGS: 'false',
  WRANGLER_LOG_SANITIZE: 'true',
}
const command = process.argv[2] || '--setup'
const log = console.log
let input
const ask = async (message) => {
  if (!process.stdin.isTTY) throw new Error('Run npm run setup:free in a terminal.')
  input ??= createInterface({ input: process.stdin, output: process.stdout })
  const answer = (await input.question(message + ' ')).trim()
  input.close()
  input = undefined
  return answer
}
function run(binary, args, hide = false) {
  const result = spawnSync(binary, args, {
    env,
    encoding: 'utf8',
    stdio: hide ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  })
  if (result.status !== 0)
    throw new Error(
      'Command failed. ' +
        (binary === wrangler
          ? 'Check Wrangler access and the selected Free account.'
          : 'Check the local build.'),
    )
  return result.stdout
}
function whoami() {
  const result = spawnSync(wrangler, ['whoami', '--json'], {
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  try {
    return JSON.parse(result.stdout)
  } catch {
    throw new Error('Wrangler could not check your sign-in. Check your network and Ubuntu keyring.')
  }
}
async function account() {
  let info = whoami()
  if (!info.loggedIn) {
    log('Sign in with the Cloudflare account on Workers Free. Approve only the displayed device code.')
    run(wrangler, [
      'login',
      '--device',
      '--use-keyring',
      '--scopes',
      'account:read',
      'user:read',
      'workers_scripts:write',
    ])
    info = whoami()
  }
  if (!info.loggedIn || !info.accounts?.length) throw new Error('Cloudflare did not return an account.')
  let selected = info.accounts[0]
  if (info.accounts.length > 1) {
    info.accounts.forEach((a, i) => log(i + 1, a.name))
    selected = info.accounts[Number(await ask('Number of your Workers Free account?')) - 1]
  }
  if (!selected || !/^[a-f0-9]{32}$/.test(selected.id)) throw new Error('Select a valid account.')
  env.CLOUDFLARE_ACCOUNT_ID = selected.id
  log('Selected Cloudflare account:', selected.name)
  log('Check Workers & Pages → Plans in the Cloudflare dashboard. Skip upgrades and trials.')
  if (
    !(info.accounts.length === 1 && env.AUREN_WORKERS_PLAN === 'free') &&
    (await ask('Type FREE only if this account is on Workers Free.')) !== 'FREE'
  )
    throw new Error('Free plan confirmation missing. Nothing deployed.')
  return selected.id
}
async function remote(accountId) {
  // Read the OAuth token only in memory. Do not log it or place it on a command line.
  const auth = JSON.parse(run(wrangler, ['auth', 'token', '--json'], true))
  if (!auth.token) throw new Error('Wrangler OAuth is unavailable.')
  async function cf(path, create) {
    const res = await fetch(
      'https://api.cloudflare.com/client/v4/accounts/' + accountId + '/workers/' + path,
      {
        method: create ? 'PUT' : 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
        headers: { Authorization: 'Bearer ' + auth.token, 'Content-Type': 'application/json' },
        body: create ? JSON.stringify({ subdomain: create }) : undefined,
      },
    )
    const data = await res.json()
    if (res.ok && data.success) return data.result
    const code = data.errors?.[0]?.code
    if (!create && code === 10007) return null
    throw new Error(
      'Cloudflare could not check or register ' +
        path +
        ' (HTTP ' +
        res.status +
        ', code ' +
        (code || 'unknown') +
        '). Check the Free account and its Workers permissions.',
    )
  }
  let sub = await cf('subdomain')
  const worker = await cf('workers/auren-music')
  if (!sub) {
    if (worker)
      throw new Error('A Worker with this name already exists. Check the account before publishing.')
    const proposed = 'auren-' + randomBytes(5).toString('hex')
    log('Registering the free account subdomain ' + proposed + '.workers.dev')
    sub = await cf('subdomain', proposed)
  }
  const origin = workerURL(sub.subdomain)
  if (worker) {
    try {
      await verify(origin)
    } catch {
      throw new Error(
        'A Worker named auren-music exists but could not be identified as Auren. Stopping before any overwrite.',
      )
    }
  }
  return { origin, exists: !!worker }
}

function open(url) {
  const child = spawn('xdg-open', [url], { stdio: 'ignore', detached: true })
  child.on('error', () => {})
  child.unref()
}
async function google(callback) {
  log(
    '\nGoogle setup uses Drive API Standard Tier only. Do not link billing, enroll in Scaled Tier or start a trial.',
  )
  const resume = command === '--oauth'
  let project = ''
  if (!resume) {
    log('1. Create a dedicated project called Auren Music. Leave billing disabled.')
    log('https://console.cloud.google.com/projectcreate')
    open('https://console.cloud.google.com/projectcreate')
    project = await ask(
      'Enter the project ID from the console, or press Enter to use the selected project.',
    )
    if (project && !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project))
      throw new Error('Use your project ID, not the display name.')
  }
  const steps = [
    [
      'apis/library/drive.googleapis.com',
      '2. Select that project, then enable Google Drive API. Stay on Standard.',
    ],
    [
      'auth/branding',
      '3. Select the Auren Music project. In Google Auth Platform click Get started. Use Auren Music, your support email, External for Gmail and your contact email. Review the terms and create the app.',
    ],
    [
      'auth/audience',
      '4. Keep Testing. Under Test users click Add users, add your primary Google email and save.',
    ],
    [
      'auth/scopes',
      '5. Click Add or remove scopes. Select openid, userinfo.email and https://www.googleapis.com/auth/drive.readonly only. Click Update, then Save. Do not choose write access.',
    ],
    [
      'auth/clients',
      '6. Click Create client → Web application. Use Auren Music for the name. Leave JavaScript origins empty. Add the exact authorized redirect URI below. Click Create and immediately download the JSON to Downloads. Keep the file private.\n' +
        callback,
    ],
  ]
  for (const [path, message] of steps.slice(resume ? 1 : 0)) {
    const url = 'https://console.cloud.google.com/' + path + (project ? '?project=' + project : '')
    log('\n' + message + '\n' + url)
    open(url)
    await ask('Return to this terminal and press Enter when done. Ctrl+C stops setup.')
  }
  return getSecrets(callback)
}

async function getSecrets(callback) {
  log('Select the downloaded Google OAuth web client JSON. Do not paste the secret.')
  let path = ''
  if (env.DISPLAY || env.WAYLAND_DISPLAY) {
    const pick = spawnSync(
      'zenity',
      [
        '--file-selection',
        '--title=Choose Auren’s Google OAuth client JSON',
        '--file-filter=*.json',
        '--filename=' + join(homedir(), 'Downloads') + '/',
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    )
    if (pick.status === 0) path = pick.stdout.trim()
  }
  if (!path) path = (await ask('Local path to the JSON file?')).replace(/^~\//, homedir() + '/')
  if (
    !path.endsWith('.json') ||
    !existsSync(path) ||
    !statSync(path).isFile() ||
    statSync(path).size > 65536
  )
    throw new Error('Choose a downloaded Google OAuth JSON file.')
  const web = webClient(readFileSync(path, 'utf8'), callback)
  const email = await ask('Primary Google Drive owner email?')
  const sub = /@gmail\.com$/i.test(email)
    ? ''
    : await ask('Google subject ID (Workspace users may leave this blank)?')
  return { ...web, ...owner(email, sub) }
}

async function checkLive(origin, configured) {
  for (let attempt = 0; attempt < 72; attempt++) {
    try {
      const active = await verify(origin, configured)
      log('Verified the PWA, signed-out status and private library and audio endpoints.')
      log(
        active
          ? 'Google settings are present. Test Google sign-in on the phone.'
          : 'Google sign-in is disabled until you add your OAuth client.',
      )
      return active
    } catch (error) {
      if (!attempt) log('Waiting for the workers.dev HTTPS address and the new version…')
      if (attempt === 71)
        throw new Error(
          'Deployment sent. Verification failed at ' +
            origin +
            '. ' +
            error.message +
            ' Check DNS and retry after a few minutes.',
        )
      await delay(5000)
    }
  }
}

function deploy(secrets) {
  const args = ['deploy', '--no-autoconfig']
  if (!secrets) return run(wrangler, args)
  const folder = mkdtempSync(join(tmpdir(), 'auren-private-'))
  try {
    const file = join(folder, 'settings.json')
    writeFileSync(file, JSON.stringify(secrets), { mode: 0o600, flag: 'wx' })
    // Do not echo Wrangler output during a secret upload.
    run(wrangler, [...args, '--secrets-file', file], true)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

async function main() {
  if (!['--setup', '--check', '--shell', '--import', '--oauth', '--verify'].includes(command))
    throw new Error('Unknown option.')
  if (command === '--verify') return checkLive(workerURL(process.argv[3]), true)
  checkConfig(JSON.parse(readFileSync('wrangler.jsonc', 'utf8')))
  if (!existsSync(wrangler)) throw new Error('Run npm ci from the project directory first.')
  log('Auren Music • Workers Free and Google Drive Standard')
  run('npm', ['run', 'build'])
  run(wrangler, ['deploy', '--dry-run', '--no-autoconfig'])
  if (command === '--check') return
  const id = await account()
  const { origin, exists } = await remote(id)
  const callback = origin + '/api/callback'
  log('Auren URL', origin)
  log('Google redirect URI', callback)
  if (!exists || command === '--shell') deploy()
  const configured = await checkLive(origin, false)
  if (command === '--shell') return
  if (configured && command === '--setup') {
    log('Updating Auren and retaining the existing Worker secrets.')
    deploy()
  } else {
    const ready =
      command === '--import' ||
      (command !== '--oauth' &&
        (
          await ask('Do you already have the web client JSON for that redirect URI? [y/N]')
        ).toLowerCase() === 'y')
    const secrets = await (ready ? getSecrets(callback) : google(callback))
    log('Uploading only the Google client settings and owner restriction as Worker secrets…')
    deploy(secrets)
  }
  await checkLive(origin, true)
  log(
    'Open ' + origin + ' in iPhone Safari. Share → Add to Home Screen. Sign in from the installed app.',
  )
}

main()
  .catch((error) => {
    console.error('Auren setup stopped.', error.message)
    process.exitCode = 1
  })
  .finally(() => input?.close())
