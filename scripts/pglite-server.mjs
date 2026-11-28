// No-Docker convenience path: PGlite (Postgres compiled to WASM) exposed over the Postgres wire
// protocol, so Prisma connects with an ordinary DATABASE_URL. Single connection, demo use only.
// pgbouncer=true makes Prisma skip named prepared statements, which collide on PGlite's shared session.
//   DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5433/postgres?connection_limit=1&sslmode=disable&pgbouncer=true"
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const port = Number(process.env.PGLITE_PORT ?? 5433);
const dataDir = process.env.PGLITE_DIR ?? '.pglite';
const db = await PGlite.create(dataDir);
const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 4 });
await server.start();
console.log(`[pglite] Postgres-compatible server on 127.0.0.1:${port} (data in ${dataDir}/). Ctrl+C to stop.`);
console.log(`[pglite] DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:${port}/postgres?connection_limit=1&sslmode=disable&pgbouncer=true"`);
const stop = async () => {
  await server.stop();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
