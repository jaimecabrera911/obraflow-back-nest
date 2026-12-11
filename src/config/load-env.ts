import { loadEnvFile } from './config.js';

// Importar este módulo PRIMERO en main.ts y en las CLI: los imports se evalúan en orden,
// y ObserveModule.forRoot lee OBSERVE_APP_KEY al cargar app.module.ts.
loadEnvFile();
