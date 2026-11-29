import {
  collection,
  doc,
  getDocs,
  query,
  setDoc,
  where,
  deleteDoc,
  orderBy,
} from 'firebase/firestore';
import { auth, db } from '../firebase/config';
import type {
  PaymentOrder,
  SepayAdminConfig,
  SepayAuthType,
  SepayBankTemplate,
  SepayPublicConfig,
  SepayWebhookLog,
  VipPackageConfig,
  VipStatusInfo,
} from '../types';

export function formatVnd(amount: number): string {
  return `${Math.max(0, Math.round(Number(amount) || 0)).toLocaleString('vi-VN')} đ`;
}

export function normalizeSepayQrTemplate(raw: unknown): SepayBankTemplate {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'qronly' || val === 'qr_only') return 'qronly';
  if (val === 'standee' || val === 'print') return 'standee';
  if (val === 'default' || val === 'standard') return 'default';
  if (val === 'compact' || val === 'compact2') return 'compact';
  return 'compact';
}

export function buildClientSepayQrUrl(params: {
  bankCode: string;
  accountNumber: string;
  subAccount?: string;
  amountVnd: number;
  orderCode: string;
  qrTemplate?: SepayBankTemplate | string;
}): string {
  const effectiveAcc = String(params.subAccount || params.accountNumber || '').trim();
  const acc = encodeURIComponent(effectiveAcc);
  const bank = encodeURIComponent(String(params.bankCode || 'MBBank').trim());
  const amount = Math.max(0, Math.round(Number(params.amountVnd) || 0));
  const des = encodeURIComponent(String(params.orderCode || '').trim());
  const template = normalizeSepayQrTemplate(params.qrTemplate);
  const base = `https://qr.sepay.vn/img?acc=${acc}&bank=${bank}&amount=${amount}&des=${des}`;
  return template === 'default' ? base : `${base}&template=${encodeURIComponent(template)}`;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const token = await auth.currentUser?.getIdToken().catch(() => undefined);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function parseJsonResponse<T>(resp: Response): Promise<T> {
  const data = (await resp.json().catch(() => ({}))) as any;
  if (!resp.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || `Lỗi máy chủ (HTTP ${resp.status}).`);
  }
  return data as T;
}

export async function fetchPublicSepayConfig(): Promise<SepayPublicConfig> {
  const resp = await fetch('/api/sepay/public-config', { cache: 'no-store' });
  const data = await parseJsonResponse<{ ok: true; config: SepayPublicConfig }>(resp);
  return data.config;
}

export async function fetchMyVipStatus(): Promise<VipStatusInfo> {
  if (!auth.currentUser) {
    return { isVip: false, source: 'none' };
  }
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/sepay/my-vip-status', {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  const data = await parseJsonResponse<{ ok: true; vipStatus: VipStatusInfo }>(resp);
  return data.vipStatus;
}

export async function fetchMyPaymentOrders(): Promise<{
  orders: PaymentOrder[];
  vipStatus: VipStatusInfo;
}> {
  let backendOrders: PaymentOrder[] = [];
  let vipStatus: VipStatusInfo = { isVip: false, source: 'none' };

  try {
    const headers = await getAuthHeaders();
    const resp = await fetch('/api/sepay/orders', {
      method: 'GET',
      headers,
      cache: 'no-store',
    });
    const data = await parseJsonResponse<{ ok: true; orders: PaymentOrder[]; vipStatus: VipStatusInfo }>(resp);
    backendOrders = data.orders || [];
    vipStatus = data.vipStatus || vipStatus;
  } catch (err) {
    // Non-fatal, fallback to Firestore and cache
  }

  // Fetch persistent orders from Firestore
  let firestoreOrders: PaymentOrder[] = [];
  if (auth.currentUser) {
    try {
      const q = query(
        collection(db, 'paymentOrders'),
        where('uid', '==', auth.currentUser.uid)
      );
      const snap = await getDocs(q);
      firestoreOrders = snap.docs.map(d => d.data() as PaymentOrder);
    } catch (fsErr) {
      console.warn('Firestore getDocs paymentOrders warning:', fsErr);
    }
  }

  // Also check local cache
  let cachedOrders: PaymentOrder[] = [];
  try {
    const cached = localStorage.getItem('tyt_sepay_orders_cache');
    if (cached) {
      cachedOrders = JSON.parse(cached) as PaymentOrder[];
    }
  } catch {}

  // Merge all sources by orderCode, prioritizing paid status and newest updates
  const orderMap = new Map<string, PaymentOrder>();
  for (const o of [...cachedOrders, ...firestoreOrders, ...backendOrders]) {
    if (!o || !o.orderCode) continue;
    const existing = orderMap.get(o.orderCode);
    if (!existing) {
      orderMap.set(o.orderCode, o);
    } else {
      // Prioritize 'paid' status over pending
      if (o.status === 'paid' && existing.status !== 'paid') {
        orderMap.set(o.orderCode, { ...existing, ...o });
      } else {
        orderMap.set(o.orderCode, { ...o, ...existing });
      }
    }
  }

  const mergedOrders = Array.from(orderMap.values()).sort((a, b) => {
    return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
  });

  try {
    localStorage.setItem('tyt_sepay_orders_cache', JSON.stringify(mergedOrders));
  } catch {}

  return { orders: mergedOrders, vipStatus };
}

export async function createVipPaymentOrder(params: {
  packageId: string;
  userName?: string;
}): Promise<{ order: PaymentOrder; config: SepayPublicConfig }> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/sepay/orders', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = await parseJsonResponse<{ ok: true; order: PaymentOrder; config: SepayPublicConfig }>(resp);
  if (data?.order) {
    // 1. Immediately persist to Firestore
    try {
      await setDoc(doc(db, 'paymentOrders', data.order.orderCode), {
        ...data.order,
        updatedAt: new Date().toISOString(),
      }, { merge: true });
    } catch (fsErr) {
      console.warn('Firestore setDoc paymentOrders error:', fsErr);
    }
    // 2. Persist to localStorage
    try {
      const cached = localStorage.getItem('tyt_sepay_orders_cache');
      const existing = cached ? (JSON.parse(cached) as PaymentOrder[]) : [];
      const updated = [data.order, ...existing.filter(o => o.orderCode !== data.order.orderCode)];
      localStorage.setItem('tyt_sepay_orders_cache', JSON.stringify(updated));
    } catch {}
  }
  return data;
}

export async function pollPaymentOrderStatus(orderCode: string): Promise<{
  order: PaymentOrder;
  vipStatus: VipStatusInfo;
}> {
  const headers = await getAuthHeaders();
  const resp = await fetch(
    `/api/sepay/order-status?orderCode=${encodeURIComponent(orderCode)}`,
    {
      method: 'GET',
      headers,
      cache: 'no-store',
    }
  );
  const data = await parseJsonResponse<{ ok: true; order: PaymentOrder; vipStatus: VipStatusInfo }>(resp);
  if (data?.order) {
    try {
      // Sync status to Firestore
      await setDoc(doc(db, 'paymentOrders', data.order.orderCode), {
        ...data.order,
        updatedAt: new Date().toISOString(),
      }, { merge: true });

      // Update local storage
      const cached = localStorage.getItem('tyt_sepay_orders_cache');
      if (cached) {
        const existing = JSON.parse(cached) as PaymentOrder[];
        const updated = existing.map(o => (o.orderCode === data.order.orderCode ? data.order : o));
        localStorage.setItem('tyt_sepay_orders_cache', JSON.stringify(updated));
      }
    } catch {}
  }
  return data;
}

export interface SepayVipRecord {
  uid: string;
  userEmail?: string;
  userName?: string;
  isVip: boolean;
  vipTier: string;
  vipPackageName: string;
  vipActivatedAt: string;
  vipExpiresAt: string;
  vipOrderCode?: string;
  source: 'sepay' | 'admin';
  updatedAt: string;
}

export async function fetchAdminSepayState(): Promise<{
  config: SepayAdminConfig;
  orders: PaymentOrder[];
  webhooks: SepayWebhookLog[];
  vips: SepayVipRecord[];
}> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/sepay/admin-state', {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  const data = await parseJsonResponse<{
    ok: true;
    config: SepayAdminConfig;
    orders: PaymentOrder[];
    webhooks: SepayWebhookLog[];
    vips: SepayVipRecord[];
  }>(resp);

  // Merge Firestore paymentOrders to guarantee admin sees all orders even across server restarts
  try {
    const snap = await getDocs(collection(db, 'paymentOrders'));
    const firestoreOrders = snap.docs.map(d => d.data() as PaymentOrder);
    const orderMap = new Map<string, PaymentOrder>();
    for (const ord of [...(data.orders || []), ...firestoreOrders]) {
      if (!ord || !ord.orderCode) continue;
      const existing = orderMap.get(ord.orderCode);
      if (!existing || (ord.status === 'paid' && existing.status !== 'paid')) {
        orderMap.set(ord.orderCode, ord);
      }
    }
    data.orders = Array.from(orderMap.values()).sort((a, b) =>
      new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
  } catch (fsErr) {
    console.warn('Admin Firestore merge warning:', fsErr);
  }

  return data;
}

export async function saveAdminSepayConfig(payload: {
  enabled: boolean;
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  subAccount?: string;
  orderPrefix: string;
  orderSuffixMinLength?: number;
  orderSuffixMaxLength?: number;
  orderSuffixType?: 'integer';
  webhookUrl: string;
  qrTemplate: SepayBankTemplate;
  authType: SepayAuthType;
  apiKey?: string;
  hmacSecret?: string;
  oauthClientId?: string;
  oauthClientSecret?: string;
  clearApiKey?: boolean;
  clearHmacSecret?: boolean;
  clearOauthClientSecret?: boolean;
  packages: VipPackageConfig[];
}): Promise<SepayAdminConfig> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/sepay/admin-config', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse<{ ok: true; config: SepayAdminConfig }>(resp);
  return data.config;
}

export async function createAdminCustomPaymentOrder(payload: {
  uid: string;
  userName: string;
  userEmail?: string;
  packageId?: string;
  packageName: string;
  orderType: 'vip_package' | 'custom_order';
  amountVnd: number;
  durationDays?: number;
  description?: string;
  adminNote?: string;
  orderCode?: string;
}): Promise<PaymentOrder> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/sepay/admin-orders', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse<{ ok: true; order: PaymentOrder }>(resp);
  if (data?.order) {
    try {
      await setDoc(doc(db, 'paymentOrders', data.order.orderCode), {
        ...data.order,
        updatedAt: new Date().toISOString(),
      }, { merge: true });
    } catch {}
  }
  return data.order;
}

export async function checkAdminPaymentOrder(orderCode: string): Promise<{
  ok: true;
  order: PaymentOrder;
  paid: boolean;
  matched: boolean;
  checkedAt: string;
  message: string;
}> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/sepay/admin-order-check', {
    method: 'POST',
    headers,
    body: JSON.stringify({ orderCode }),
  });
  const data = await parseJsonResponse<{
    ok: true;
    order: PaymentOrder;
    paid: boolean;
    matched: boolean;
    checkedAt: string;
    message: string;
  }>(resp);
  if (data?.order) {
    try {
      await setDoc(doc(db, 'paymentOrders', data.order.orderCode), {
        ...data.order,
        updatedAt: new Date().toISOString(),
      }, { merge: true });
    } catch {}
  }
  return data;
}

export async function updateAdminUserVipStatus(payload: {
  uid: string;
  userEmail?: string;
  userName?: string;
  isVip: boolean;
  vipTier?: string;
  vipPackageName?: string;
  durationDays?: number;
}): Promise<void> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/sepay/admin-vip', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  await parseJsonResponse(resp);
}

export interface SepayWebhookTestResult {
  ok: true;
  deliveryMode: 'internal' | 'http_url';
  method: 'POST';
  targetUrl: string;
  targetHost: string;
  statusCode: number;
  statusText: string;
  durationMs: number;
  authTypeUsed: string;
  redirectLocation: string | null;
  diagnosticHint: string | null;
  testedAt: string;
  testedAtVn: string;
  transactionId: number;
  requestHeaders: Record<string, string>;
  webhookPayload: Record<string, any>;
  webhookResponse: Record<string, any>;
}

export async function runAdminSepayWebhookTest(payload?: {
  deliveryMode?: 'internal' | 'http_url';
  targetUrl?: string;
  orderCode?: string;
  gateway?: string;
  accountNumber?: string;
  subAccount?: string | null;
  code?: string | null;
  content?: string;
  description?: string;
  transferType?: 'in' | 'out';
  transferAmount?: number;
  referenceCode?: string;
  accumulated?: number;
  transactionId?: number;
}): Promise<SepayWebhookTestResult> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/sepay/admin-test-webhook', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload || {}),
  });
  return parseJsonResponse(resp);
}

export async function deleteMyPaymentOrder(orderCode: string): Promise<{
  ok: true;
  deletedOrderCode: string;
}> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/sepay/order-delete', {
    method: 'POST',
    headers,
    body: JSON.stringify({ orderCode }),
  });
  const data = await parseJsonResponse<{ ok: true; deletedOrderCode: string }>(resp);
  try {
    await deleteDoc(doc(db, 'paymentOrders', orderCode));
    const cached = localStorage.getItem('tyt_sepay_orders_cache');
    if (cached) {
      const existing = JSON.parse(cached) as PaymentOrder[];
      localStorage.setItem('tyt_sepay_orders_cache', JSON.stringify(existing.filter(o => o.orderCode !== orderCode)));
    }
  } catch {}
  return data;
}

export async function deleteAdminPaymentOrder(orderCode: string): Promise<{
  ok: true;
  deletedOrderCode: string;
}> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/sepay/admin-order-delete', {
    method: 'POST',
    headers,
    body: JSON.stringify({ orderCode }),
  });
  const data = await parseJsonResponse<{ ok: true; deletedOrderCode: string }>(resp);
  try {
    await deleteDoc(doc(db, 'paymentOrders', orderCode));
  } catch {}
  return data;
}

export async function deleteAdminWebhookLog(params: {
  id?: string;
  clearAll?: boolean;
}): Promise<{
  ok: true;
  deletedId?: string;
  clearedAll?: boolean;
  remainingCount: number;
}> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/sepay/admin-webhook-delete', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  return parseJsonResponse(resp);
}

export async function adminMarkOrderPaid(orderCode: string, adminNote?: string): Promise<PaymentOrder> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/sepay/admin-order-mark-paid', {
    method: 'POST',
    headers,
    body: JSON.stringify({ orderCode, adminNote }),
  });
  const data = await parseJsonResponse<{ ok: true; order: PaymentOrder }>(resp);
  return data.order;
}

export async function runAdminSepaySandboxSuccess(orderCode: string): Promise<{
  ok: true;
  sandbox: true;
  order: PaymentOrder;
  vipStatus: VipStatusInfo;
}> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/sepay/demo-simulate', {
    method: 'POST',
    headers,
    body: JSON.stringify({ orderCode }),
  });
  return parseJsonResponse(resp);
}
