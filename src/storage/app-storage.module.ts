import { Global, Module } from '@nestjs/common';
import { InMemoryDisk, LocalDisk, S3Disk, StorageDisk, StorageModule } from '@nestjs/storage';
import { FileStore } from './file-store.service.js';

/**
 * STORAGE_DRIVER=s3 usa el bucket S3_BUCKET (credenciales AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY,
 * endpoint AWS_ENDPOINT_URL_S3, región AWS_REGION). `local` guarda en STORAGE_ROOT (desarrollo);
 * `memory` es para pruebas. El bucket es privado: el acceso pasa por la API con permisos por tenant.
 */
export function createDisk(env: NodeJS.ProcessEnv = process.env): StorageDisk {
  const driver = env.STORAGE_DRIVER ?? 'local';
  if (driver === 's3') {
    const bucket = env.S3_BUCKET;
    if (!bucket) throw new Error('STORAGE_DRIVER=s3 requiere S3_BUCKET');
    return new S3Disk({
      bucket,
      region: env.AWS_REGION,
      endpoint: env.AWS_ENDPOINT_URL_S3,
      forcePathStyle: true,
    });
  }
  if (driver === 'memory') return new InMemoryDisk();
  return new LocalDisk({ root: env.STORAGE_ROOT ?? 'storage' });
}

@Global()
@Module({
  imports: [StorageModule.forRootAsync({ useFactory: () => ({ default: 'files', disks: { files: createDisk() } }) })],
  providers: [FileStore],
  exports: [FileStore],
})
export class AppStorageModule {}
