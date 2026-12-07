import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validate, walkManifest } from './discord-manifest-schema.js';
import publicChannels from '../data/public-discord-channels.json';

export const MANIFEST_URL =
  'https://raw.githubusercontent.com/pvme/pvme-settings/master/manifest/manifest.json';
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
export function loadDiscordChannels(file = discordCache) {
  // Fetching happens once in prebuild/predev, before synchronous Astro rendering.
  const cached = JSON.parse(readFileSync(file, 'utf8'));
  if (cached.source !== MANIFEST_URL)
    throw new Error('Run npm run discord:refresh before building.');
  return publicManifestChannels(cached.manifest);
}
