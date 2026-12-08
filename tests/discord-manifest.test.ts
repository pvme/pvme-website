import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDiscordLinkResolver } from '../src/lib/discord-links';
import type { Guide, Hub } from '../src/lib/catalogue';
import { refreshDiscordChannels } from '../scripts/refresh-discord-channels';
import {
  publicManifestChannels,
  loadDiscordChannels,
  MANIFEST_URL,
  verifiedAppliedSnapshot,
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

const revision = 'a'.repeat(40);
const requiredHeaders = {
  'X-Manifest-Revision': revision,
  'X-Manifest-Pending': 'false',
};
const snapshot = (manifest: unknown = fixture()) => ({
  source: MANIFEST_URL,
  revision,
  pending: false,
  fetchedAt: '2026-12-08T09:00:00.000Z',
  manifest,
});
const appliedResponse = (
  manifest: unknown = fixture(),
  headers: Record<string, string> = requiredHeaders,
) => Response.json(manifest, { headers });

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
    writeFileSync(file, JSON.stringify(snapshot()));
    // Fixture IDs are not on the real public allowlist.
    assert.deepEqual(loadDiscordChannels(file), []);
    writeFileSync(file, JSON.stringify(snapshot({})));
    assert.throws(() => loadDiscordChannels(file));
    writeFileSync(file, JSON.stringify({ ...snapshot(), source: 'obsolete' }));
    assert.throws(() => loadDiscordChannels(file));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('build fetch failures and invalid responses preserve the last valid snapshot; cold failure stops build', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'discord-refresh-'));
  const file = join(folder, 'manifest.json');
  const logger = { log() {}, warn() {} };
  const good = async () => appliedResponse();
  const down = async () => {
    throw new Error('Applied endpoint down');
  };
  const invalid = async () => appliedResponse({});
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

test('cache provenance rejects raw-master and incomplete pre-migration snapshots', () => {
  const oldSource =
    'https://raw.githubusercontent.com/pvme/pvme-settings/master/manifest/manifest.json';
  const incomplete: unknown[] = [
    { source: oldSource, fetchedAt: snapshot().fetchedAt, manifest: fixture() },
    { source: MANIFEST_URL, manifest: fixture() },
    { ...snapshot(), source: oldSource },
    { ...snapshot(), revision: undefined },
    { ...snapshot(), revision: 'master' },
    { ...snapshot(), pending: undefined },
    { ...snapshot(), pending: 'false' },
    { ...snapshot(), fetchedAt: 'invalid date' },
  ];
  for (const value of incomplete)
    assert.throws(() => verifiedAppliedSnapshot(value), /Unverified applied/);
});

test('pending intent uses only the endpoint applied body and records its immutable revision', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'discord-pending-'));
  const file = join(folder, 'manifest.json'),
    calls: string[] = [],
    logs: string[] = [];
  try {
    await refreshDiscordChannels({
      file,
      fetchImpl: async (url) => {
        calls.push(String(url));
        return appliedResponse(fixture(), {
          ...requiredHeaders,
          'X-Manifest-Pending': 'true',
        });
      },
      logger: { log: (message: string) => logs.push(message), warn() {} },
    });
    const cached = verifiedAppliedSnapshot(
      JSON.parse(readFileSync(file, 'utf8')),
    );
    assert.equal(cached.pending, true);
    assert.equal(cached.revision, revision);
    assert.deepEqual(cached.manifest, fixture());
    assert.deepEqual(
      publicManifestChannels(cached.manifest, [publicId, postId]).map((c) => [
        c.id,
        c.path,
      ]),
      [
        [publicId, 'guide.txt'],
        [postId, 'guide.txt'],
      ],
    );
    assert.deepEqual(loadDiscordChannels(file), []);
    assert.deepEqual(calls, [MANIFEST_URL]);
    assert.ok(
      logs.some(
        (message) => message.includes('pending') && message.includes(revision),
      ),
    );
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('invalid headers, desired-state markers and endpoint errors preserve only the verified applied cache', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'discord-fallback-'));
  const file = join(folder, 'manifest.json'),
    calls: string[] = [],
    warnings: string[] = [];
  const temporary = fixture();
  temporary.categories[0].channels[0].id = 'new:unapplied';
  const deletion = fixture() as any;
  deletion.categories[0].channels[0].delete = true;
  const badResponses = [
    () => appliedResponse(fixture(), {}),
    () => appliedResponse(fixture(), { 'X-Manifest-Revision': revision }),
    () =>
      appliedResponse(fixture(), {
        ...requiredHeaders,
        'X-Manifest-Revision': 'master',
      }),
    () =>
      appliedResponse(fixture(), {
        ...requiredHeaders,
        'X-Manifest-Pending': 'unknown',
      }),
    () =>
      appliedResponse(temporary, {
        ...requiredHeaders,
        'X-Manifest-Pending': 'true',
      }),
    () =>
      appliedResponse(deletion, {
        ...requiredHeaders,
        'X-Manifest-Pending': 'true',
      }),
    () => Response.json({ error: 'Unavailable' }, { status: 503 }),
    () => new Response('{invalid', { headers: requiredHeaders }),
  ];
  const logger = {
    log() {},
    warn: (message: string) => warnings.push(message),
  };
  try {
    await refreshDiscordChannels({
      file,
      logger,
      fetchImpl: async () => appliedResponse(),
    });
    const verified = readFileSync(file, 'utf8');
    for (const response of badResponses) {
      await refreshDiscordChannels({
        file,
        logger,
        fetchImpl: async (url) => {
          calls.push(String(url));
          return response();
        },
      });
      assert.equal(readFileSync(file, 'utf8'), verified);
    }
    assert.ok(warnings.every((message) => message.includes(revision)));
    assert.deepEqual(calls, Array(badResponses.length).fill(MANIFEST_URL));
    for (const response of badResponses) {
      await assert.rejects(
        refreshDiscordChannels({
          file: join(folder, 'cold.json'),
          logger,
          fetchImpl: async () => response(),
        }),
        /no verified applied cache/,
      );
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('endpoint outage never migrates or falls back to an unverified legacy cache', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'discord-legacy-'));
  const file = join(folder, 'manifest.json'),
    calls: string[] = [];
  try {
    writeFileSync(
      file,
      JSON.stringify({
        source:
          'https://raw.githubusercontent.com/pvme/pvme-settings/master/manifest/manifest.json',
        fetchedAt: snapshot().fetchedAt,
        manifest: fixture(),
      }),
    );
    const before = readFileSync(file, 'utf8');
    await assert.rejects(
      refreshDiscordChannels({
        file,
        logger: { log() {}, warn() {} },
        fetchImpl: async (url) => {
          calls.push(String(url));
          throw Error('Endpoint unavailable');
        },
      }),
      /no verified applied cache/,
    );
    assert.equal(readFileSync(file, 'utf8'), before);
    assert.throws(() => loadDiscordChannels(file), /Unverified applied/);
    assert.deepEqual(calls, [MANIFEST_URL]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
