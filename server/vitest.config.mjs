import { defineConfig } from 'vitest/config';
import dotenv from 'dotenv';
import os from 'node:os';
import path from 'node:path';

dotenv.config();

const testUrl = process.env.DATABASE_URL_TEST;
if (!testUrl) {
  throw new Error('DATABASE_URL_TEST não definida no server/.env.');
}
if (testUrl === process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL_TEST aponta para o banco de desenvolvimento. Os testes apagam dados.');
}

export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
    globalSetup: './test/globalSetup.mjs',
    // Os workers herdam este env. O `dotenv.config()` do app não sobrescreve
    // variável já definida, então o app sobe apontando para o banco de teste.
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: testUrl,
      MP_WEBHOOK_SECRET: 'segredo-de-teste',
      JWT_SECRET: 'jwt-de-teste',
      // Uploads dos testes fora do repositório; cada arquivo de teste limpa a sua.
      UPLOAD_DIR: path.join(os.tmpdir(), 'loja-digital-test-uploads'),
    },
    // Um banco só para todos os arquivos: em paralelo, um truncate apagaria o
    // que o outro arquivo acabou de criar.
    fileParallelism: false,
    restoreMocks: true,
  },
});
