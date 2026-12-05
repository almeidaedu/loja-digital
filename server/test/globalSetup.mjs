import { execSync } from 'node:child_process';

// Recria o banco de teste do zero com as migrations atuais. O Prisma cria o
// banco se ele não existir. Sem seed: cada teste monta os próprios dados.
export default function setup() {
  execSync('npx prisma migrate reset --force --skip-seed', {
    stdio: 'pipe',
    env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL_TEST },
  });
}
