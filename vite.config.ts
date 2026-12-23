import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // GitHub Pagesでは /リポジトリ名/ の下に置かれるので、相対パスで読み込む
  base: './',
  plugins: [react()],
})
