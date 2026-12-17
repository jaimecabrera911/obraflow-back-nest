import { InMemoryDisk } from '@nestjs/storage';
import { describe, expect, it } from 'vitest';
import { createDisk } from './app-storage.module.js';
import { FileStore } from './file-store.service.js';

describe('FileStore', () => {
  it('guarda y lee por clave; sin clave usa el bytea heredado', async () => {
    const store = new FileStore(new InMemoryDisk());
    await store.save('t1/designs/d1/a', Buffer.from('hola'), 'image/png');
    const viaKey = await store.resolve({ content_type: 'image/png', image_data: null, storage_key: 't1/designs/d1/a' });
    expect(viaKey?.data.toString()).toBe('hola');
    const legacy = await store.resolve({ content_type: 'image/jpeg', image_data: Buffer.from('x'), storage_key: null });
    expect(legacy).toEqual({ contentType: 'image/jpeg', data: Buffer.from('x') });
    expect(await store.resolve(undefined)).toBeNull();
    await store.remove('t1/designs/d1/a');
    await expect(store.resolve({ content_type: 'image/png', image_data: null, storage_key: 't1/designs/d1/a' })).rejects.toThrow();
  });

  it('s3 exige bucket', () => {
    expect(() => createDisk({ STORAGE_DRIVER: 's3' } as NodeJS.ProcessEnv)).toThrow('S3_BUCKET');
  });
});
