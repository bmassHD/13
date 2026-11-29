import {
  handleMapsResolveUrls,
  handleMapsReverseGeocode,
} from '../../src/server/mapsHandlers';

function resolveAction(req: any): string {
  const raw = req.query?.action;
  if (typeof raw === 'string' && raw.trim()) return raw.trim().toLowerCase();
  if (Array.isArray(raw) && raw[0]) return String(raw[0]).trim().toLowerCase();
  try {
    const pathname = new URL(req.url || '', 'http://localhost').pathname;
    const parts = pathname.split('/').filter(Boolean);
    const mapsIdx = parts.indexOf('maps');
    if (mapsIdx >= 0) {
      return parts.slice(mapsIdx + 1).join('/').toLowerCase();
    }
    return (parts[parts.length - 1] || '').toLowerCase();
  } catch {
    return '';
  }
}

export default async function handler(req: any, res: any) {
  const action = resolveAction(req);
  if (action === 'resolve-urls') {
    return handleMapsResolveUrls(req, res);
  }
  if (action === 'reverse-geocode') {
    return handleMapsReverseGeocode(req, res);
  }
  return res.status(404).json({ ok: false, error: 'Endpoint Maps không tồn tại.' });
}
