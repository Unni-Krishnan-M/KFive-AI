jest.mock('./config/database', () => ({ connectDatabase: jest.fn(), disconnectDatabase: jest.fn() }));
jest.mock('./config/redis', () => ({ connectRedis: jest.fn(), disconnectRedis: jest.fn() }));
jest.mock('./utils/logger', () => ({ logger: { info: jest.fn(), error: jest.fn() } }));
jest.mock('./utils/validation', () => ({ validateEnvironment: jest.fn() }));
jest.mock('./workers/benchmarkWorker', () => ({ startBenchmarkWorker: jest.fn() }));

describe('benchmark worker process exit status', () => {
  let exit: jest.SpyInstance;
  let listeners: Record<string, (...args: any[]) => void>;
  let close: jest.Mock;
  beforeEach(() => {
    jest.resetModules(); listeners = {}; close = jest.fn().mockResolvedValue(undefined);
    exit = jest.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    jest.spyOn(process, 'once').mockImplementation(((event: string, listener: (...args: any[]) => void) => {
      listeners[event] = listener; return process;
    }) as any);
    require('./config/database').connectDatabase.mockResolvedValue(undefined);
    require('./config/database').disconnectDatabase.mockResolvedValue(undefined);
    require('./config/redis').connectRedis.mockResolvedValue(undefined);
    require('./config/redis').disconnectRedis.mockResolvedValue(undefined);
    require('./workers/benchmarkWorker').startBenchmarkWorker.mockResolvedValue({ close });
  });
  afterEach(() => jest.restoreAllMocks());
  const flush = () => new Promise<void>(resolve => setImmediate(resolve));

  it('reports database startup failure as unsuccessful even when cleanup succeeds', async () => {
    require('./config/database').connectDatabase.mockRejectedValue(new Error('database unavailable'));
    require('./benchmarkWorkerMain'); await flush();
    expect(exit).toHaveBeenCalledWith(1);
    expect(require('./config/database').disconnectDatabase).toHaveBeenCalled();
  });
  it.each(['uncaughtException', 'unhandledRejection'])('reports %s as unsuccessful after worker cleanup', async event => {
    require('./benchmarkWorkerMain'); await flush();
    listeners[event](new Error('runtime failure')); await flush();
    expect(close).toHaveBeenCalledTimes(1); expect(exit).toHaveBeenCalledWith(1);
  });
  it('retains a fatal error arriving during graceful shutdown', async () => {
    let release!: () => void;
    close.mockImplementation(() => new Promise<void>(resolve => { release = resolve; }));
    require('./benchmarkWorkerMain'); await flush();
    listeners.SIGTERM();
    listeners.uncaughtException(new Error('failure while closing'));
    release(); await flush();
    expect(close).toHaveBeenCalledTimes(1); expect(exit).toHaveBeenCalledWith(1);
  });
  it('reports a cleanup failure as unsuccessful', async () => {
    close.mockRejectedValue(new Error('cleanup failed'));
    require('./benchmarkWorkerMain'); await flush(); listeners.SIGTERM(); await flush();
    expect(exit).toHaveBeenCalledWith(1);
  });
  it.each(['SIGTERM', 'SIGINT'])('preserves clean %s shutdown', async event => {
    require('./benchmarkWorkerMain'); await flush();
    listeners[event](); await flush();
    expect(close).toHaveBeenCalledTimes(1); expect(exit).toHaveBeenCalledWith(0);
  });
});
