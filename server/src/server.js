import app from './app.js';
import { connectDatabase } from './config/db.js';
import { rememberAddress } from './lib/publicAddress.js';
import { migrate } from './migrate.js';

const port = Number(process.env.PORT || 5051);

const secret = process.env.JWT_SECRET || '';
if (!secret || secret.startsWith('replace_with')) {
  console.error('Set JWT_SECRET in server/.env to a long random value before starting. Refusing to start.');
  process.exit(1);
}
if (secret.length < 32) console.warn('Warning: JWT_SECRET is short. Use 32 or more random characters.');

connectDatabase()
  .then(migrate)
  .then((notes) => {
    notes.forEach((note) => console.info(`Updated: ${note}`));
    app.listen(port, () => console.info(`LeadFlow API listening on http://localhost:${port}`));
    rememberAddress().catch(() => {}); // tried again at the next start
  })
  .catch((error) => { console.error(`Failed to start the API: ${error.message}`); process.exit(1); });
