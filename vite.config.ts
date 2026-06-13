import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

export default defineConfig({
  plugins: [basicSsl()],
  server: {
    host: true, // 讓手機透過區網 IP 連線測試
  },
  build: {
    rollupOptions: {
      input: {
        main: 'index.html', // 遊戲本體
        lab: 'lab.html', // M1 Swing Lab
      },
    },
  },
});
