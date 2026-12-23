import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/** ビルドでできた全ファイルの一覧を入れた sw.js を作る。中身が変われば版も変わる */
function serviceWorker(): Plugin {
  let root = ''
  let outDir = ''
  return {
    name: 'kondate-service-worker',
    apply: 'build',
    configResolved(config) {
      root = config.root
      outDir = join(config.root, config.build.outDir)
    },
    closeBundle() {
      const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name !== 'sw.js')
        .map((entry) => join(entry.parentPath, entry.name).slice(outDir.length + 1))
        .map((path) => path.replaceAll('\\', '/'))
        .sort()
      const source = readFileSync(join(root, 'sw/sw.js'), 'utf8')
      const hash = createHash('sha256').update(source)
      for (const file of files) hash.update(file).update(readFileSync(join(outDir, file)))
      writeFileSync(
        join(outDir, 'sw.js'),
        source
          .replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12)))
          .replace('= __FILES__', `= ${JSON.stringify(files)}`),
      )
    },
  }
}

export default defineConfig({
  // GitHub Pagesでは /リポジトリ名/ の下に置かれるので、相対パスで読み込む
  base: './',
  plugins: [react(), serviceWorker()],
})
