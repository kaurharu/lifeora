import 'reflect-metadata';
import { createApp } from './app.module.js';
import { config } from './config.js';
const app = await createApp();
await app.listen(config.port, '0.0.0.0');
console.log(`Lifeora server on port ${config.port}`);
