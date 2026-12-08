import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validate, walkManifest } from './discord-manifest-schema.js';
import publicChannels from '../data/public-discord-channels.json';

export const MANIFEST_URL =
  'https://pvme-guide-publisher-bi6xdqcqpq-uc.a.run.app/applied-manifest';
export const discordCache = resolve('.cache/discord-manifest.json');
export function publicManifestChannels(
  input: unknown,
  ids: readonly string[] = publicChannels.ids,
) {
  const manifest = input as any;
  const errors = validate(manifest);
  if (errors.length || manifest.guildId !== '534508796639182860')
    throw new Error(
      `Invalid Discord manifest: ${errors.join('; ') || 'wrong guild'}`,
    );
  const allowed = new Set(ids);
  return [...walkManifest(manifest)]
    .filter(
      ({ node }: any) =>
        node.type && allowed.has(node.id) && node.type !== 'private_thread',
    )
    .map(({ node }: any) => ({
      id: node.id as string,
      name: node.name as string,
      path: node.publisherManaged ? (node.files[0] as string) : null,
    }));
}
interface AppliedManifestSnapshot {
  source: string;
  revision: string;
  pending: boolean;
  fetchedAt: string;
  manifest: unknown;
}

export function verifiedAppliedSnapshot(
  input: unknown,
): AppliedManifestSnapshot {
  const snapshot = input as AppliedManifestSnapshot | null;
  if (
    !snapshot ||
    snapshot.source !== MANIFEST_URL ||
    typeof snapshot.revision !== 'string' ||
    !/^[a-f0-9]{40}$/i.test(snapshot.revision) ||
    typeof snapshot.pending !== 'boolean' ||
    typeof snapshot.fetchedAt !== 'string' ||
    !Number.isFinite(Date.parse(snapshot.fetchedAt))
  )
    throw new Error(
      'Unverified applied Discord snapshot; run npm run discord:refresh.',
    );
  publicManifestChannels(snapshot.manifest);
  return snapshot;
}

export function loadDiscordChannels(file = discordCache) {
  // Fetching happens once in prebuild/predev, before synchronous Astro rendering.
  const cached = verifiedAppliedSnapshot(
    JSON.parse(readFileSync(file, 'utf8')),
  );
  return publicManifestChannels(cached.manifest);
}
