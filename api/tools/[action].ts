import {
  handleAppMetadata,
  handleDiagnostics,
  handleFacebookPreview,
  handleFileProxy,
  handleHealthNewsRss,
  handleImageProxy,
} from '../../src/server/toolsHandlers';

function resolveAction(req: any): string {
  const raw = req.query?.action;
  if (typeof raw === 'string' && raw.trim()) return raw.trim().toLowerCase();
  if (Array.isArray(raw) && raw[0]) return String(raw[0]).trim().toLowerCase();
  try {
    const pathname = new URL(req.url || '', 'http://localhost').pathname;
    const parts = pathname.split('/').filter(Boolean);
    const toolsIdx = parts.indexOf('tools');
    if (toolsIdx >= 0) {
      return parts.slice(toolsIdx + 1).join('/').toLowerCase();
    }
    return (parts[parts.length - 1] || '').toLowerCase();
  } catch {
    return '';
  }
}

export default async function handler(req: any, res: any) {
  const action = resolveAction(req);
  if (action === 'app-metadata') {
    return handleAppMetadata(req, res);
  }
  if (action === 'diagnostics') {
    return handleDiagnostics(req, res);
  }
  if (action === 'facebook-preview') {
    return handleFacebookPreview(req, res);
  }
  if (action === 'file-proxy') {
    return handleFileProxy(req, res);
  }
  if (action === 'health-news-rss') {
    return handleHealthNewsRss(req, res);
  }
  if (action === 'image-proxy') {
    return handleImageProxy(req, res);
  }
  return res.status(404).json({ ok: false, error: 'Endpoint Tools không tồn tại.' });
}
