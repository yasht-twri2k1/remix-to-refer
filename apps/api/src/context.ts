import type { PrismaClient } from '@prisma/client';
import { createPubSub } from 'graphql-yoga';
import type { AppConfig } from './config';
import type { ImageGenerator } from './generation/openRouter';
import type { FunnelEvent } from '@prisma/client';

export function makePubSub() {
  return createPubSub<{ eventAdded: [FunnelEvent] }>();
}
export type AppPubSub = ReturnType<typeof makePubSub>;

export interface AppDeps {
  prisma: PrismaClient;
  cfg: AppConfig;
  generator: ImageGenerator;
  pubsub: AppPubSub;
  storageDir: string;
  webDistDir: string;
  publicDir: string;
}
