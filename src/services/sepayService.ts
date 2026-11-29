import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
  deleteDoc,
  orderBy,
} from 'firebase/firestore';
import { auth, db } from '../firebase/config';

function stripUndefined<T>(val: T): T {
  return JSON.parse(JSON.stringify(val));
}
import type {
  PaymentOrder,
  SepayAdminConfig,
  SepayApiTokenTestResult,
  SepayAuthType,
  SepayBankTemplate,
  SepayPublicConfig,
  SepayVoucherConfig,
  SepayWebhookLog,
  UserClaimedVoucher,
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
  voucherCode?: string;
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

export async function fetchMyVouchers(): Promise<{
  ok: true;
  vouchers: SepayVoucherConfig[];
  claimed: UserClaimedVoucher[];
  serverTimeVn: string;
  serverDateVn: string;
  serverHhmmVn: string;
}> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/sepay/vouchers', {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  return parseJsonResponse(resp);
}

export async function claimSepayVoucher(params: {
  voucherId?: string;
  code?: string;
}): Promise<{
  ok: true;
  claim: UserClaimedVoucher;
  claimed: UserClaimedVoucher[];
  vouchers: SepayVoucherConfig[];
}> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/sepay/claim-voucher', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  return parseJsonResponse(resp);
}

export async function applyVoucherToOrder(params: {
  orderCode: string;
  voucherCode: string;
}): Promise<{
  ok: true;
  order: PaymentOrder;
  claimed: UserClaimedVoucher[];
}> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/sepay/apply-voucher', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = await parseJsonResponse<{
    ok: true;
    order: PaymentOrder;
    claimed: UserClaimedVoucher[];
  }>(resp);
  if (data?.order) {
    try {
      await setDoc(doc(db, 'paymentOrders', data.order.orderCode), {
        ...data.order,
        updatedAt: new Date().toISOString(),
      }, { merge: true });
      const ownerUid = data.order.uid || auth.currentUser?.uid || '';
      if (ownerUid) {
        const existing = readUidCachedOrders(ownerUid);
        const updated = existing.some(o => o.orderCode === data.order.orderCode)
          ? existing.map(o => (o.orderCode === data.order.orderCode ? data.order : o))
          : [data.order, ...existing];
        writeUidCachedOrders(ownerUid, updated);
      }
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

export async function syncSepayConfigToFirebase(): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const headers = await getAuthHeaders();
    const [exportRes, pubCfg] = await Promise.all([
      fetch('/api/sepay/admin-backup-export', {
        method: 'GET',
        headers,
        cache: 'no-store',
      })
        .then(r => r.json().catch(() => null))
        .catch(() => null),
      fetchPublicSepayConfig().catch(() => null),
    ]);

    const nowIso = new Date().toISOString();
    if (exportRes?.ok && exportRes?.record) {
      await setDoc(
        doc(db, 'adminSepayState', 'config'),
        stripUndefined({
          id: 'config',
          config: exportRes.record.config || {},
          vips: exportRes.record.vips || {},
          claimedVouchers: exportRes.record.claimedVouchers || {},
          updatedAt: nowIso,
          updatedBy: auth.currentUser?.email || auth.currentUser?.uid || 'admin',
        }),
        { merge: true }
      );
    }

    if (pubCfg) {
      await setDoc(
        doc(db, 'systemSettings', 'general'),
        stripUndefined({
          sepayConfig: pubCfg,
          updatedAt: nowIso,
        }),
        { merge: true }
      );
    }
  } catch (err) {
    console.warn('Sync SePay config to Firebase non-blocking warning:', err);
  }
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
  let data = await parseJsonResponse<{
    ok: true;
    config: SepayAdminConfig;
    orders: PaymentOrder[];
    webhooks: SepayWebhookLog[];
    vips: SepayVipRecord[];
  }>(resp);

  // Merge Firestore paymentOrders & sepayWebhooks + auto-hydrate backend if cold-started
  let firestoreOrders: PaymentOrder[] = [];
  let firestoreWebhooks: SepayWebhookLog[] = [];
  let firestoreAdminState: Record<string, any> | null = null;

  try {
    const [ordSnap, whSnap, cfgSnap] = await Promise.all([
      getDocs(collection(db, 'paymentOrders')).catch(() => null),
      getDocs(collection(db, 'sepayWebhooks')).catch(() => null),
      getDoc(doc(db, 'adminSepayState', 'config')).catch(() => null),
    ]);
    if (ordSnap) firestoreOrders = ordSnap.docs.map(d => d.data() as PaymentOrder);
    if (whSnap) firestoreWebhooks = whSnap.docs.map(d => d.data() as SepayWebhookLog);
    if (cfgSnap && cfgSnap.exists()) firestoreAdminState = cfgSnap.data() as Record<string, any>;
  } catch (fsErr) {
    console.warn('Admin Firestore preload warning:', fsErr);
  }

  const serverMissingSecrets =
    !data.config.hasApiKey &&
    !data.config.hasHmacSecret &&
    !data.config.hasOauthClientSecret &&
    !data.config.hasUserApiToken;
  const serverMissingOrders = (data.orders || []).length < firestoreOrders.length;
  const serverMissingWebhooks = (data.webhooks || []).length < firestoreWebhooks.length;

  if (
    firestoreAdminState ||
    serverMissingOrders ||
    serverMissingWebhooks
  ) {
    if (serverMissingSecrets || serverMissingOrders || serverMissingWebhooks) {
      try {
        const hydrateRes = await fetch('/api/sepay/admin-backup-restore', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            mergeOnly: true,
            record: {
              ...(firestoreAdminState?.config ? { config: firestoreAdminState.config } : {}),
              ...(firestoreAdminState?.vips ? { vips: firestoreAdminState.vips } : {}),
              ...(firestoreAdminState?.claimedVouchers
                ? { claimedVouchers: firestoreAdminState.claimedVouchers }
                : {}),
              orders: firestoreOrders,
              webhooks: firestoreWebhooks,
            },
          }),
        });
        if (hydrateRes.ok) {
          const refreshed = await fetch('/api/sepay/admin-state', {
            method: 'GET',
            headers,
            cache: 'no-store',
          });
          if (refreshed.ok) {
            data = await parseJsonResponse(refreshed);
          }
        }
      } catch {}
    }
  }

  const orderMap = new Map<string, PaymentOrder>();
  for (const ord of [...(data.orders || []), ...firestoreOrders]) {
    if (!ord || !ord.orderCode) continue;
    const existing = orderMap.get(ord.orderCode);
    if (!existing || (ord.status === 'paid' && existing.status !== 'paid')) {
      orderMap.set(ord.orderCode, ord);
    }
  }
  data.orders = Array.from(orderMap.values()).sort(
    (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  );

  // Sync any server orders missing in Firestore back to Firestore
  const fsOrderCodes = new Set(firestoreOrders.map(o => o.orderCode));
  for (const ord of data.orders) {
    if (ord.orderCode && !fsOrderCodes.has(ord.orderCode)) {
      void setDoc(doc(db, 'paymentOrders', ord.orderCode), stripUndefined(ord), { merge: true }).catch(() => {});
    }
  }

  const whMap = new Map<string, SepayWebhookLog>();
  for (const w of [...(data.webhooks || []), ...firestoreWebhooks]) {
    if (!w || !w.id) continue;
    whMap.set(w.id, w);
  }
  data.webhooks = Array.from(whMap.values()).sort(
    (a, b) => new Date(b.receivedAt || 0).getTime() - new Date(a.receivedAt || 0).getTime()
  );

  // Sync any server webhooks missing in Firestore back to Firestore
  const fsWhIds = new Set(firestoreWebhooks.map(w => w.id));
  for (const w of data.webhooks) {
    if (w.id && !fsWhIds.has(w.id)) {
      void setDoc(doc(db, 'sepayWebhooks', w.id), stripUndefined(w), { merge: true }).catch(() => {});
    }
  }

  return data;
}

export async function exportSepayServerConfigForBackup(): Promise<any[]> {
  if (!auth.currentUser) return [];
  const headers = await getAuthHeaders();
  let serverRecord: Record<string, any> | null = null;
  try {
    const res = await fetch('/api/sepay/admin-backup-export', {
      method: 'GET',
      headers,
      cache: 'no-store',
    });
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) {
      const json = await res.json().catch(() => null);
      if (json?.ok && json?.record) {
        serverRecord = json.record;
      }
    }
  } catch {}

  let fsAdminState: Record<string, any> | null = null;
  let fsOrders: PaymentOrder[] = [];
  let fsWebhooks: SepayWebhookLog[] = [];
  try {
    const [cfgSnap, ordSnap, whSnap] = await Promise.all([
      getDoc(doc(db, 'adminSepayState', 'config')).catch(() => null),
      getDocs(collection(db, 'paymentOrders')).catch(() => null),
      getDocs(collection(db, 'sepayWebhooks')).catch(() => null),
    ]);
    if (cfgSnap && cfgSnap.exists()) fsAdminState = cfgSnap.data() as Record<string, any>;
    if (ordSnap) fsOrders = ordSnap.docs.map(d => d.data() as PaymentOrder);
    if (whSnap) fsWebhooks = whSnap.docs.map(d => d.data() as SepayWebhookLog);
  } catch {}

  if (!serverRecord && !fsAdminState && fsOrders.length === 0 && fsWebhooks.length === 0) {
    return [];
  }

  const mergedConfig = {
    ...(fsAdminState?.config || {}),
    ...(serverRecord?.config || {}),
    apiKey: serverRecord?.config?.apiKey || fsAdminState?.config?.apiKey || '',
    hmacSecret: serverRecord?.config?.hmacSecret || fsAdminState?.config?.hmacSecret || '',
    oauthClientId: serverRecord?.config?.oauthClientId || fsAdminState?.config?.oauthClientId || '',
    oauthClientSecret:
      serverRecord?.config?.oauthClientSecret || fsAdminState?.config?.oauthClientSecret || '',
    userApiToken: serverRecord?.config?.userApiToken || fsAdminState?.config?.userApiToken || '',
  };

  const orderMap = new Map<string, PaymentOrder>();
  for (const o of [...fsOrders, ...(serverRecord?.orders || [])]) {
    if (!o?.orderCode) continue;
    const prev = orderMap.get(o.orderCode);
    if (!prev || (o.status === 'paid' && prev.status !== 'paid')) {
      orderMap.set(o.orderCode, o);
    }
  }
  const whMap = new Map<string, SepayWebhookLog>();
  for (const w of [...fsWebhooks, ...(serverRecord?.webhooks || [])]) {
    if (w?.id) whMap.set(w.id, w);
  }

  return [
    {
      id: 'default',
      config: mergedConfig,
      orders: Array.from(orderMap.values()),
      webhooks: Array.from(whMap.values()),
      vips: { ...(fsAdminState?.vips || {}), ...(serverRecord?.vips || {}) },
      claimedVouchers: {
        ...(fsAdminState?.claimedVouchers || {}),
        ...(serverRecord?.claimedVouchers || {}),
      },
      exportedAt: new Date().toISOString(),
    },
  ];
}

export async function restoreSepayServerConfigFromBackup(
  record: Record<string, any>
): Promise<boolean> {
  if (!auth.currentUser || !record) return false;
  let serverOk = false;
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/sepay/admin-backup-restore', {
      method: 'POST',
      headers,
      body: JSON.stringify({ record }),
    });
    serverOk = res.ok;
  } catch {
    serverOk = false;
  }

  // Always persist full admin state & public config into Firestore so backup survives cold starts
  try {
    const nowIso = new Date().toISOString();
    const cfg = record.config || {};
    await setDoc(
      doc(db, 'adminSepayState', 'config'),
      stripUndefined({
        id: 'config',
        config: cfg,
        vips: record.vips || {},
        claimedVouchers: record.claimedVouchers || {},
        updatedAt: nowIso,
        updatedBy: auth.currentUser?.email || auth.currentUser?.uid || 'admin',
      }),
      { merge: true }
    );

    const {
      apiKey: _a,
      hmacSecret: _h,
      oauthClientId: _oi,
      oauthClientSecret: _os,
      userApiToken: _u,
      authType: _at,
      ...publicSafeCfg
    } = cfg;
    void _a;
    void _h;
    void _oi;
    void _os;
    void _u;
    void _at;

    const verifiedUids = Object.values((record.vips || {}) as Record<string, any>)
      .filter((v: any) => Boolean(v?.isVip && v?.uid))
      .map((v: any) => String(v.uid));

    await setDoc(
      doc(db, 'systemSettings', 'general'),
      stripUndefined({
        sepayConfig: {
          ...publicSafeCfg,
          verifiedUids,
          updatedAt: nowIso,
        },
        updatedAt: nowIso,
      }),
      { merge: true }
    );

    if (Array.isArray(record.orders)) {
      await Promise.all(
        record.orders.map((ord: any) =>
          ord?.orderCode
            ? setDoc(doc(db, 'paymentOrders', ord.orderCode), stripUndefined(ord), {
                merge: true,
              }).catch(() => {})
            : Promise.resolve()
        )
      );
    }
    if (Array.isArray(record.webhooks)) {
      await Promise.all(
        record.webhooks.map((wh: any) =>
          wh?.id
            ? setDoc(doc(db, 'sepayWebhooks', wh.id), stripUndefined(wh), { merge: true }).catch(
                () => {}
              )
            : Promise.resolve()
        )
      );
    }
    return true;
  } catch {
    return serverOk;
  }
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
  vouchers?: SepayVoucherConfig[];
}): Promise<SepayAdminConfig> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/sepay/admin-config', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse<{ ok: true; config: SepayAdminConfig }>(resp);
  await syncSepayConfigToFirebase();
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

export async function createAdminBatchCustomPaymentOrders(payload: {
  targets: Array<{ uid: string; userName: string; userEmail?: string }>;
  packageId?: string;
  packageName: string;
  orderType: 'vip_package' | 'custom_order';
  amountVnd: number;
  durationDays?: number;
  description?: string;
  adminNote?: string;
  orderCode?: string;
}): Promise<{ orders: PaymentOrder[]; count: number }> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/sepay/admin-orders', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse<{
    ok: true;
    order: PaymentOrder;
    orders?: PaymentOrder[];
    count?: number;
  }>(resp);
  const created = Array.isArray(data?.orders) && data.orders.length > 0
    ? data.orders
    : data?.order
    ? [data.order]
    : [];
  if (created.length > 0) {
    await Promise.all(
      created.map(ord =>
        setDoc(
          doc(db, 'paymentOrders', ord.orderCode),
          {
            ...ord,
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        ).catch(() => {})
      )
    );
  }
  return {
    orders: created,
    count: data?.count ?? created.length,
  };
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
      if (data.paid || data.order.status === 'paid') {
        void syncSepayConfigToFirebase();
      }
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
  void syncSepayConfigToFirebase();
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
    void syncSepayConfigToFirebase();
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
  if (data?.order) {
    try {
      await setDoc(doc(db, 'paymentOrders', data.order.orderCode), stripUndefined(data.order), {
        merge: true,
      });
      void syncSepayConfigToFirebase();
    } catch {}
  }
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
  const data = await parseJsonResponse<{
    ok: true;
    sandbox: true;
    order: PaymentOrder;
    vipStatus: VipStatusInfo;
  }>(resp);
  if (data?.order) {
    try {
      await setDoc(doc(db, 'paymentOrders', data.order.orderCode), stripUndefined(data.order), {
        merge: true,
      });
      void syncSepayConfigToFirebase();
    } catch {}
  }
  return data;
}
