const app = require('./app');
const prisma = require('./src/config/database');

const PORT = process.env.PORT || 3001;

const server = app.listen(PORT, () => {
  console.log(`[server] API rodando em http://localhost:${PORT}`);
  console.log(`[server] Ambiente: ${process.env.NODE_ENV || 'development'}`);
});

// Deploy ou Ctrl+C: para de aceitar conexões, termina as requisições em voo (um
// webhook no meio da transação, por exemplo) e só então fecha o banco (S-M16).
// Se algo travar, sai à força depois de 10 s.
let closing = false;
function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`[server] ${signal} recebido, encerrando...`);
  setTimeout(() => {
    console.error('[server] Encerramento passou de 10 s; saindo à força.');
    process.exit(1);
  }, 10_000).unref();
  server.close(async (err) => {
    if (err) console.error('[server] Erro ao fechar o servidor:', err.message);
    await prisma.$disconnect().catch(() => {});
    process.exit(err ? 1 : 0);
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Promessa rejeitada sem `catch` não derruba o processo em silêncio: fica no log.
process.on('unhandledRejection', (reason) => {
  console.error('[server] Promessa rejeitada sem tratamento:', reason instanceof Error ? reason.stack : reason);
});
