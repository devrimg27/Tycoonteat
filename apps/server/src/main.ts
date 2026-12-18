/** Starts the API from the environment (see config.ts). */
import { loadConfig } from './config';
import { startServer } from './server';

const server = await startServer(loadConfig());
const stop = () => void server.close();
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
