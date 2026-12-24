import {
  AbstractRandomAccessTokenizer,
  EndOfStreamError,
  type INormalizedReadChunkOptions,
} from 'strtok3'
import { parseFromTokenizer, parseBlob, selectCover, type IPicture } from 'music-metadata'
import { mediaUrl, mime, type Track } from './model'

// Fetch a window around each tag read. Random access lets the MP4 parser
// jump past mdat to a trailing moov atom without downloading the audio.
export class DriveReader extends AbstractRandomAccessTokenizer {
  fileInfo
  private windows: { start: number; bytes: Uint8Array }[] = []
  private remaining = 8 * 1024 * 1024
  constructor(
    private track: Track,
    private signal: AbortSignal,
  ) {
    super({ maxBufferSize: 8 * 1024 * 1024 })
    this.fileInfo = { size: track.size, mimeType: mime(track), path: track.name }
  }

  protected async readAt(
    target: Uint8Array,
    { position, length, mayBeLess }: INormalizedReadChunkOptions,
  ) {
    const count = Math.max(0, Math.min(length, this.track.size - position))
    if (!mayBeLess && count < length) throw new EndOfStreamError()
    if (!count) return 0
    let block = this.windows.find(
      (w) => w.start <= position && w.start + w.bytes.length >= position + count,
    )
    if (!block) {
      const end = Math.min(this.track.size, position + Math.max(96 * 1024, count))
      const start = Math.max(0, Math.min(position, end - 96 * 1024))
      this.remaining -= end - start
      if (this.remaining < 0 || this.windows.length >= 12) throw new Error('Tag read limit reached.')
      const response = await fetch(mediaUrl(this.track), {
        signal: this.signal,
        headers: { Range: 'bytes=' + start + '-' + (end - 1) },
      })
      if (response.status !== 206 && !(response.ok && start === 0 && end === this.track.size)) {
        await response.body?.cancel()
        throw new Error('Could not read tags.')
      }
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (bytes.length !== end - start) throw new Error('Incomplete range.')
      block = { start, bytes }
      this.windows.push(block)
    }
    target.set(block.bytes.subarray(position - block.start, position - block.start + count))
    return count
  }
}

async function cover(picture: IPicture) {
  if (picture.data.length > 8 * 1024 * 1024 || !/^image\/(png|jpe?g|webp)$/i.test(picture.format))
    return {}
  const image = await createImageBitmap(
    new Blob([new Uint8Array(picture.data)], { type: picture.format }),
  )
  const canvas = document.createElement('canvas')
  const size = Math.min(image.width, image.height)
  canvas.width = canvas.height = Math.min(size, 512)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(
    image,
    (image.width - size) / 2,
    (image.height - size) / 2,
    size,
    size,
    0,
    0,
    canvas.width,
    canvas.height,
  )
  image.close()
  const artwork = canvas.toDataURL('image/jpeg', 0.84)
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  let r = 0,
    g = 0,
    b = 0,
    weights = 0
  for (let i = 0; i < data.length; i += 148) {
    const a = data[i],
      c = data[i + 1],
      d = data[i + 2]
    const weight = Math.max(a, c, d) - Math.min(a, c, d) + 1
    r += weight * a
    g += weight * c
    b += weight * d
    weights += weight
  }
  const color = 'rgb(' + [r, g, b].map((v) => Math.round(v / weights)).join(',') + ')'
  return { artwork, color }
}

export async function metadata(t: Track, signal: AbortSignal, file?: Blob): Promise<Partial<Track>> {
  const opts = { duration: false }
  const { common, format } = file
    ? await parseBlob(file, opts)
    : await parseFromTokenizer(new DriveReader(t, signal), opts)
  const pic = selectCover(common.picture)
  const art = pic ? await cover(pic).catch(() => ({})) : {}
  return {
    title: common.title?.trim() || t.title,
    artist: common.artist || common.albumArtist || t.artist,
    album: common.album || '',
    duration: format.duration,
    tagged: true,
    ...art,
  }
}
