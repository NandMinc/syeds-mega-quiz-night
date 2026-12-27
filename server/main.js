import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from './app.js';
import { readConfig } from './config.js';
import { makeMedia } from './media.js';
import { makeRooms } from './rooms.js';
import { Store } from './store.js';

let config;
try { config = readConfig(process.env); } catch (error) {
  console.error(`Not starting: ${error.message}`);
  process.exit(1);
}
mkdirSync(config.dataDir, { recursive: true });
const store = new Store(join(config.dataDir, 'quiz.db'));
const media = makeMedia(join(config.dataDir, 'media'), store, config.quota);
const rooms = makeRooms({ store });
const server = createApp({ config, store, media, rooms });

const tidy = () => { rooms.sweep(); media.tidy().catch(console.error); };
tidy();
const tidier = setInterval(tidy, 3600_000);
server.listen(config.port, config.host, () => console.log(`Syed's Mega Quiz Night: ${config.origin}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    clearInterval(tidier);
    rooms.stop();
    server.close(() => { store.close(); process.exit(0); });
    server.closeIdleConnections();
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
