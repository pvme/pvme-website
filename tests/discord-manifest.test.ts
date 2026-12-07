import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDiscordLinkResolver } from '../src/lib/discord-links';
import type { Guide, Hub } from '../src/lib/catalogue';
import { refreshDiscordChannels } from '../scripts/refresh-discord-channels';
import {
  publicManifestChannels,
  loadDiscordChannels,
  MANIFEST_URL,
} from '../src/lib/discord-manifest';

const publicId = '100000000000000001',
  privateId = '100000000000000002';
const postId = '100000000000000003',
  unknownId = '100000000000000004';
const channel = (id: string, type = 'text') => ({
  id,
  name: id,
  type,
  publisherManaged: true,
  files: ['guide.txt'],
});
const fixture = () => ({
  schemaVersion: 1,
  guildId: '534508796639182860',
  categories: [
    {
      id: '100000000000000005',
      name: 'Guides',
      channels: [
        channel(publicId),
        channel(unknownId),
        {
          id: '100000000000000006',
          name: 'Forum',
          type: 'forum',
          publisherManaged: false,
          threads: [
            channel(postId, 'public_thread'),
            channel(privateId, 'private_thread'),
          ],
        },
      ],
    },
  ],
  uncategorised: [],
  unresolvedMappings: [],
});

test('hierarchy yields only explicitly public text channels and forum posts, including repeated files', () => {
  const records = publicManifestChannels(fixture(), [
    publicId,
    postId,
    privateId,
  ]);
  assert.deepEqual(
    records.map((c) => c.id),
    [publicId, postId],
  );
  assert.ok(records.every((c) => c.path === 'guide.txt'));
  assert.ok(!JSON.stringify(records).includes(unknownId));
});
test('invalid schema, duplicate IDs, wrong guilds and unresolved mappings fail closed', () => {
  for (const value of [
    null,
    {},
    { ...fixture(), schemaVersion: 2 },
    { ...fixture(), guildId: '1242722293700886591' },
    { ...fixture(), uncategorised: [channel(publicId)] },
    { ...fixture(), unresolvedMappings: [{}] },
  ])
    assert.throws(() => publicManifestChannels(value));
});
test('cached snapshots validate source and manifest before use', () => {
  const folder = mkdtempSync(join(tmpdir(), 'discord-manifest-'));
  const file = join(folder, 'manifest.json');
  try {
    writeFileSync(
      file,
      JSON.stringify({ source: MANIFEST_URL, manifest: fixture() }),
    );
    // Fixture IDs are not on the real public allowlist.
    assert.deepEqual(loadDiscordChannels(file), []);
    writeFileSync(file, JSON.stringify({ source: MANIFEST_URL, manifest: {} }));
    assert.throws(() => loadDiscordChannels(file));
    writeFileSync(
      file,
      JSON.stringify({ source: 'obsolete', manifest: fixture() }),
    );
    assert.throws(() => loadDiscordChannels(file));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('build fetch failures and invalid responses preserve the last valid snapshot; cold failure stops build', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'discord-refresh-'));
  const file = join(folder, 'manifest.json');
  const logger = { log() {}, warn() {} };
  const good = async () =>
    ({ ok: true, json: async () => fixture() }) as Response;
  const down = async () => {
    throw new Error('GitHub down');
  };
  const invalid = async () =>
    ({ ok: true, json: async () => ({}) }) as Response;
  try {
    await assert.rejects(
      refreshDiscordChannels({ fetchImpl: down as typeof fetch, file, logger }),
    );
    await refreshDiscordChannels({
      fetchImpl: good as typeof fetch,
      file,
      logger,
    });
    await refreshDiscordChannels({
      fetchImpl: down as typeof fetch,
      file,
      logger,
    });
    await refreshDiscordChannels({
      fetchImpl: invalid as typeof fetch,
      file,
      logger,
    });
    assert.deepEqual(loadDiscordChannels(file), []);
    writeFileSync(file, '{invalid');
    await assert.rejects(
      refreshDiscordChannels({ fetchImpl: down as typeof fetch, file, logger }),
    );
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('public manifest paths resolve guide destinations and navigation names still resolve hubs', () => {
  const input = fixture();
  const forum = input.categories[0].channels[2] as any;
  forum.threads[0].name = 'Guides';
  forum.threads[0].files = ['navigation/directory/guides.txt'];
  const channels = publicManifestChannels(input, [publicId, postId]);
  const guide = {
    path: 'guide.txt',
    id: 'guide',
    title: 'Guide',
    href: '/guide/',
    aliases: [],
    category: 'Resources',
  } as unknown as Guide;
  const hub = {
    id: 'guides',
    slug: 'guides',
    name: 'Guides',
    href: '/guides/',
    guides: [guide],
  } as Hub;
  const resolver = createDiscordLinkResolver(
    [guide],
    [hub],
    '/unused',
    channels,
  );
  const address = (id: string) =>
    `https://discord.com/channels/534508796639182860/${id}`;
  assert.ok(resolver.resolve(address(publicId))?.endsWith('/guide/'));
  assert.ok(resolver.resolve(address(postId))?.endsWith('/guides/'));
  assert.equal(resolver.resolve(address(privateId)), undefined);
  assert.equal(resolver.resolve(address(unknownId)), undefined);
});
