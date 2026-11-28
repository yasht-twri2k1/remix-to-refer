import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { PrismaClient, User } from '@prisma/client';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const USERNAME_RE = /^[A-Za-z0-9_-]{3,24}$/;
export const PASSWORD_MIN = 6;
const TOKEN_TTL_MS = 30 * 86_400_000;

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 32);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [algo, saltHex, keyHex] = stored.split('$');
  if (algo !== 'scrypt' || !saltHex || !keyHex) return false;
  const key = await scrypt(pw, Buffer.from(saltHex, 'hex'), 32);
  const want = Buffer.from(keyHex, 'hex');
  return want.length === key.length && timingSafeEqual(want, key);
}

const sha = (t: string) => createHash('sha256').update(t).digest('hex');

/** Issue a random bearer token. Only its hash is stored. */
export async function issueToken(prisma: PrismaClient, userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await prisma.authSession.create({ data: { tokenHash: sha(token), userId, expiresAt: new Date(Date.now() + TOKEN_TTL_MS) } });
  return token;
}

export async function revokeToken(prisma: PrismaClient, token: string) {
  await prisma.authSession.deleteMany({ where: { tokenHash: sha(token) } });
}

export async function userForToken(prisma: PrismaClient, token: string | null): Promise<User | null> {
  if (!token) return null;
  const s = await prisma.authSession.findUnique({ where: { tokenHash: sha(token) } });
  if (!s || s.expiresAt.getTime() < Date.now()) return null;
  const user = await prisma.user.findUnique({ where: { id: s.userId } });
  if (user && Date.now() - user.lastSeenAt.getTime() > 60_000) {
    await prisma.user.update({ where: { id: user.id }, data: { lastSeenAt: new Date() } });
  }
  return user;
}

export function bearerFrom(request: Request): string | null {
  const h = request.headers.get('authorization');
  const m = h ? /^Bearer\s+(\S+)$/i.exec(h) : null;
  return m?.[1] ?? null;
}
