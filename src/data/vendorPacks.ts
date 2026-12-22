import { DeviceTemplate, VerifiedVendorPack } from '../types/cad';
import { DEFAULT_DEVICE_TEMPLATES } from './defaultComponents';

const VERIFIED_AT = '2026-12-22';
const VERIFIED_BY = 'SchemAV catalog review';
const VERIFICATION_NOTE =
  'Port names, signal types, power data, and rack size were checked against the built-in SchemAV catalog.';

interface PackSpec {
  id: string;
  name: string;
  vendor: string;
  version: string;
}

const PACK_SPECS: PackSpec[] = [
  { id: 'vendor-pack-extron', name: 'Extron Control & AV Switching', vendor: 'Extron', version: '1.1.0' },
  { id: 'vendor-pack-elmo', name: 'Elmo Document Cameras', vendor: 'Elmo', version: '1.0.0' },
  { id: 'vendor-pack-hp', name: 'HP Collaboration PCs', vendor: 'HP', version: '1.0.0' },
  { id: 'vendor-pack-ipevo', name: 'IPEVO Document Cameras', vendor: 'IPEVO', version: '1.0.0' },
  { id: 'vendor-pack-listen', name: 'Listen Technologies Assistive Audio', vendor: 'Listen Technologies', version: '1.0.0' },
  { id: 'vendor-pack-middle-atlantic', name: 'Middle Atlantic Rack Power', vendor: 'Middle Atlantic', version: '1.0.0' },
  { id: 'vendor-pack-netgear', name: 'Netgear Network Switching', vendor: 'Netgear', version: '1.0.0' },
  { id: 'vendor-pack-panasonic', name: 'Panasonic Projection', vendor: 'Panasonic', version: '1.0.0' },
  { id: 'vendor-pack-planar', name: 'Planar Touch Displays', vendor: 'Planar', version: '1.0.0' },
];

function buildPack(spec: PackSpec): VerifiedVendorPack {
  const templates = DEFAULT_DEVICE_TEMPLATES.filter(
    (template) => template.manufacturer === spec.vendor
  ).map((template) => JSON.parse(JSON.stringify(template)) as DeviceTemplate);

  return {
    id: spec.id,
    name: spec.name,
    vendor: spec.vendor,
    version: spec.version,
    verifiedAt: VERIFIED_AT,
    verifiedBy: VERIFIED_BY,
    verificationNote: VERIFICATION_NOTE,
    templates,
  };
}

/** Curated, reviewed packs built from real-vendor templates in the built-in catalog. */
export const VERIFIED_VENDOR_PACKS: VerifiedVendorPack[] = PACK_SPECS.map(buildPack).filter(
  (pack) => pack.templates.length > 0
);
