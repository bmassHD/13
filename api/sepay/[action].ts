import {
  adminMarkOrderPaid,
  checkAdminOrderPayment,
  createAdminCustomOrder,
  createUserPaymentOrder,
  deleteAdminOrder,
  deleteAdminWebhookLog,
  deleteUserOrder,
  getAdminSepayState,
  getConfiguredWebhookPaths,
  getPublicSepayConfig,
  getUserOrderStatus,
  getUserVipStatus,
  handleSepayOAuthToken,
  listUserOrders,
  processSepayWebhook,
  saveAdminSepayConfig,
  simulateSepayDemoPayment,
  testAdminWebhookEndpoint,
  updateAdminOrder,
  updateAdminUserVip,
} from '../../src/server/sepayService';

export const config = {
  api: {
    bodyParser: false,
  },
};

async function readRawRequestBody(req: any): Promise<void> {
  if (req.rawBody !== undefined && req.body !== undefined) return;

  if (req.body !== undefined) {
    if (Buffer.isBuffer(req.body)) {
      req.rawBody = req.body;
      const str = req.body.toString('utf8');
      try {
        req.body = str.trim() ? JSON.parse(str) : {};
      } catch {
        req.body = str;
      }
    } else if (typeof req.body === 'string') {
      req.rawBody = Buffer.from(req.body, 'utf8');
    }
    return;
  }

  const method = String(req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return;
  }

  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    req.on('data', (chunk: Buffer | string) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    req.on('end', () => resolve());
    req.on('error', (err: any) => reject(err));
  });

  const buf = Buffer.concat(chunks);
  req.rawBody = buf;
  const rawStr = buf.toString('utf8');
  const contentType = String(req.headers?.['content-type'] || '').toLowerCase();

  if (!rawStr.trim()) {
    req.body = {};
    return;
  }

  if (contentType.includes('application/x-www-form-urlencoded')) {
    const params = new URLSearchParams(rawStr);
    const parsed: Record<string, string> = {};
    params.forEach((v, k) => {
      parsed[k] = v;
    });
    req.body = parsed;
    return;
  }

  try {
    req.body = JSON.parse(rawStr);
  } catch {
    req.body = rawStr;
  }
}

function resolveAction(req: any): string {
  try {
    const pathname = new URL(req.url || '', 'http://localhost').pathname.replace(/\/+$/, '').toLowerCase();
    if (
      pathname.startsWith('/hooks/') ||
      pathname === '/hooks' ||
      pathname.startsWith('/api/hooks/') ||
      pathname === '/api/hooks' ||
      pathname.startsWith('/webhooks/') ||
      pathname === '/webhooks'
    ) {
      return 'webhook-hook';
    }
    if (pathname === '/oauth/token') {
      return 'oauth-token';
    }
  } catch {
    // ignore URL parse error
  }
  const raw = req.query?.action;
  if (typeof raw === 'string' && raw.trim()) return raw.trim().toLowerCase();
  if (Array.isArray(raw) && raw[0]) return String(raw[0]).trim().toLowerCase();
  try {
    const pathname = new URL(req.url || '', 'http://localhost').pathname;
    const parts = pathname.split('/').filter(Boolean);
    const sepayIdx = parts.indexOf('sepay');
    if (sepayIdx >= 0) {
      return parts.slice(sepayIdx + 1).join('/').toLowerCase();
    }
    return (parts[parts.length - 1] || '').toLowerCase();
  } catch {
    return '';
  }
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const action = resolveAction(req);

  try {
    await readRawRequestBody(req);

    if (action === 'public-config' && req.method === 'GET') {
      return res.status(200).json({ ok: true, config: getPublicSepayConfig() });
    }
    if (action === 'my-vip-status' && req.method === 'GET') {
      const vipStatus = await getUserVipStatus(req);
      return res.status(200).json({ ok: true, vipStatus });
    }
    if (action === 'orders') {
      if (req.method === 'GET') {
        return res.status(200).json(await listUserOrders(req));
      }
      if (req.method === 'POST') {
        return res.status(200).json(await createUserPaymentOrder(req));
      }
      if (req.method === 'DELETE') {
        return res.status(200).json(await deleteUserOrder(req));
      }
    }
    if (action === 'order-delete' && (req.method === 'POST' || req.method === 'DELETE')) {
      return res.status(200).json(await deleteUserOrder(req));
    }
    if (action.startsWith('orders/') && !action.endsWith('/status') && req.method === 'DELETE') {
      const orderCode = action.split('/')[1] || '';
      return res.status(200).json(await deleteUserOrder(req, orderCode));
    }
    if (action.startsWith('orders/') && action.endsWith('/status') && req.method === 'GET') {
      const orderCode = action.split('/')[1] || '';
      return res.status(200).json(await getUserOrderStatus(req, orderCode));
    }
    if (action === 'order-status' && req.method === 'GET') {
      return res.status(200).json(await getUserOrderStatus(req));
    }
    if (action === 'demo-simulate' && req.method === 'POST') {
      return res.status(200).json(await simulateSepayDemoPayment(req));
    }
    if (action === 'admin-state' && req.method === 'GET') {
      return res.status(200).json(await getAdminSepayState(req));
    }
    if (action === 'admin-config' && req.method === 'POST') {
      return res.status(200).json(await saveAdminSepayConfig(req));
    }
    if (action === 'admin-orders' && req.method === 'POST') {
      return res.status(200).json(await createAdminCustomOrder(req));
    }
    if (action === 'admin-order-update' && (req.method === 'PATCH' || req.method === 'POST')) {
      return res.status(200).json(await updateAdminOrder(req));
    }
    if (action === 'admin-order-delete' && (req.method === 'POST' || req.method === 'DELETE')) {
      return res.status(200).json(await deleteAdminOrder(req));
    }
    if (action.startsWith('admin/orders/') && req.method === 'DELETE') {
      const orderCode = action.split('/')[2] || '';
      return res.status(200).json(await deleteAdminOrder(req, orderCode));
    }
    if (action === 'admin-vip' && req.method === 'POST') {
      return res.status(200).json(await updateAdminUserVip(req));
    }
    if (action === 'admin-order-check' && req.method === 'POST') {
      return res.status(200).json(await checkAdminOrderPayment(req));
    }
    if (action === 'admin-webhook-delete' && (req.method === 'POST' || req.method === 'DELETE')) {
      return res.status(200).json(await deleteAdminWebhookLog(req));
    }
    if (action.startsWith('admin/webhooks/') && req.method === 'DELETE') {
      const logId = action.split('/')[2] || '';
      return res.status(200).json(await deleteAdminWebhookLog(req, logId));
    }
    if (action === 'admin-test-webhook' && req.method === 'POST') {
      return res.status(200).json(await testAdminWebhookEndpoint(req));
    }
    if (action === 'admin-order-mark-paid' && req.method === 'POST') {
      return res.status(200).json(await adminMarkOrderPaid(req));
    }
    if (action === 'webhook-hook') {
      if (req.method === 'GET') {
        return res.status(200).json({
          success: true,
          service: 'SePay Payment Webhook Endpoint',
          webhookUrl: getPublicSepayConfig().webhookUrl,
          configuredPaths: getConfiguredWebhookPaths(),
          status: 'ready',
        });
      }
      if (req.method !== 'POST') {
        return res.status(405).json({ success: false, message: 'Method Not Allowed' });
      }
      const result = processSepayWebhook(req);
      return res.status(result.statusCode).json(result.body);
    }
    if (action === 'oauth-token') {
      if (req.method !== 'POST') {
        return res.status(405).json({ error: 'invalid_request', error_description: 'Method Not Allowed' });
      }
      const result = handleSepayOAuthToken(req);
      return res.status(result.statusCode).json(result.body);
    }
    return res.status(404).json({ ok: false, error: 'Endpoint SePay không tồn tại.' });
  } catch (err: any) {
    const msg = err?.message || 'Lỗi xử lý yêu cầu SePay.';
    const status = msg.includes('đăng nhập') || msg.includes('hết hạn') ? 401 : msg.includes('quyền') ? 403 : 400;
    return res.status(status).json({ ok: false, error: msg });
  }
}
