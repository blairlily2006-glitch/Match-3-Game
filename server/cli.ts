import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join, parse, resolve } from 'node:path'
import { defaults, maxPhotoBytes, type Finish } from '../src/data/healingAnime.ts'
import { messageFor, redraw } from './redraw.ts'
import { PhotoError } from './subject.ts'

const files = process.argv.slice(2)
const finish: Finish = files[0] === '--cel' ? '复古平涂' : '蜡笔绘本'
if (files[0] === '--cel') files.shift()
const task = new AbortController()
process.once('SIGINT', () => task.abort())

async function save(path: string, image: Buffer) {
  const { dir, name } = parse(path)
  const folder = join(dir, '治愈系动画')
  await mkdir(folder, { recursive: true })
  for (let n = 1; ; n++) {
    const output = join(folder, `${name}-${finish}${n === 1 ? '' : `-${n}`}.png`)
    try {
      await writeFile(output, image, { flag: 'wx' })
      return output
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}

if (!files.length) {
  console.log('请将一张或多张 JPG、PNG 或 WebP 图片拖到脚本上。')
  process.exitCode = 1
}
for (const [index, file] of files.entries()) {
  const path = resolve(file)
  console.log(`[${index + 1}/${files.length}] ${finish} · ${path}`)
  try {
    const info = await stat(path).catch(() => null)
    if (!info?.isFile()) throw new PhotoError('找不到图片文件。')
    if (!info.size || info.size > maxPhotoBytes) throw new PhotoError('图片为空或超过 25 MB。')
    const input = await readFile(path).catch(() => { throw new PhotoError('无法读取原图。') })
    const png = await redraw(input, '自动识别', { ...defaults, finish }, console.log, task.signal)
    const output = await save(path, png).catch(() => { throw new PhotoError('无法写入原图旁的目录，请检查权限和空间。') })
    console.log(`已保存：${output}`)
  } catch (error) {
    process.exitCode = 1
    if (task.signal.aborted) {
      console.log('任务已取消。')
      break
    }
    console.error(messageFor(error))
  }
}
