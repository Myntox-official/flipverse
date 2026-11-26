import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ENV_PATH = path.resolve(__dirname, '../../.env');

if (process.env.NODE_ENV !== 'test') {
  if (fs.existsSync(SERVER_ENV_PATH)) {
    dotenv.config({ path: SERVER_ENV_PATH });
  } else {
    dotenv.config();
  }
}
