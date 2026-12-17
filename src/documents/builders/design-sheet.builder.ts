import { dateLong, num } from '../format.js';
import type { CompanyIdentity, DesignRow } from '../documents.types.js';

type Raw = Record<string, unknown>;
const asRaw = (v: unknown): Raw => (v && typeof v === 'object' ? (v as Raw) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

const SPACE_TYPE: Record<string, string> = {
  kitchen: 'Cocina', bathroom: 'Baño', closet: 'Closet', social: 'Zona social',
  bedroom: 'Alcoba', laundry: 'Ropas', office: 'Estudio', general: 'General',
};
const MODULE_CATEGORY: Record<string, string> = {
  base_cabinet: 'Mueble bajo', upper_cabinet: 'Mueble alto', tall_cabinet: 'Torre',
  island: 'Isla', closet_module: 'Módulo closet', vanity: 'Vanity', paneling: 'Paneles', custom: 'Personalizado',
};
const MATERIAL_CATEGORY: Record<string, string> = {
  board: 'Tablero', countertop: 'Mesón', hardware: 'Herraje', appliance: 'Electrodoméstico',
  fixture: 'Grifería / sanitario', floor_wall: 'Piso / muro',
};
const OPENING: Record<string, string> = {
  hinge_left: 'Bisagra izq.', hinge_right: 'Bisagra der.', hinge_double: 'Doble puerta', drawer: 'Cajones',
  lift_up: 'Abatible', sliding: 'Corrediza', open: 'Abierto',
};

export const DESIGN_PHOTO_PATH = /^\/designs\/[^/]+\/photos\/([^/]+)\/file$/;

export interface SheetPhotoRef {
  id: string;
  title: string;
  type: string;
  fileName: string;
  kind: 'image' | 'file';
}

/** Localiza el espacio en la versión activa del diseño. */
export function findSpace(design: DesignRow, spaceId: string): Raw | null {
  const versions = arr(design.versions).map(asRaw);
  const active = versions.find((v) => v.id === design.active_version_id) ?? versions[0];
  if (!active) return null;
  return arr(active.spaces).map(asRaw).find((s) => s.id === spaceId) ?? null;
}

export function photoRefs(space: Raw): (SheetPhotoRef & { uri: string; photoId: string | null })[] {
  return arr(space.photos).map(asRaw).map((p) => {
    const uri = str(p.uri);
    const type = str(p.type);
    const isImage = ['site_before', 'plan_2d', 'sketch', 'reference', 'image'].includes(type);
    return {
      id: str(p.id),
      title: str(p.title) || str(p.fileName) || 'Archivo',
      type,
      fileName: str(p.fileName),
      kind: isImage ? ('image' as const) : ('file' as const),
      uri,
      photoId: DESIGN_PHOTO_PATH.exec(uri)?.[1] ?? null,
    };
  });
}

/** Costos estimados no salen en la ficha: es un documento técnico sin información económica interna. */
export function buildDesignSheetView(
  design: DesignRow,
  space: Raw,
  images: Map<string, string>,
  company: CompanyIdentity,
) {
  const dims = asRaw(space.dimensions);
  const tp = asRaw(dims.technicalPoints);
  const technicalPoints = [
    ['Suministro de agua', tp.hasWaterSupply, tp.waterSupplyNotes],
    ['Desagüe', tp.hasDrain, tp.drainNotes],
    ['Gas', tp.hasGas, tp.gasNotes],
    ['Tomas eléctricas', tp.hasElectricalOutlets, tp.electricalNotes],
    ['Ventilación', tp.hasVentilation, tp.ventilationNotes],
  ].map(([label, has, notes]) => ({ label: String(label), has: Boolean(has), notes: str(notes) }));

  const refs = photoRefs(space);
  return {
    company,
    projectName: design.project_name,
    clientName: design.client_name,
    clientAddress: design.client_address,
    issuedAt: dateLong(new Date()),
    spaceName: str(space.name) || 'Espacio',
    spaceType: SPACE_TYPE[str(space.type)] ?? 'General',
    dimensions: {
      width: num(n(dims.widthMm)),
      height: num(n(dims.heightMm)),
      depth: n(dims.depthMm) ? num(n(dims.depthMm)) : null,
      notes: str(dims.notes),
    },
    technicalPoints,
    modules: arr(space.modules).map(asRaw).map((m) => ({
      name: str(m.name),
      category: MODULE_CATEGORY[str(m.category)] ?? str(m.category),
      size: `${num(n(m.widthMm))} × ${num(n(m.heightMm))} × ${num(n(m.depthMm))} mm`,
      opening: OPENING[str(m.openingType)] ?? '',
      doors: n(m.doorsCount),
      drawers: n(m.drawersCount),
    })),
    materials: arr(space.materials).map(asRaw).map((m) => ({
      category: MATERIAL_CATEGORY[str(m.category)] ?? str(m.category),
      name: str(m.name),
      detail: [str(m.brand), str(m.reference), str(m.colorFinish)].filter(Boolean).join(' · '),
    })),
    images: refs
      .filter((r) => r.kind === 'image' && r.photoId && images.has(r.photoId))
      .map((r) => ({ title: r.title, src: images.get(r.photoId as string) as string })),
    files: refs.filter((r) => r.kind === 'file').map((r) => ({
      title: r.title,
      label: r.type === 'render_3d' ? 'Render 3D' : r.type === 'video' ? 'Video' : 'Documento',
    })),
  };
}
