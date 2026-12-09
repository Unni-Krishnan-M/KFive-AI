import { connectDatabase, disconnectDatabase } from './config/database';
import { connectRedis, disconnectRedis } from './config/redis';
import { logger } from './utils/logger';
import { validateEnvironment } from './utils/validation';
import { startBenchmarkWorker } from './workers/benchmarkWorker';
import { BenchmarkHealth } from './workers/benchmarkHealth';

validateEnvironment();
const health = process.env.BENCHMARK_LOCAL_HEALTH === 'true' ? new BenchmarkHealth() : undefined;
let closing = false;
let exitStatus = 0;
let handle: Awaited<ReturnType<typeof startBenchmarkWorker>> | undefined;

async function shutdown(signal: string, failed = false): Promise<void> {
  if (failed) exitStatus = 1;
  if (closing) return; closing = true; health?.stop(); logger.info('Benchmark worker shutdown started', { signal });
  try { await handle?.close(); await disconnectRedis(); await disconnectDatabase(); process.exit(exitStatus); }
  catch (error) { logger.error('Benchmark worker shutdown failed', { error }); process.exit(1); }
}

process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('uncaughtException', (error) => { logger.error('Benchmark worker uncaught exception', { error }); void shutdown('uncaughtException', true); });
process.once('unhandledRejection', (error) => { logger.error('Benchmark worker unhandled rejection', { error }); void shutdown('unhandledRejection', true); });

async function start(): Promise<void> {
  try { await connectDatabase(); await connectRedis(); handle = await startBenchmarkWorker(health); logger.info('KFive benchmark worker started'); }
  catch (error) { logger.error('Benchmark worker startup failed', { error }); await shutdown('startup-failure', true); }
}
void start();
