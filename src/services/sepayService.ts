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
  SepayApiTokenTestResult,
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

const LEGACY_ORDERS_CACHE_KEY = 'tyt_sepay_orders_cache';
const ORDERS_CACHE_PREFIX = 'tyt_sepay_orders_cache_';

function getOrdersCacheKey(uid: string): string {
  return `${ORDERS_CACHE_PREFIX}${uid}`;
}

function purgeLegacyOrdersCache(): void {
  try {
    localStorage.removeItem(LEGACY_ORDERS_CACHE_KEY);
  } catch {}
}

export function clearSepayOrdersCache(uid?: string): void {
  try {
    localStorage.removeItem(LEGACY_ORDERS_CACHE_KEY);
    if (uid) {
      localStorage.removeItem(getOrdersCacheKey(uid));
      return;
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k === LEGACY_ORDERS_CACHE_KEY || k.startsWith(ORDERS_CACHE_PREFIX))) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach(k => localStorage.removeItem(k));
  } catch {}
}

function readUidCachedOrders(uid: string): PaymentOrder[] {
  purgeLegacyOrdersCache();
  if (!uid) return [];
  try {
    const raw = localStorage.getItem(getOrdersCacheKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PaymentOrder[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(o => o && o.orderCode && o.uid === uid);
  } catch {
    return [];
  }
}

function writeUidCachedOrders(uid: string, orders: PaymentOrder[]): void {
  purgeLegacyOrdersCache();
  if (!uid) return;
  try {
    const filtered = orders.filter(o => o && o.orderCode && o.uid === uid);
    localStorage.setItem(getOrdersCacheKey(uid), JSON.stringify(filtered));
  } catch {}
}

function getOrderStatusRank(status?: string): number {
  if (status === 'paid') return 3;
  if (status === 'underpaid') return 2;
  if (status === 'pending') return 1;
  return 0;
}

export async function fetchMyPaymentOrders(expectedUid?: string): Promise<{
  orders: PaymentOrder[];
  vipStatus: VipStatusInfo;
}> {
  purgeLegacyOrdersCache();
  const currentUid = String(expectedUid || auth.currentUser?.uid || '').trim();
  if (!currentUid || !auth.currentUser || auth.currentUser.uid !== currentUid) {
    return { orders: [], vipStatus: { isVip: false, source: 'none' } };
  }

  let backendOrders: PaymentOrder[] = [];
  let backendFetched = false;
  let vipStatus: VipStatusInfo = { isVip: false, source: 'none' };

  try {
    const headers = await getAuthHeaders();
    const resp = await fetch('/api/sepay/orders', {
      method: 'GET',
      headers,
      cache: 'no-store',
    });
    const data = await parseJsonResponse<{ ok: true; orders: PaymentOrder[]; vipStatus: VipStatusInfo }>(resp);
    backendOrders = (data.orders || []).filter(o => o && o.orderCode && o.uid === currentUid);
    vipStatus = data.vipStatus || vipStatus;
    backendFetched = true;
  } catch {
    // Non-fatal, fallback to Firestore and UID-scoped cache
  }

  // Fetch persistent orders from Firestore strictly scoped to currentUid
  let firestoreOrders: PaymentOrder[] = [];
  let firestoreFetched = false;
  try {
    const q = query(
      collection(db, 'paymentOrders'),
      where('uid', '==', currentUid)
    );
    const snap = await getDocs(q);
    firestoreOrders = snap.docs
      .map(d => d.data() as PaymentOrder)
      .filter(o => o && o.orderCode && o.uid === currentUid);
    firestoreFetched = true;
  } catch (fsErr) {
    console.warn('Firestore getDocs paymentOrders warning:', fsErr);
  }

  // Only fall back to UID-scoped local cache if both backend and Firestore were unreachable
  const sourceOrders =
    backendFetched || firestoreFetched
      ? [...firestoreOrders, ...backendOrders]
      : readUidCachedOrders(currentUid);

  // Merge authoritative sources by orderCode, prioritizing paid status and newest updates
  const orderMap = new Map<string, PaymentOrder>();
  for (const o of sourceOrders) {
    if (!o || !o.orderCode || o.uid !== currentUid) continue;
    const existing = orderMap.get(o.orderCode);
    if (!existing) {
      orderMap.set(o.orderCode, o);
    } else {
      const rankNew = getOrderStatusRank(o.status);
      const rankExisting = getOrderStatusRank(existing.status);
      if (rankNew > rankExisting) {
        orderMap.set(o.orderCode, { ...existing, ...o });
      } else if (rankNew < rankExisting) {
        orderMap.set(o.orderCode, { ...o, ...existing });
      } else {
        const tsNew = new Date(o.updatedAt || o.createdAt || 0).getTime();
        const tsExisting = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
        orderMap.set(o.orderCode, tsNew >= tsExisting ? { ...existing, ...o } : { ...o, ...existing });
      }
    }
  }

  const mergedOrders = Array.from(orderMap.values()).sort((a, b) => {
    return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
  });

  writeUidCachedOrders(currentUid, mergedOrders);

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
    // 2. Persist to UID-scoped localStorage
    const ownerUid = data.order.uid || auth.currentUser?.uid || '';
    if (ownerUid) {
      const existing = readUidCachedOrders(ownerUid);
      const updated = [data.order, ...existing.filter(o => o.orderCode !== data.order.orderCode)];
      writeUidCachedOrders(ownerUid, updated);
    }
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

      // Update UID-scoped local storage
      const ownerUid = data.order.uid || auth.currentUser?.uid || '';
      if (ownerUid) {
        const existing = readUidCachedOrders(ownerUid);
        const hasExisting = existing.some(o => o.orderCode === data.order.orderCode);
        const updated = hasExisting
          ? existing.map(o => (o.orderCode === data.order.orderCode ? data.order : o))
          : [data.order, ...existing];
        writeUidCachedOrders(ownerUid, updated);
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

  // Merge persistent webhook logs from Firestore
  try {
    const whSnap = await getDocs(collection(db, 'sepayWebhooks'));
    const firestoreWebhooks = whSnap.docs.map(d => d.data() as SepayWebhookLog);
    const whMap = new Map<string, SepayWebhookLog>();
    for (const w of [...(data.webhooks || []), ...firestoreWebhooks]) {
      if (!w || !w.id) continue;
      whMap.set(w.id, w);
    }
    data.webhooks = Array.from(whMap.values()).sort((a, b) =>
      new Date(b.receivedAt || 0).getTime() - new Date(a.receivedAt || 0).getTime()
    );
  } catch (fsErr) {
    console.warn('Admin Firestore webhooks merge warning:', fsErr);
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
  userApiToken?: string;
  clearApiKey?: boolean;
  clearHmacSecret?: boolean;
  clearOauthClientSecret?: boolean;
  clearUserApiToken?: boolean;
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

export async function testAdminSepayApiToken(
  userApiToken?: string
): Promise<SepayApiTokenTestResult> {
  const headers = await getAuthHeaders();
  const body = userApiToken && userApiToken.trim() ? { userApiToken: userApiToken.trim() } : {};
  const resp = await fetch('/api/sepay/admin-test-api-token', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  return parseJsonResponse<SepayApiTokenTestResult>(resp);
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
  const data = await parseJsonResponse<SepayWebhookTestResult>(resp);
  if (data?.transactionId) {
    try {
      const testLog: SepayWebhookLog = {
        id: `wh_${Date.now()}_test`,
        sepayTransactionId: data.transactionId,
        gateway: data.webhookPayload?.gateway || 'MBBank',
        transactionDate: data.testedAtVn || new Date().toISOString(),
        accountNumber: data.webhookPayload?.accountNumber || '',
        subAccount: data.webhookPayload?.subAccount || null,
        code: data.webhookPayload?.code || null,
        content: data.webhookPayload?.content || '',
        transferType: data.webhookPayload?.transferType || 'in',
        transferAmount: data.webhookPayload?.transferAmount || 0,
        accumulated: data.webhookPayload?.accumulated || 0,
        referenceCode: data.webhookPayload?.referenceCode || '',
        description: data.webhookPayload?.description || '',
        matchedOrderCode: data.webhookPayload?.code || '',
        matchStatus: data.statusCode === 200 ? 'matched_paid' : 'unmatched',
        authMethod: data.authTypeUsed || 'admin_manual_test',
        receivedAt: data.testedAt || new Date().toISOString(),
      };
      await setDoc(doc(db, 'sepayWebhooks', testLog.id), testLog, { merge: true });
    } catch {}
  }
  return data;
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
    const ownerUid = auth.currentUser?.uid || '';
    if (ownerUid) {
      const existing = readUidCachedOrders(ownerUid);
      writeUidCachedOrders(ownerUid, existing.filter(o => o.orderCode !== orderCode));
    } else {
      purgeLegacyOrdersCache();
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
  const data = await parseJsonResponse<any>(resp);
  try {
    if (params.clearAll) {
      const snap = await getDocs(collection(db, 'sepayWebhooks'));
      await Promise.all(snap.docs.map(d => deleteDoc(d.ref)));
    } else if (params.id) {
      await deleteDoc(doc(db, 'sepayWebhooks', params.id));
    }
  } catch {}
  return data;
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
