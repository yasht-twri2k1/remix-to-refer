// Empties the disposable end-to-end database before a Playwright run. Refuses any other database.
import { PrismaClient } from '@prisma/client';

const url = process.env.DATABASE_URL ?? '';
if (!/\/r2r_(e2e|test)\b/.test(url)) {
  console.error(`Refusing to reset a database that isn't an e2e/test database: ${url.replace(/\/\/[^@]*@/, '//***@')}`);
  process.exit(1);
}
const prisma = new PrismaClient();
await prisma.$executeRawUnsafe('TRUNCATE funnel_event, generation_job, demo_account, experiment_assignment, oc_card, app_user, auth_session');
await prisma.$disconnect();
console.log('e2e database emptied');
