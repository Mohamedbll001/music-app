export const driveScope = 'https://www.googleapis.com/auth/drive.readonly'
const base = 'https://www.googleapis.com/drive/v3/files'
const folderType = 'application/vnd.google-apps.folder'
const fields =
  'id,name,parents,mimeType,modifiedTime,size,trashed,shared,ownedByMe,capabilities(canDownload)'
const valid = /^[A-Za-z0-9_-]{1,200}$/

export class Failure extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

type FileInfo = {
  id: string
  name: string
  parents?: string[]
  mimeType: string
  modifiedTime: string
  size?: string
  trashed: boolean
  shared: boolean
  ownedByMe: boolean
  capabilities?: { canDownload?: boolean }
}
type Page = { files: FileInfo[]; nextPageToken?: string; incompleteSearch?: boolean }
const isPrivate = (f: FileInfo) =>
  f.ownedByMe === true && f.shared === false && f.trashed === false && valid.test(f.id)
const audio = (f: FileInfo) =>
  /\.(mp3|m4a)$/i.test(f.name) &&
  !f.mimeType.startsWith('application/vnd.google-apps.') &&
  f.capabilities?.canDownload === true &&
  Number(f.size) > 0

function checkId(id: string) {
  if (!valid.test(id)) throw new Failure(400, 'Invalid Drive ID.')
}

export class Drive {
  constructor(private token: string) {}

  private async get(path: string, params: Record<string, string>, range?: string) {
    const headers = new Headers({ Authorization: 'Bearer ' + this.token })
    if (range) headers.set('Range', range)
    const response = await fetch(base + path + '?' + new URLSearchParams(params), {
      headers,
      redirect: 'error',
    })
    if (response.status === 416) return response
    if (response.status === 401) throw new Failure(401, 'Please reconnect Google Drive.')
    if (response.status === 404)
      throw new Failure(404, 'This file is no longer available. Sync your library.')
    if ([403, 429].includes(response.status))
      throw new Failure(
        response.status,
        'Drive denied access or reached its quota. Check permissions and try again later.',
      )
    if (!response.ok) throw new Failure(502, 'Google Drive is unavailable. Try again later.')
    return response
  }

  private async list(q: string, pageToken?: string) {
    const params = {
      q: 'trashed = false and ' + q,
      spaces: 'drive',
      pageSize: '200',
      fields: 'nextPageToken,incompleteSearch,files(' + fields + ')',
      ...(pageToken ? { pageToken } : {}),
    }
    const page = (await (await this.get('', params)).json()) as Page
    if (page.incompleteSearch || !page.files)
      throw new Failure(502, 'Drive returned an incomplete search. Retry sync.')
    return page
  }

  async root() {
    const matches: FileInfo[] = []
    let cursor: string | undefined
    do {
      const page = await this.list(
        `'root' in parents and name = 'My Music' and mimeType = '${folderType}'`,
        cursor,
      )
      matches.push(...page.files)
      cursor = page.nextPageToken
    } while (cursor && matches.length < 2)
    if (!matches.length)
      throw new Failure(
        404,
        'Create a folder named “My Music” in the top level of My Drive, then sync again.',
      )
    if (matches.length > 1)
      throw new Failure(409, 'Keep just one “My Music” folder at the top level of My Drive.')
    if (!isPrivate(matches[0]))
      throw new Failure(
        403,
        'Set “My Music” to Restricted, remove other people and make sure you own the folder.',
      )
    return matches[0].id
  }

  // Never trust a file ID from the browser. Check current ownership, sharing and
  // ancestry for every listing and stream, including requests from stale queues.
  private async verify(id: string, root: string, media: boolean) {
    let file: FileInfo | undefined
    for (let depth = 0; depth < 40; depth++) {
      checkId(id)
      if (id === root && (!media || file)) return file
      const item = (await (await this.get('/' + id, { fields })).json()) as FileInfo
      if (
        !isPrivate(item) ||
        !item.parents?.length ||
        (media && !file ? !audio(item) : item.mimeType !== folderType)
      )
        throw new Failure(403, 'Only private audio inside My Music is available.')
      file ??= item
      id = item.parents[0]
    }
    throw new Failure(422, 'This folder is too deeply nested. Move it closer to My Music.')
  }

  async page(folder: string, cursor?: string) {
    const root = await this.root()
    folder ||= root
    await this.verify(folder, root, false)
    const page = await this.list(`'${folder}' in parents`, cursor)
    const entries = page.files.filter(
      (f) => f.parents?.includes(folder) && isPrivate(f) && (f.mimeType === folderType || audio(f)),
    )
    return {
      root,
      cursor: page.nextPageToken,
      folders: entries.filter((f) => f.mimeType === folderType).map((f) => ({ id: f.id, name: f.name })),
      tracks: entries
        .filter(audio)
        .map((f) => ({ id: f.id, name: f.name, size: Number(f.size), modified: f.modifiedTime })),
    }
  }

  async stream(id: string, request: Request) {
    checkId(id)
    const range = request.headers.get('Range')
    if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range))
      throw new Failure(416, 'Use a single byte range.')
    const file = (await this.verify(id, await this.root(), true))!
    const headers = new Headers({
      'Accept-Ranges': 'bytes',
      'Content-Type': /\.m4a$/i.test(file.name) ? 'audio/mp4' : 'audio/mpeg',
    })
    if (request.method === 'HEAD') {
      headers.set('Content-Length', file.size!)
      return new Response(null, { headers })
    }
    const response = await this.get('/' + id, { alt: 'media' }, range || undefined)
    for (const key of ['content-length', 'content-range', 'etag']) {
      const value = response.headers.get(key)
      if (value) headers.set(key, value)
    }
    if (response.status === 416) {
      headers.set('Content-Range', 'bytes */' + file.size)
      headers.delete('Content-Length')
      return new Response(null, { status: 416, headers })
    }
    return new Response(response.body, { status: response.status, headers })
  }
}
