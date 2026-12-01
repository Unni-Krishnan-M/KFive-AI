import { analyzeRepositoryZip, RepositoryArchiveError, RepositoryArchiveReport } from './repositoryArchiveAnalyzer';
import { deflateRawSync } from 'zlib';
import { validateRepositoryArchiveReport } from './repositoryArchiveIsolationProtocol';
import { createIsolatedRepositoryZipAnalyzer } from './repositoryArchiveIsolation';

const CRC_TABLE = Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) ? (0xedb88320 ^ (crc >>> 1)) : (crc >>> 1);
  return crc >>> 0;
});
function crc32(content: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of content) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipInput { name: string; content?: string | Buffer; flags?: number; method?: number; mode?: number; host?: number; dosAttributes?: number; declaredSize?: number; crc?: number }
function makeZip(inputs: ZipInput[]): Buffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const input of inputs) {
    const name = Buffer.from(input.name);
    const content = Buffer.isBuffer(input.content) ? input.content : Buffer.from(input.content ?? '');
    const storedContent = input.method === 8 ? deflateRawSync(content) : content;
    const crc = input.crc ?? crc32(content);
    const size = input.declaredSize ?? content.length;
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); localHeader.writeUInt16LE(20, 4); localHeader.writeUInt16LE(input.flags ?? 0, 6);
    localHeader.writeUInt16LE(input.method ?? 0, 8); localHeader.writeUInt32LE(crc, 14); localHeader.writeUInt32LE(storedContent.length, 18);
    localHeader.writeUInt32LE(size, 22); localHeader.writeUInt16LE(name.length, 26);
    local.push(localHeader, name, storedContent);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0); header.writeUInt16LE(((input.host ?? 3) << 8) | 20, 4); header.writeUInt16LE(20, 6);
    header.writeUInt16LE(input.flags ?? 0, 8); header.writeUInt16LE(input.method ?? 0, 10); header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(storedContent.length, 20); header.writeUInt32LE(size, 24); header.writeUInt16LE(name.length, 28);
    header.writeUInt32LE(((((input.mode ?? (input.name.endsWith('/') ? 0o040755 : 0o100644)) << 16) >>> 0) | (input.dosAttributes ?? 0)) >>> 0, 38);
    header.writeUInt32LE(offset, 42); central.push(header, name);
    offset += localHeader.length + name.length + storedContent.length;
  }
  const centralSize = central.reduce((total, item) => total + item.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(inputs.length, 8); end.writeUInt16LE(inputs.length, 10);
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}

describe('repository report semantic contract', () => {
  const inputs = [
    { name: 'src/' },
    { name: 'src/index.ts', content: 'export const value = 1;' },
    { name: 'tests/index.test.ts', content: 'test source' },
    { name: 'package.json', content: JSON.stringify({ dependencies: { react: '18', express: '4' }, scripts: { test: 'unused' } }) },
  ];
  const request = { buffer: makeZip(inputs), originalName: 'repo.zip', mimeType: 'application/zip' };

  it('accepts explicit directories and complete evidence from the real isolated parser', async () => {
    const report = await createIsolatedRepositoryZipAnalyzer()(request.buffer, request.originalName, request.mimeType);
    expect(validateRepositoryArchiveReport(report, request)).toEqual(report);
    expect(report.summary).toMatchObject({ directoryCount: 1, fileCount: 3, testFileCount: 1, maxDepth: 2 });
  }, 20_000);

  it.each([
    ['file total', (r: RepositoryArchiveReport) => { r.summary.fileCount++; }],
    ['byte total', (r: RepositoryArchiveReport) => { r.summary.declaredUncompressedBytes++; }],
    ['depth', (r: RepositoryArchiveReport) => { r.summary.maxDepth++; }],
    ['test count', (r: RepositoryArchiveReport) => { r.summary.testFileCount = 0; }],
    ['missing file size', (r: RepositoryArchiveReport) => { delete r.tree[1].declaredBytes; }],
    ['directory file fields', (r: RepositoryArchiveReport) => { r.tree[0].declaredBytes = 0; }],
    ['duplicate path', (r: RepositoryArchiveReport) => { r.tree[2].path = r.tree[1].path; }],
    ['case collision', (r: RepositoryArchiveReport) => { r.tree[2].path = r.tree[1].path.toUpperCase(); }],
    ['file parent collision', (r: RepositoryArchiveReport) => { r.tree[2].path = 'src/index.ts/child'; }],
    ['reverse file parent collision', (r: RepositoryArchiveReport) => { r.tree[1].path = 'nested/child'; r.tree[2].path = 'nested'; }],
    ['language total', (r: RepositoryArchiveReport) => { r.languages[0].files++; }],
    ['missing language', (r: RepositoryArchiveReport) => { r.languages.pop(); }],
    ['duplicate language', (r: RepositoryArchiveReport) => { r.languages.push(r.languages[0]); }],
    ['dangling manifest', (r: RepositoryArchiveReport) => { r.manifests[0].path = 'missing/package.json'; }],
    ['missing manifest', (r: RepositoryArchiveReport) => { r.manifests = []; r.summary.packageManifestCount = 0; }],
    ['duplicate manifest', (r: RepositoryArchiveReport) => { r.manifests.push(r.manifests[0]); r.summary.packageManifestCount++; }],
    ['dangling dependency', (r: RepositoryArchiveReport) => { r.dependencies[0].manifestPath = 'missing/package.json'; }],
    ['duplicate dependency', (r: RepositoryArchiveReport) => { r.dependencies.push(r.dependencies[0]); }],
    ['dependency count', (r: RepositoryArchiveReport) => { r.manifests[0].dependencyCount++; }],
    ['dangling framework', (r: RepositoryArchiveReport) => { r.frameworks[0].dependency = 'missing-framework'; }],
    ['duplicate framework', (r: RepositoryArchiveReport) => { r.frameworks.push(r.frameworks[0]); }],
    ['missing signal', (r: RepositoryArchiveReport) => { r.signals = []; }],
    ['dangling warning', (r: RepositoryArchiveReport) => { r.warnings.push({ code: 'TEST', message: 'test', path: 'missing' }); }],
    ['false truncation', (r: RepositoryArchiveReport) => { r.warnings.push({ code: 'DEPENDENCY_LIMIT_REACHED', message: 'test', path: 'package.json' }); }],
  ])('rejects inconsistent %s', async (_name, mutate) => {
    const report = await analyzeRepositoryZip(request.buffer, request.originalName, request.mimeType);
    (mutate as (report: unknown) => void)(report);
    expect(validateRepositoryArchiveReport(report, request)).toBeUndefined();
  });

  it('accepts legitimate omitted, invalid, and capped manifest evidence and capped signals', async () => {
    const many = Object.fromEntries(Array.from({ length: 510 }, (_, i) => [`package-${i}`, '1']));
    const buffer = makeZip([
      { name: 'private/package.json', content: JSON.stringify({ dependencies: { private: 'https://user:password@example.test/repo' } }) },
      { name: 'bad/package.json', content: '{broken' },
      { name: 'package.json', content: JSON.stringify({ dependencies: many }) },
      ...Array.from({ length: 105 }, (_, i) => ({ name: `tests/${i}.test.js`, content: '' })),
    ]);
    const input = { ...request, buffer };
    const report = await analyzeRepositoryZip(buffer, input.originalName, input.mimeType);
    expect(report.dependencies).toHaveLength(500); expect(report.signals).toHaveLength(100);
    expect(report.summary.testFileCount).toBe(105);
    expect(report.warnings.map(warning => warning.code)).toEqual(expect.arrayContaining([
      'SENSITIVE_DEPENDENCY_SPEC_OMITTED', 'INVALID_PACKAGE_MANIFEST', 'DEPENDENCY_LIMIT_REACHED',
    ]));
    expect(validateRepositoryArchiveReport(report, input)).toEqual(report);
  });
});

function makeHostileEndRecordCandidates(): Buffer {
  const centralEntries = 2_000;
  const candidates = 3;
  const centralOffset = 4;
  const centralBytes = centralEntries * 46;
  const buffer = Buffer.alloc(centralOffset + centralBytes + 1 + candidates * 22);
  buffer.writeUInt32LE(0x04034b50, 0);
  for (let index = 0; index < centralEntries; index += 1) {
    buffer.writeUInt32LE(0x02014b50, centralOffset + index * 46);
  }
  const candidateStart = centralOffset + centralBytes + 1;
  for (let index = 0; index < candidates; index += 1) {
    const offset = candidateStart + index * 22;
    buffer.writeUInt32LE(0x06054b50, offset);
    buffer.writeUInt16LE(centralEntries, offset + 8);
    buffer.writeUInt16LE(centralEntries, offset + 10);
    buffer.writeUInt32LE(offset - centralOffset, offset + 12);
    buffer.writeUInt32LE(centralOffset, offset + 16);
    buffer.writeUInt16LE(buffer.length - offset - 22, offset + 20);
  }
  return buffer;
}

async function expectCode(zip: Buffer, code: string): Promise<void> {
  await expect(analyzeRepositoryZip(zip, 'repo.zip', 'application/zip')).rejects.toMatchObject({ code });
}

describe('repository ZIP analyzer', () => {
  it('produces deterministic bounded evidence without script content', async () => {
    const packageJson = JSON.stringify({
      name: 'safe-app', scripts: { test: 'SECRET command', build: 'another command', ' padded ': 'third command', 'bad\u0085name': 'fourth command' },
      dependencies: { react: '^19.0.0', express: '^5.0.0' }, devDependencies: { typescript: '^5.0.0' },
    });
    const report = await analyzeRepositoryZip(makeZip([
      { name: 'package.json', content: packageJson }, { name: 'src/index.ts', content: 'const x = 1;' },
      { name: 'tests/app.test.ts', content: 'test()' }, { name: 'Dockerfile', content: 'FROM scratch' },
      { name: '.github/workflows/ci.yml', content: 'name: ci' }, { name: '.env', content: 'SECRET=value' },
    ]), 'repo.zip', 'application/zip');
    expect(report.summary).toMatchObject({ fileCount: 6, packageManifestCount: 1, testFileCount: 1 });
    expect(report.languages).toContainEqual({ name: 'TypeScript', files: 2, declaredBytes: 18 });
    expect(report.manifests[0]).toMatchObject({ packageName: 'safe-app', scriptNames: ['build', 'padded', 'test'], dependencyCount: 3 });
    expect(report.frameworks.map((item) => item.name)).toEqual(['Express', 'React', 'TypeScript']);
    expect(report.signals).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'security', path: '.env' }),
      expect.objectContaining({ kind: 'ci', path: '.github/workflows/ci.yml' }),
    ]));
    expect(JSON.stringify(report)).not.toContain('SECRET command');
    expect(JSON.stringify(report)).not.toContain('third command');
    expect(JSON.stringify(report)).not.toContain('fourth command');
    expect(JSON.stringify(report)).not.toContain('SECRET=value');
  });

  it('detects GitHub Actions inside a conventional top-level repository directory', async () => {
    const report = await analyzeRepositoryZip(makeZip([
      { name: 'repo/.github/workflows/ci.yml', content: 'name: ci' },
    ]), 'repo.zip', 'application/zip');
    expect(report.signals).toContainEqual({ kind: 'ci', path: 'repo/.github/workflows/ci.yml' });
  });

  it.each([
    ['../secret.txt', 'REPOSITORY_ENTRY_INVALID'], ['/etc/passwd', 'REPOSITORY_ENTRY_INVALID'],
    ['C:/secret.txt', 'REPOSITORY_ENTRY_INVALID'], ['a\\b.txt', 'REPOSITORY_ENTRY_INVALID'],
    [' leading/file.txt', 'REPOSITORY_ENTRY_INVALID'], ['trailing./file.txt', 'REPOSITORY_ENTRY_INVALID'],
    ['nested.zip', 'REPOSITORY_NESTED_ARCHIVE_UNSUPPORTED'],
  ])('rejects unsafe path %s', async (name, code) => expectCode(makeZip([{ name }]), code));

  it('rejects case/NFC collisions, file-prefix conflicts, symlinks and encryption', async () => {
    await expectCode(makeZip([{ name: 'Readme.md' }, { name: 'README.md' }]), 'REPOSITORY_ENTRY_INVALID');
    await expectCode(makeZip([{ name: 'cafe\u0301.txt', flags: 1 << 11 }, { name: 'caf\u00e9.txt', flags: 1 << 11 }]), 'REPOSITORY_ENTRY_INVALID');
    await expectCode(makeZip([{ name: 'folder' }, { name: 'folder/file.txt' }]), 'REPOSITORY_ENTRY_INVALID');
    await expectCode(makeZip([{ name: 'folder/file.txt' }, { name: 'folder' }]), 'REPOSITORY_ENTRY_INVALID');
    await expectCode(makeZip([{ name: 'folder/' }, { name: 'folder' }]), 'REPOSITORY_ENTRY_INVALID');
    await expectCode(makeZip([{ name: 'folder' }, { name: 'folder/' }]), 'REPOSITORY_ENTRY_INVALID');
    await expectCode(makeZip([{ name: 'link', mode: 0o120777 }]), 'REPOSITORY_ENTRY_INVALID');
    await expectCode(makeZip([{ name: 'mac-link', mode: 0o120777, host: 19 }]), 'REPOSITORY_ENTRY_INVALID');
    await expectCode(makeZip([{ name: 'volume', host: 0, mode: 0, dosAttributes: 0x08 }]), 'REPOSITORY_ENTRY_INVALID');
    await expectCode(makeZip([{ name: 'not-directory', host: 0, mode: 0, dosAttributes: 0x10 }]), 'REPOSITORY_ENTRY_INVALID');
    await expectCode(makeZip([{ name: 'secret.txt', flags: 1 }]), 'REPOSITORY_ARCHIVE_ENCRYPTED');
  });

  it('bounds maximum-entry path collision work without scanning all prior keys', async () => {
    const inputs = Array.from({ length: 2_000 }, (_, index) => ({
      name: `root/${String(index).padStart(4, '0')}/${'a'.repeat(450)}-${index}.txt`,
    }));
    const keys = jest.spyOn(Map.prototype, 'keys');
    try {
      await expect(analyzeRepositoryZip(makeZip(inputs), 'repo.zip', 'application/zip'))
        .resolves.toMatchObject({ summary: { fileCount: 2_000, maxDepth: 3 } });
      expect(keys).not.toHaveBeenCalled();
    } finally {
      keys.mockRestore();
    }
  });

  it('rejects unsafe Unicode, non-empty directories and excess entry count', async () => {
    await expectCode(makeZip([{ name: `bad\u2060name.txt`, flags: 1 << 11 }]), 'REPOSITORY_ENTRY_INVALID');
    await expectCode(makeZip([{ name: `bad\ufffdname.txt`, flags: 1 << 11 }]), 'REPOSITORY_ENTRY_INVALID');
    await expectCode(makeZip([{ name: `folder/\u0085/file.txt`, flags: 1 << 11 }]), 'REPOSITORY_ENTRY_INVALID');
    await expectCode(makeZip([{ name: 'folder/', content: 'x' }]), 'REPOSITORY_ENTRY_INVALID');
    await expectCode(makeZip(Array.from({ length: 2001 }, (_, index) => ({ name: `f${index}.txt` }))), 'REPOSITORY_ENTRY_LIMIT_EXCEEDED');
  });

  it('rejects corrupt selected manifests and high declared expansion ratios', async () => {
    await expectCode(makeZip([{ name: 'package.json', content: '{}', crc: 123 }]), 'INVALID_REPOSITORY_ARCHIVE');
    await expectCode(makeZip([{ name: 'large.txt', content: 'x'.repeat(10_000), method: 8 }]), 'REPOSITORY_UNCOMPRESSED_LIMIT_EXCEEDED');
  });

  it('rejects unsupported methods, flags and excessive manifest counts', async () => {
    await expectCode(makeZip([{ name: 'a.txt', method: 9 }]), 'REPOSITORY_COMPRESSION_UNSUPPORTED');
    await expectCode(makeZip([{ name: 'a.txt', flags: 1 << 13 }]), 'REPOSITORY_ENTRY_INVALID');
    await expectCode(makeZip(Array.from({ length: 21 }, (_, index) => ({ name: `${index}/package.json`, content: '{}' }))), 'REPOSITORY_MANIFEST_LIMIT_EXCEEDED');
  });

  it('bounds actual manifest reads and dependency evidence without prototype confusion', async () => {
    await expectCode(makeZip([{ name: 'package.json', content: Buffer.alloc(128 * 1024 + 1, 0x20) }]), 'REPOSITORY_ENTRY_INVALID');
    const dependencies = Object.fromEntries(Array.from({ length: 501 }, (_, index) => [`dep-${index}`, '1.0.0']));
    Object.assign(dependencies, { constructor: '1.0.0' });
    const report = await analyzeRepositoryZip(makeZip([{ name: 'package.json', content: JSON.stringify({ dependencies }) }]), 'repo.zip', 'application/zip');
    expect(report.dependencies).toHaveLength(500);
    expect(report.frameworks).not.toEqual(expect.arrayContaining([expect.objectContaining({ dependency: 'constructor' })]));
    expect(report.warnings).toContainEqual(expect.objectContaining({ code: 'DEPENDENCY_LIMIT_REACHED' }));
  });

  it('omits credential-bearing dependency specifications without leaking their values', async () => {
    const content = JSON.stringify({
      dependencies: {
        safe: '^1.0.0',
        ssh: 'git+ssh://git@github.com/example/repository.git',
        basic: 'https://user:password-secret@example.test/archive.tgz',
        token: 'git+https://oauth-token-secret@github.com/example/private.git',
        query: 'https://example.test/archive.tgz?access_token=query-secret',
        legacy: '//registry.example.test/:_authToken=legacy-secret',
        signed: 'https://example.test/archive.tgz?AWSAccessKeyId=access-key-secret',
      },
    });
    const report = await analyzeRepositoryZip(makeZip([{ name: 'package.json', content }]), 'repo.zip', 'application/zip');
    expect(report.manifests[0]).toMatchObject({ dependencyCount: 7 });
    expect(report.dependencies).toEqual([
      expect.objectContaining({ name: 'safe', version: '^1.0.0' }),
      expect.objectContaining({ name: 'ssh', version: 'git+ssh://git@github.com/example/repository.git' }),
    ]);
    expect(report.warnings).toContainEqual(expect.objectContaining({ code: 'SENSITIVE_DEPENDENCY_SPEC_OMITTED', path: 'package.json' }));
    expect(JSON.stringify(report)).not.toMatch(/password-secret|oauth-token-secret|query-secret|legacy-secret|access-key-secret/);
  });

  it('uses the injected clock for a stable timeout', async () => {
    let clock = 0;
    await expect(analyzeRepositoryZip(makeZip([{ name: 'file.txt' }]), 'repo.zip', 'application/zip', () => {
      clock += 16_000; return clock;
    })).rejects.toMatchObject({ code: 'REPOSITORY_ANALYSIS_TIMEOUT' });
  });

  it('ignores a fake EOCD signature embedded in a valid ZIP comment', async () => {
    const base = makeZip([{ name: 'readme.md', content: 'safe' }]);
    const comment = Buffer.alloc(30);
    comment.writeUInt32LE(0x06054b50, 8);
    const withComment = Buffer.concat([base, comment]);
    withComment.writeUInt16LE(comment.length, base.length - 2);
    await expect(analyzeRepositoryZip(withComment, 'repo.zip', 'application/zip')).resolves.toMatchObject({ summary: { fileCount: 1 } });
  });

  it('bounds central-header work across hostile end-record candidates', async () => {
    const hostile = makeHostileEndRecordCandidates();
    const original = Buffer.prototype.readUInt32LE;
    let reads = 0;
    const spy = jest.spyOn(Buffer.prototype, 'readUInt32LE').mockImplementation(function (this: Buffer, ...args: unknown[]) {
      reads += 1;
      return original.call(this, args[0] as number | undefined);
    });
    try {
      await expect(analyzeRepositoryZip(hostile, 'repo.zip', 'application/zip'))
        .rejects.toMatchObject({ code: 'INVALID_REPOSITORY_ARCHIVE' });
    } finally {
      spy.mockRestore();
    }
    expect(reads).toBeLessThanOrEqual(5_000);
  });

  it('accepts the maximum classic ZIP comment and rejects ambiguous or ZIP64 end records', async () => {
    const base = makeZip([{ name: 'readme.md', content: 'safe' }]);
    const maximumComment = Buffer.concat([base, Buffer.alloc(65_535, 0x61)]);
    maximumComment.writeUInt16LE(65_535, base.length - 2);
    await expect(analyzeRepositoryZip(maximumComment, 'repo.zip', 'application/zip'))
      .resolves.toMatchObject({ summary: { fileCount: 1 } });

    const zip64 = Buffer.from(base);
    zip64.writeUInt16LE(0xffff, zip64.length - 22 + 8);
    zip64.writeUInt16LE(0xffff, zip64.length - 22 + 10);
    await expectCode(zip64, 'INVALID_REPOSITORY_ARCHIVE');
    for (const field of [12, 16]) {
      const sentinel = Buffer.from(base);
      sentinel.writeUInt32LE(0xffffffff, sentinel.length - 22 + field);
      await expectCode(sentinel, 'INVALID_REPOSITORY_ARCHIVE');
    }

    const firstEocd = base.length - 22;
    const centralOffset = base.readUInt32LE(firstEocd + 16);
    const central = base.subarray(centralOffset, firstEocd);
    const secondEocd = Buffer.alloc(22);
    secondEocd.writeUInt32LE(0x06054b50, 0); secondEocd.writeUInt16LE(1, 8); secondEocd.writeUInt16LE(1, 10);
    secondEocd.writeUInt32LE(central.length, 12); secondEocd.writeUInt32LE(base.length, 16);
    const ambiguous = Buffer.concat([base, central, secondEocd]);
    ambiguous.writeUInt16LE(central.length + secondEocd.length, firstEocd + 20);
    await expectCode(ambiguous, 'INVALID_REPOSITORY_ARCHIVE');
  });

  it('accepts an empty classic ZIP and rejects multi-disk end records', async () => {
    await expect(analyzeRepositoryZip(makeZip([]), 'empty.zip', 'application/zip'))
      .resolves.toMatchObject({ summary: { fileCount: 0, directoryCount: 0 } });
    const base = makeZip([{ name: 'readme.md', content: 'safe' }]);
    const nonzeroDisk = Buffer.from(base);
    nonzeroDisk.writeUInt16LE(1, nonzeroDisk.length - 22 + 4);
    await expectCode(nonzeroDisk, 'INVALID_REPOSITORY_ARCHIVE');
    const mismatchedDiskCount = Buffer.from(base);
    mismatchedDiskCount.writeUInt16LE(0, mismatchedDiskCount.length - 22 + 8);
    await expectCode(mismatchedDiskCount, 'INVALID_REPOSITORY_ARCHIVE');
  });

  it('maps malformed archives to a safe stable error', async () => {
    await expect(analyzeRepositoryZip(Buffer.from('PK\x03\x04broken'), 'repo.zip', 'application/zip'))
      .rejects.toEqual(expect.objectContaining({ code: 'INVALID_REPOSITORY_ARCHIVE' } as Partial<RepositoryArchiveError>));
  });
});
