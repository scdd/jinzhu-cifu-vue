import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages 子路径部署需要相对资源路径（https://scdd.github.io/jinzhu-cifu-vue/）
  base: './',
  plugins: [vue()],
})
