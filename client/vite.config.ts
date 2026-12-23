import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // permite testar de outro computador na mesma rede
  },
  // o cliente conecta direto no servidor do jogo (Colyseus usa caminhos de WebSocket por sala)
  define: { 'import.meta.env.VITE_SERVER_PORT': JSON.stringify(process.env.SERVER_PORT ?? '3001') },
  build: { chunkSizeWarningLimit: 2000 },
});
