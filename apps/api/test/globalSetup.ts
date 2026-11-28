import { execSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';

function testDbUrl(): string {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  if (existsSync('.env')) {
    const m = readFileSync('.env', 'utf8').match(/^TEST_DATABASE_URL="?([^"\n]+)"?/m);
    if (m?.[1]) return m[1];
  }
  return 'postgresql://r2r:r2r@localhost:5432/r2r_test?schema=public';
}

export default function setup() {
  const url = testDbUrl();
  if (!/test/i.test(url)) throw new Error(`Refusing to run integration tests against a non-test database: ${url}`);
  process.env.TEST_DATABASE_URL = url;
  execSync('npx prisma migrate deploy', { stdio: 'pipe', env: { ...process.env, DATABASE_URL: url } });
}
