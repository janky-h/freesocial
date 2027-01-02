import { execFile } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { mkdtemp, readFile, rm, stat, writeFile, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { Issue, requireThat } from '../../main/runtime/core/storage'
import { cutLength, videoSizes } from '../../shared/video'
import type { Cut } from './storyboard'

const execute = promisify(execFile)
const limit = 48 * 1024 ** 2
// Only known installation locations, with a matching probe in the same directory.
// Detection never starts a process or searches the working directory.
export function videoTools() {
  const windows = process.platform === 'win32'
  const locations = windows
    ? ['C:\\Program Files\\ffmpeg\\bin', 'C:\\ffmpeg\\bin']
    : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']
  for (const dir of locations) {
    const encoder = join(dir, windows ? 'ffmpeg.exe' : 'ffmpeg')
    const probe = join(dir, windows ? 'ffprobe.exe' : 'ffprobe')
    try {
      accessSync(encoder, constants.X_OK)
      accessSync(probe, constants.X_OK)
      return { encoder, probe }
    } catch {
      continue
    }
  }
  return null
}
const formats = new Map([
  ['image/png', 'png_pipe'],
  ['image/jpeg', 'jpeg_pipe'],
  ['image/webp', 'webp_pipe'],
  ['video/mp4', 'mov'],
  ['video/quicktime', 'mov'],
  ['video/webm', 'matroska']
])
type Stream = {
  codec_type: string
  codec_name: string
  width: number
  height: number
  duration?: string
  nb_read_frames?: string
}
type Source = { mime: string; bytes: Uint8Array }

export async function encode(
  cut: Cut,
  layers: Uint8Array[],
  read: (id: string) => Source,
  signal: AbortSignal,
  progress: (count: number) => void
) {
  const tools = videoTools()
  requireThat(tools, 'video-tools')
  const [w, h] = videoSizes[cut.shape]
  const cwd = await mkdtemp(join(tmpdir(), 'freesocial-video-'))
  async function invoke(path: string, args: string[]) {
    signal.throwIfAborted()
    try {
      const { stdout } = await execute(path, ['-v', 'error', ...args], {
        signal,
        cwd,
        windowsHide: true,
        timeout: 90000,
        killSignal: 'SIGKILL',
        maxBuffer: 512 * 1024,
        env: { ...process.env, FFREPORT: undefined }
      })
      return stdout
    } catch {
      signal.throwIfAborted()
      throw new Issue('video-render')
    }
  }
  async function probe(file: string, format: string, count = false) {
    const raw = await invoke(tools!.probe, [
      '-protocol_whitelist',
      'file',
      '-f',
      format,
      ...(count ? ['-count_frames'] : []),
      '-show_entries',
      'stream=codec_type,codec_name,width,height,duration,nb_read_frames:format=duration',
      '-of',
      'json',
      file
    ])
    const result = JSON.parse(raw) as { streams: Stream[]; format: { duration?: string } }
    const video = result.streams.find((s) => s.codec_type === 'video')
    requireThat(
      video && video.width > 0 && video.height > 0 && video.width * video.height <= 33000000,
      'video-render'
    )
    return {
      video,
      audio: result.streams.find((s) => s.codec_type === 'audio'),
      duration: Number(video.duration ?? result.format.duration)
    }
  }
  const ff = (args: string[]) =>
    invoke(tools!.encoder, ['-nostdin', '-xerror', '-filter_complex_threads', '2', ...args])
  try {
    const segments: string[] = []
    for (const [i, shot] of cut.shots.entries()) {
      signal.throwIfAborted()
      const layer = Buffer.from(layers[i])
      requireThat(
        layer.length >= 24 &&
          layer.length <= 1024 ** 2 &&
          layer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
          layer.readUInt32BE(16) === w &&
          layer.readUInt32BE(20) === h
      )
      await writeFile(join(cwd, 'layer.png'), layer, { mode: 0o600 })
      const duration = String(shot.durationMs / 1000)
      const args: string[] = []
      let sound = false,
        still = false
      if (shot.takes.length) {
        const source = read(shot.takes[0])
        const format = formats.get(source.mime)
        requireThat(format && source.bytes.length <= limit, 'video-render')
        await writeFile(join(cwd, 'source'), source.bytes, { mode: 0o600 })
        const info = await probe('source', format)
        const clip = source.mime.startsWith('video/')
        if (clip && Number.isFinite(info.duration))
          requireThat(shot.startMs + shot.durationMs <= info.duration * 1000 + 34, 'video-trim')
        sound = clip && !!info.audio && !shot.muted
        args.push('-protocol_whitelist', 'file', '-f', format, '-threads', '2')
        if (clip && shot.startMs) args.push('-ss', String(shot.startMs / 1000))
        args.push('-i', 'source')
        still = !clip
      } else {
        requireThat(shot.caption.trim(), 'invalid')
        args.push('-f', 'lavfi', '-i', `color=c=0x111827:s=${w}x${h}:r=30`)
      }
      args.push('-protocol_whitelist', 'file', '-f', 'png_pipe', '-i', 'layer.png')
      if (!sound) args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo')
      const scale =
        shot.fit === 'cover'
          ? `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}`
          : `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=0x111827`
      const segment = `shot-${i}.mkv`
      await ff([
        ...args,
        '-filter_complex',
        `[0:v:0]${scale},setsar=1,fps=30${still ? ',tpad=stop_mode=clone:stop=-1' : ''},setpts=PTS-STARTPTS[base];[base][1:v]overlay=0:0:format=auto,format=yuv420p[v]`,
        '-map',
        '[v]',
        '-map',
        sound ? '0:a:0' : '2:a:0',
        '-af',
        'aresample=48000:async=1:first_pts=0,apad',
        '-t',
        duration,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-threads',
        '3',
        '-crf',
        '20',
        '-maxrate',
        '2400k',
        '-bufsize',
        '3600k',
        '-c:a',
        'pcm_s16le',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-fs',
        String(limit),
        segment
      ])
      if (shot.takes.length) await unlink(join(cwd, 'source'))
      segments.push('file ' + segment + '\nduration ' + duration)
      progress(i + 1)
    }
    await writeFile(join(cwd, 'list.txt'), segments.join('\n') + '\n', { mode: 0o600 })
    await ff([
      '-protocol_whitelist',
      'file',
      '-f',
      'concat',
      '-safe',
      '1',
      '-i',
      'list.txt',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      'cut.mp4'
    ])
    const output = join(cwd, 'cut.mp4')
    requireThat((await stat(output)).size <= limit, 'size')
    const { video, audio, duration } = await probe('cut.mp4', 'mov', true)
    const ms = cutLength(cut.shots)
    requireThat(
      video.codec_name === 'h264' &&
        video.width === w &&
        video.height === h &&
        audio?.codec_name === 'aac' &&
        Math.abs(duration * 1000 - ms) < 90,
      'video-render'
    )
    requireThat(Number(video.nb_read_frames) === (ms * 30) / 1000, 'video-trim')
    signal.throwIfAborted()
    return await readFile(output)
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 2 })
  }
}
