import { Injectable } from '@nestjs/common';
import { StorageDisk } from '@nestjs/storage';

/** Fila con el binario heredado (bytea) y/o la clave del archivo en el almacenamiento. */
export interface StoredFileRow {
  content_type: string;
  image_data: Buffer | null;
  storage_key: string | null;
}

async function toBuffer(stream: AsyncIterable<Buffer | Uint8Array>): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

/**
 * Archivos de usuario (fotos, comprobantes, planos, logo) en un bucket S3 compatible. La base de datos
 * guarda solo la clave (`storage_key`). Los repositorios leen primero la clave y, para filas aún no
 * migradas, el bytea heredado (`image_data`).
 */
@Injectable()
export class FileStore {
  constructor(private readonly disk: StorageDisk) {}

  async save(key: string, data: Buffer, contentType: string): Promise<void> {
    await this.disk.put(key, data, {
      contentType,
      contentLength: data.length,
      cacheControl: 'private, max-age=300',
    });
  }

  async remove(key: string | null | undefined): Promise<void> {
    if (key) await this.disk.delete(key).catch(() => undefined);
  }

  /** Devuelve el archivo de una fila: desde el almacenamiento si tiene clave, si no desde el bytea heredado. */
  async resolve(row: StoredFileRow | undefined): Promise<{ contentType: string; data: Buffer } | null> {
    if (!row) return null;
    if (row.storage_key) {
      const file = await this.disk.get(row.storage_key);
      return { contentType: row.content_type, data: await toBuffer(file.body) };
    }
    return row.image_data ? { contentType: row.content_type, data: row.image_data } : null;
  }
}
