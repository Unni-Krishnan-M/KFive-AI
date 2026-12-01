import { parseEnvironment } from './environment';

const baseEnvironment = {
  NODE_ENV: 'test',
  KFIVE_MODE: 'local',
  AI_PROVIDER: 'ollama',
  MONGODB_URL: 'mongodb://localhost:27017/kfive_test',
  REDIS_URL: 'redis://localhost:6379',
  OLLAMA_BASE_URL: 'http://localhost:11434',
  JWT_SECRET: '01234567890123456789012345678901',
  JWT_REFRESH_SECRET: 'abcdefghijklmnopqrstuvwxyz123456',
};

describe('parseEnvironment', () => {
  it('requires an explicit Chroma endpoint for vector cleanup', () => {
    expect(parseEnvironment(baseEnvironment).ragVectorCleanupEnabled).toBe(false);
    expect(() => parseEnvironment({ ...baseEnvironment, RAG_VECTOR_CLEANUP_ENABLED: 'true' })).toThrow(/CHROMA_URL/);
    expect(parseEnvironment({ ...baseEnvironment, RAG_VECTOR_CLEANUP_ENABLED: 'true', CHROMA_URL: 'http://localhost:8000' }).ragVectorCleanupEnabled).toBe(true);
  });

  it('requires the fixed importer socket only in explicit socket mode', () => {
    expect(parseEnvironment(baseEnvironment)).toMatchObject({ repositoryImporterMode: 'process' });
    expect(parseEnvironment({ ...baseEnvironment, REPOSITORY_IMPORTER_MODE: 'socket',
      REPOSITORY_IMPORTER_SOCKET_PATH: '/run/kfive-repository-importer/importer.sock' }))
      .toMatchObject({ repositoryImporterMode: 'socket',
        repositoryImporterSocketPath: '/run/kfive-repository-importer/importer.sock' });
    expect(() => parseEnvironment({ ...baseEnvironment, REPOSITORY_IMPORTER_MODE: 'socket' }))
      .toThrow(/REPOSITORY_IMPORTER_SOCKET_PATH/);
    expect(() => parseEnvironment({ ...baseEnvironment, REPOSITORY_IMPORTER_MODE: 'socket',
      REPOSITORY_IMPORTER_SOCKET_PATH: '/tmp/other.sock' })).toThrow(/REPOSITORY_IMPORTER_SOCKET_PATH/);
    expect(() => parseEnvironment({ ...baseEnvironment,
      REPOSITORY_IMPORTER_SOCKET_PATH: '/run/kfive-repository-importer/importer.sock' }))
      .toThrow(/REPOSITORY_IMPORTER_SOCKET_PATH/);
  });

  it('accepts an optional absolute Ollama Unix socket path', () => {
    expect(parseEnvironment({ ...baseEnvironment, OLLAMA_SOCKET_PATH: '/run/kfive/ollama.sock' }))
      .toMatchObject({ ollamaSocketPath: '/run/kfive/ollama.sock' });
  });

  it.each(['relative.sock', '/run/../ollama.sock', '/run/./ollama.sock', '/run//ollama.sock',
    '/run/ollama\n.sock', '/run/ollama\0.sock', '/', '/run/ollama/', `/${'a'.repeat(100)}`,
    `/${'é'.repeat(50)}`])('rejects unsafe Ollama socket path %j', (socketPath) => {
    expect(() => parseEnvironment({ ...baseEnvironment, OLLAMA_SOCKET_PATH: socketPath }))
      .toThrow(/OLLAMA_SOCKET_PATH/);
  });

  it('rejects a socket path for a non-Ollama provider', () => {
    expect(() => parseEnvironment({ ...baseEnvironment, AI_PROVIDER: 'openai', OPENAI_API_KEY: 'test',
      OLLAMA_SOCKET_PATH: '/run/kfive/ollama.sock' })).toThrow(/OLLAMA_SOCKET_PATH.*Ollama/);
  });

  it('parses local Ollama configuration', () => {
    const config = parseEnvironment(baseEnvironment);
    expect(config.kfiveMode).toBe('local');
    expect(config.processKind).toBe('api');
    expect(config.aiProvider).toBe('ollama');
    expect(config.mongodbUrl).toBe(baseEnvironment.MONGODB_URL);
    expect(config.aiDefaultModel).toBe('phi3');
    expect(config.aiEmbeddingModel).toBeUndefined();
    expect(config.aiMaxOutputTokens).toBe(2048);
    expect(config.aiTimeoutMs).toBe(30000);
    expect(config.trustedProxyHops).toBe(1);
  });

  it('bounds the trusted proxy chain used by production TLS termination', () => {
    expect(parseEnvironment({ ...baseEnvironment, TRUST_PROXY_HOPS: '2' }).trustedProxyHops).toBe(2);
    expect(() => parseEnvironment({ ...baseEnvironment, TRUST_PROXY_HOPS: '3' })).toThrow(/TRUST_PROXY_HOPS/);
  });

  it('accepts bounded canonical JWT lifetimes and rejects ambiguous durations', () => {
    expect(parseEnvironment({ ...baseEnvironment, JWT_EXPIRES_IN: '4s', JWT_REFRESH_EXPIRES_IN: '7d' }))
      .toMatchObject({ jwtExpiresIn: '4s', jwtRefreshExpiresIn: '7d' });
    for (const value of ['120', '0s', '-1s', '1.5m', '1ms', '25h', '999999d']) {
      expect(() => parseEnvironment({ ...baseEnvironment, JWT_EXPIRES_IN: value })).toThrow(/JWT_EXPIRES_IN/);
    }
    for (const value of ['30s', '0d', '31d', 'forever']) {
      expect(() => parseEnvironment({ ...baseEnvironment, JWT_REFRESH_EXPIRES_IN: value })).toThrow(/JWT_REFRESH_EXPIRES_IN/);
    }
  });

  it('keeps the embedding model separate from the chat model', () => {
    const config = parseEnvironment({
      ...baseEnvironment,
      AI_DEFAULT_MODEL: 'chat-model',
      AI_EMBEDDING_MODEL: 'embedding-model',
    });
    expect(config.aiDefaultModel).toBe('chat-model');
    expect(config.aiEmbeddingModel).toBe('embedding-model');
  });

  it('parses provider-neutral generation limits and model selection', () => {
    const config = parseEnvironment({
      ...baseEnvironment,
      AI_DEFAULT_MODEL: 'qwen3:4b',
      AI_MAX_OUTPUT_TOKENS: '4096',
      AI_TIMEOUT_MS: '45000',
    });
    expect(config.aiDefaultModel).toBe('qwen3:4b');
    expect(config.aiMaxOutputTokens).toBe(4096);
    expect(config.aiTimeoutMs).toBe(45000);
  });

  it('accepts OLLAMA_CHAT_MODEL as a legacy default-model alias', () => {
    const config = parseEnvironment({ ...baseEnvironment, OLLAMA_CHAT_MODEL: 'legacy-model' });
    expect(config.aiDefaultModel).toBe('legacy-model');
  });

  it('rejects unsafe AI resource limits', () => {
    expect(() => parseEnvironment({ ...baseEnvironment, AI_MAX_OUTPUT_TOKENS: '0' })).toThrow(/AI_MAX_OUTPUT_TOKENS/);
    expect(() => parseEnvironment({ ...baseEnvironment, AI_TIMEOUT_MS: '50' })).toThrow(/AI_TIMEOUT_MS/);
  });

  it('rejects credentials embedded in provider URLs', () => {
    expect(() => parseEnvironment({
      ...baseEnvironment,
      OLLAMA_BASE_URL: 'http://user:password@localhost:11434',
    })).toThrow(/must not contain embedded credentials/);
  });

  it('requires the public browser origin to be allowed by CORS', () => {
    expect(() => parseEnvironment({
      ...baseEnvironment,
      PUBLIC_BASE_URL: 'http://localhost:3002/app',
      CORS_ORIGIN: 'http://localhost:3000,http://127.0.0.1:3002',
    })).toThrow(/CORS_ORIGIN must include.*http:\/\/localhost:3002/);

    const config = parseEnvironment({
      ...baseEnvironment,
      PUBLIC_BASE_URL: 'http://localhost:3002/app',
      CORS_ORIGIN: 'http://localhost:3002,http://127.0.0.1:3002',
    });
    expect(config.corsOrigins).toEqual(['http://localhost:3002', 'http://127.0.0.1:3002']);
  });

  it('normalizes root slashes and rejects non-origin CORS entries', () => {
    const config = parseEnvironment({ ...baseEnvironment, CORS_ORIGIN: 'http://localhost:3000/' });
    expect(config.corsOrigins).toEqual(['http://localhost:3000']);
    expect(() => parseEnvironment({ ...baseEnvironment, CORS_ORIGIN: 'http://localhost:3000/app' }))
      .toThrow(/without credentials, paths, queries, or fragments/);
    expect(() => parseEnvironment({ ...baseEnvironment, CORS_ORIGIN: 'http://user:secret@localhost:3000' }))
      .toThrow(/without credentials, paths, queries, or fragments/);
  });

  it('accepts the deprecated MongoDB URI alias during migration', () => {
    const { MONGODB_URL: _removed, ...legacyEnvironment } = baseEnvironment;
    const config = parseEnvironment({ ...legacyEnvironment, MONGODB_URI: baseEnvironment.MONGODB_URL });
    expect(config.mongodbUrl).toBe(baseEnvironment.MONGODB_URL);
  });

  it('requires provider-specific Ollama configuration', () => {
    const { OLLAMA_BASE_URL: _removed, ...invalidEnvironment } = baseEnvironment;
    expect(() => parseEnvironment(invalidEnvironment)).toThrow(/OLLAMA_BASE_URL is required/);
  });

  it('rejects example secrets in production', () => {
    expect(() => parseEnvironment({
      ...baseEnvironment,
      NODE_ENV: 'production',
      JWT_SECRET: 'replace-this-example-secret-123456789',
    })).toThrow(/Production JWT secrets/);
  });

  it('requires distinct access and refresh signing secrets for the API process', () => {
    expect(() => parseEnvironment({
      ...baseEnvironment,
      JWT_REFRESH_SECRET: baseEnvironment.JWT_SECRET,
    })).toThrow(/JWT_SECRET and JWT_REFRESH_SECRET must be distinct/);
  });

  it('does not require API signing secrets in the portless benchmark worker', () => {
    const { JWT_SECRET: _jwt, JWT_REFRESH_SECRET: _refresh, ...workerEnvironment } = baseEnvironment;
    const config = parseEnvironment({ ...workerEnvironment, NODE_ENV: 'production', KFIVE_PROCESS: 'benchmark-worker' });
    expect(config.processKind).toBe('benchmark-worker');
    expect(config.jwtSecret).toBe('kfive-worker-no-http-authentication-00000001');
    expect(config.jwtRefreshSecret).toBe('kfive-worker-no-refresh-authentication-0001');
  });

  it('requires distinct configured images before notebook execution can be enabled', () => {
    expect(() => parseEnvironment({ ...baseEnvironment, NOTEBOOK_EXECUTION_ENABLED: 'true' }))
      .toThrow(/NOTEBOOK_RUNTIME_IMAGE and NOTEBOOK_VERIFIER_IMAGE/);
    expect(() => parseEnvironment({ ...baseEnvironment, NOTEBOOK_EXECUTION_ENABLED: 'true',
      NOTEBOOK_RUNTIME_IMAGE: 'same:image', NOTEBOOK_VERIFIER_IMAGE: 'same:image' })).toThrow(/must be distinct/);
    const config = parseEnvironment({ ...baseEnvironment, KFIVE_PROCESS: 'notebook-worker',
      NOTEBOOK_EXECUTION_ENABLED: 'true', NOTEBOOK_RUNTIME_IMAGE: `sha256:${'a'.repeat(64)}`, NOTEBOOK_VERIFIER_IMAGE: `sha256:${'b'.repeat(64)}` });
    expect(config).toMatchObject({ processKind: 'notebook-worker', notebookExecutionEnabled: true,
      notebookRuntimeImage: `sha256:${'a'.repeat(64)}`, notebookVerifierImage: `sha256:${'b'.repeat(64)}` });
  });

  it('requires immutable notebook images when execution is enabled', () => {
    expect(() => parseEnvironment({ ...baseEnvironment, NOTEBOOK_EXECUTION_ENABLED: 'true',
      NOTEBOOK_RUNTIME_IMAGE: 'runtime:local', NOTEBOOK_VERIFIER_IMAGE: `sha256:${'b'.repeat(64)}` }))
      .toThrow(/immutable/);
  });

  it('does not require API signing secrets in the portless notebook worker', () => {
    const { JWT_SECRET: _jwt, JWT_REFRESH_SECRET: _refresh, ...workerEnvironment } = baseEnvironment;
    const config = parseEnvironment({ ...workerEnvironment, NODE_ENV: 'production', KFIVE_PROCESS: 'notebook-worker',
      NOTEBOOK_EXECUTION_ENABLED: 'true', NOTEBOOK_RUNTIME_IMAGE: `sha256:${'a'.repeat(64)}`, NOTEBOOK_VERIFIER_IMAGE: `sha256:${'b'.repeat(64)}` });
    expect(config.jwtSecret).toBe('kfive-worker-no-http-authentication-00000001');
  });
});
