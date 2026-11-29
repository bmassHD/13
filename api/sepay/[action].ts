import crypto from 'node:crypto';
import dns from 'node:dns';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type SepayAuthType = 'api_key' | 'hmac_sha256' | 'oauth2' | 'none';
export type SepayBankTemplate = 'compact' | 'qronly' | 'default' | 'standee';
export type SepayOrderStatus = 'pending' | 'paid' | 'underpaid' | 'cancelled';

export interface VipPackageConfig {
  id: string;
  name: string;
  subtitle?: string;
  priceVnd: number;
  durationDays: number;
  badgeText?: string;
  isPopular?: boolean;
  isActive: boolean;
  features: string[];
}

export type SepayVoucherDiscountType = 'percent' | 'fixed_vnd';
export type SepayVoucherAppliesTo = 'all' | 'vip_package' | 'custom_order';

export interface SepayVoucherConfig {
  id: string;
  code: string;
  name: string;
  description: string;
  discountType: SepayVoucherDiscountType;
  discountValue: number;
  maxDiscountVnd?: number;
  minOrderAmountVnd?: number;
  claimStartTime: string;
  claimEndTime: string;
  validFrom?: string;
  validTo?: string;
  appliesTo: SepayVoucherAppliesTo;
  usageLimit?: number;
  claimedCount?: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface UserClaimedVoucher {
  id: string;
  uid: string;
  voucherId: string;
  code: string;
  name: string;
  description: string;
  discountType: SepayVoucherDiscountType;
  discountValue: number;
  maxDiscountVnd?: number;
  minOrderAmountVnd?: number;
  appliesTo: SepayVoucherAppliesTo;
  claimedAt: string;
  usedOrderCode?: string;
  usedAt?: string;
}

export interface SepayPublicConfig {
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
  qrTemplate?: SepayBankTemplate;
  packages: VipPackageConfig[];
  vouchers?: SepayVoucherConfig[];
  verifiedUids?: string[];
  updatedAt?: string;
}

export interface SepayAdminConfig extends SepayPublicConfig {
  authType: SepayAuthType;
  hasApiKey?: boolean;
  apiKeyMasked?: string;
  hasHmacSecret?: boolean;
  hmacSecretMasked?: string;
  oauthClientId?: string;
  hasOauthClientSecret?: boolean;
  oauthClientSecretMasked?: string;
  hasUserApiToken?: boolean;
  userApiTokenMasked?: string;
  userApiTokenSource?: 'env' | 'config' | 'none';
}

export interface SepayApiTokenTestResult {
  ok: true;
  message: string;
  tokenSource: 'input' | 'config' | 'env';
  transactionCount: number;
  sampleTransactions: Array<{
    id: string | number;
    bank: string;
    amount: number;
    date: string;
    content: string;
  }>;
  bankAccounts: Array<{
    id: string | number;
    bankCode: string;
    bankName: string;
    accountNumber: string;
    accountHolder: string;
  }>;
}

export interface PaymentOrder {
  id: string;
  orderCode: string;
  uid: string;
  userEmail?: string;
  userName: string;
  packageId: string;
  packageName: string;
  orderType: 'vip_package' | 'custom_order';
  amountVnd: number;
  originalAmountVnd?: number;
  discountVnd?: number;
  appliedVoucherCode?: string;
  appliedVoucherName?: string;
  currency: 'VND';
  status: SepayOrderStatus;
  description: string;
  customAmountConfiguredByAdmin?: boolean;
  durationDays?: number;
  sepayTransactionId?: string | number;
  sepayReferenceCode?: string;
  sepayGateway?: string;
  paidAmountVnd?: number;
  paidAt?: string;
  adminNote?: string;
  qrUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SepayWebhookLog {
  id: string;
  sepayTransactionId: number;
  gateway: string;
  transactionDate: string;
  accountNumber: string;
  subAccount?: string | null;
  code?: string | null;
  content: string;
  transferType: 'in' | 'out';
  transferAmount: number;
  accumulated?: number;
  referenceCode?: string;
  description?: string;
  matchedOrderCode?: string;
  matchStatus:
    | 'matched_paid'
    | 'underpaid'
    | 'unmatched'
    | 'ignored_out'
    | 'duplicate_ignored';
  authMethod: string;
  receivedAt: string;
}

export interface VipStatusInfo {
  isVip: boolean;
  vipTier?: string;
  vipPackageName?: string;
  vipActivatedAt?: string;
  vipExpiresAt?: string;
  vipOrderCode?: string;
  source?: 'sepay' | 'admin' | 'none';
}

export const config = {
  api: {
    bodyParser: false,
  },
};

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(MODULE_DIR, '..', '..');

const CONFIG_FILE = path.resolve(ROOT_DIR, '.sepay-config.json');
const ORDERS_FILE = path.resolve(ROOT_DIR, '.sepay-orders.json');
const WEBHOOKS_FILE = path.resolve(ROOT_DIR, '.sepay-webhooks.json');
const VIPS_FILE = path.resolve(ROOT_DIR, '.sepay-vips.json');
const VOUCHERS_FILE = path.resolve(ROOT_DIR, '.sepay-vouchers.json');

const BOOTSTRAP_ADMIN_EMAILS = [
  'sonlyhongduc@gmail.com',
  'sonlyhongduc2003@gmail.com',
  'tytvtd@gmail.com',
  'bmassk3@gmail.com',
];

const DEFAULT_WEBHOOK_URL = 'https://tyt.slhd.id.vn/hooks/sepay-payment';

const RESERVED_WEBHOOK_PATH_PREFIXES = [
  '/api/sepay/',
  '/api/auth/',
  '/api/bhxh/',
  '/api/tools/',
  '/api/ai/',
  '/api/admin/',
  '/api/citizen-lookup',
  '/api/health',
  '/api/diagnostics',
  '/api/image-proxy',
  '/api/file-proxy',
  '/api/facebook-preview',
  '/api/app-metadata',
  '/api/health-news-rss',
  '/oauth/',
  '/src/',
  '/assets/',
  '/node_modules/',
  '/@',
];

function isReservedWebhookPath(cleanPath: string): boolean {
  if (cleanPath === '/api/sepay/webhook-hook') return false;
  return RESERVED_WEBHOOK_PATH_PREFIXES.some(
    prefix => cleanPath === prefix.replace(/\/+$/, '') || cleanPath.startsWith(prefix)
  );
}

function normalizeConfiguredWebhookUrl(raw: unknown): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return DEFAULT_WEBHOOK_URL;
  if (/^(javascript|data|vbscript):/i.test(trimmed)) {
    throw new Error('Webhook URL không hợp lệ.');
  }
  if (trimmed.startsWith('/')) {
    const cleanPath = trimmed.replace(/\/+$/, '') || '/';
    if (cleanPath === '/') {
      throw new Error('Webhook URL không được trỏ vào đường dẫn gốc "/".');
    }
    if (isReservedWebhookPath(cleanPath)) {
      throw new Error(
        'Đường dẫn Webhook URL trùng với endpoint hệ thống. Vui lòng chọn đường dẫn khác (ví dụ: /hooks/sepay-payment hoặc /api/sepay/webhook-hook).'
      );
    }
    return cleanPath;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      'Webhook URL phải là URL hợp lệ (ví dụ: https://domain/hooks/sepay-payment) hoặc đường dẫn bắt đầu bằng "/".'
    );
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Webhook URL chỉ hỗ trợ giao thức http:// hoặc https://.');
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '') || '/';
  if (cleanPath === '/') {
    throw new Error('Webhook URL cần có đường dẫn cụ thể (ví dụ: https://domain/hooks/sepay-payment).');
  }
  if (isReservedWebhookPath(cleanPath)) {
    throw new Error(
      'Đường dẫn Webhook URL trùng với endpoint hệ thống. Vui lòng chọn đường dẫn khác (ví dụ: /hooks/sepay-payment hoặc /api/sepay/webhook-hook).'
    );
  }
  return `${parsed.origin}${cleanPath}${parsed.search}`;
}

function extractWebhookPathname(rawUrl?: string | null): string | null {
  const s = String(rawUrl || '').trim();
  if (!s) return null;
  try {
    const pathname = s.startsWith('/') ? s.split('?')[0] : new URL(s).pathname;
    const clean = pathname.replace(/\/+$/, '') || '/';
    if (clean === '/') return null;
    if (isReservedWebhookPath(clean)) {
      return null;
    }
    return clean;
  } catch {
    return null;
  }
}

function getConfiguredWebhookPaths(): string[] {
  const cfg = getStore().config;
  const set = new Set<string>([
    '/hooks/sepay-payment',
    '/api/hooks/sepay-payment',
    '/api/sepay/webhook-hook',
  ]);
  const customPath = extractWebhookPathname(cfg.webhookUrl);
  if (customPath) {
    set.add(customPath);
    if (customPath.startsWith('/hooks/')) {
      set.add(`/api${customPath}`);
    } else if (customPath.startsWith('/api/hooks/')) {
      set.add(customPath.slice(4));
    }
  }
  return Array.from(set);
}

const DEFAULT_VIP_PACKAGES: VipPackageConfig[] = [
  {
    id: 'account_verify',
    name: 'Xác Minh Tài Khoản Chính Thức (Verified)',
    subtitle: 'Cấp trạng thái Tick Xanh Verified chính thức cho tài khoản Cá nhân hoặc Doanh nghiệp / Tổ chức',
    priceVnd: 50000,
    durationDays: 365,
    badgeText: 'Tick Xanh Verified',
    isPopular: true,
    isActive: true,
    features: [
      'Chứng minh là người thật đã được xác minh (hiển thị Tick Xanh Verified trên toàn hệ thống)',
    ],
  },
];

interface StoredSepayConfig extends SepayPublicConfig {
  authType: SepayAuthType;
  apiKey?: string;
  hmacSecret?: string;
  oauthClientId?: string;
  oauthClientSecret?: string;
  userApiToken?: string;
}

interface StoredVipRecord {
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

interface SepayStore {
  config: StoredSepayConfig;
  orders: PaymentOrder[];
  webhooks: SepayWebhookLog[];
  vips: Record<string, StoredVipRecord>;
  claimedVouchers: Record<string, UserClaimedVoucher[]>;
}

const globalForSepay = globalThis as typeof globalThis & {
  __tytSepayStore?: SepayStore;
};

function getEffectiveFilePath(filePath: string): string {
  if (process.env.VERCEL) {
    return path.resolve('/tmp', path.basename(filePath));
  }
  return filePath;
}

function readJsonFile<T>(filePath: string): T | null {
  try {
    const primary = getEffectiveFilePath(filePath);
    if (fs.existsSync(primary)) {
      const raw = fs.readFileSync(primary, 'utf-8');
      if (raw.trim()) return JSON.parse(raw) as T;
    }
    if (primary !== filePath && fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      if (raw.trim()) return JSON.parse(raw) as T;
    }
    return null;
  } catch {
    return null;
  }
}

function writeJsonFile(filePath: string, data: unknown): void {
  try {
    const target = getEffectiveFilePath(filePath);
    fs.writeFileSync(target, JSON.stringify(data, null, 2), 'utf-8');
  } catch {
    // Ignore write failures on read-only serverless file systems
  }
}

function normalizeOrderPrefix(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 5);
  return cleaned.length >= 2 ? cleaned : 'TYT';
}

function normalizeSuffixBounds(
  minRaw: unknown,
  maxRaw: unknown
): { minLen: number; maxLen: number } {
  const minLen = Math.max(2, Math.min(8, Math.round(Number(minRaw) || 2)));
  const maxLen = Math.max(minLen, Math.min(8, Math.round(Number(maxRaw) || 8)));
  return { minLen, maxLen };
}

function buildDefaultConfig(): StoredSepayConfig {
  const envApiKey = String(process.env.SEPAY_WEBHOOK_API_KEY || '').trim();
  const envHmacSecret = String(process.env.SEPAY_HMAC_SECRET || '').trim();
  const envOauthClientId = String(process.env.SEPAY_OAUTH_CLIENT_ID || '').trim();
  const envOauthClientSecret = String(process.env.SEPAY_OAUTH_CLIENT_SECRET || '').trim();
  return {
    enabled: true,
    bankCode: 'MBBank',
    bankName: 'MB Bank (Ngân hàng Quân Đội)',
    accountNumber: '0399998888',
    accountHolder: 'TRAM Y TE CO SO SLHD',
    subAccount: '',
    orderPrefix: 'TYT',
    orderSuffixMinLength: 2,
    orderSuffixMaxLength: 8,
    orderSuffixType: 'integer',
    webhookUrl: DEFAULT_WEBHOOK_URL,
    qrTemplate: 'compact',
    packages: DEFAULT_VIP_PACKAGES.map(p => ({ ...p, features: [...p.features] })),
    authType: envHmacSecret
      ? 'hmac_sha256'
      : envApiKey
      ? 'api_key'
      : envOauthClientId && envOauthClientSecret
      ? 'oauth2'
      : 'none',
    apiKey: envApiKey || '',
    hmacSecret: envHmacSecret || '',
    oauthClientId: envOauthClientId || '',
    oauthClientSecret: envOauthClientSecret || '',
    userApiToken: '',
    vouchers: [],
    updatedAt: new Date().toISOString(),
  };
}

function normalizeQrTemplate(raw: unknown): SepayBankTemplate {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'qronly' || val === 'qr_only') return 'qronly';
  if (val === 'standee' || val === 'print') return 'standee';
  if (val === 'default' || val === 'standard') return 'default';
  if (val === 'compact' || val === 'compact2') return 'compact';
  return 'compact';
}

function normalizeVoucherCode(raw: unknown): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
}

function normalizeHhmm(raw: unknown, fallback: string): string {
  const val = String(raw || '').trim();
  const match = val.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallback;
  const h = Math.max(0, Math.min(23, Number(match[1])));
  const m = Math.max(0, Math.min(59, Number(match[2])));
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function parseHhmmMinutes(hhmm: string): number {
  const match = String(hhmm || '').match(/^(\d{2}):(\d{2})$/);
  if (!match) return 0;
  return Number(match[1]) * 60 + Number(match[2]);
}

function getVietnamClockInfo(now: Date = new Date()): {
  dateStr: string;
  hhmm: string;
  minutesOfDay: number;
  fullText: string;
} {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  const hour = map.hour === '24' ? '00' : map.hour || '00';
  const minute = map.minute || '00';
  const dateStr = `${map.year}-${map.month}-${map.day}`;
  const hhmm = `${hour}:${minute}`;
  return {
    dateStr,
    hhmm,
    minutesOfDay: Number(hour) * 60 + Number(minute),
    fullText: `${dateStr} ${hhmm}:${map.second || '00'}`,
  };
}

function normalizeVouchersList(raw: unknown): SepayVoucherConfig[] {
  if (!Array.isArray(raw)) return [];
  const seenCodes = new Set<string>();
  const out: SepayVoucherConfig[] = [];
  for (let i = 0; i < raw.length && out.length < 40; i++) {
    const item = raw[i] as any;
    if (!item || typeof item !== 'object') continue;
    const code = normalizeVoucherCode(item.code || `UUDAI${i + 1}`);
    if (!code || code.length < 2 || seenCodes.has(code)) continue;
    seenCodes.add(code);
    const discountType: SepayVoucherDiscountType =
      item.discountType === 'fixed_vnd' ? 'fixed_vnd' : 'percent';
    const rawVal = Number(item.discountValue) || 0;
    const discountValue =
      discountType === 'percent'
        ? Math.max(1, Math.min(99, Math.round(rawVal || 10)))
        : Math.max(1000, Math.round(rawVal || 5000));
    const maxDiscountVnd =
      item.maxDiscountVnd !== undefined && Number(item.maxDiscountVnd) > 0
        ? Math.max(1000, Math.round(Number(item.maxDiscountVnd)))
        : undefined;
    const minOrderAmountVnd =
      item.minOrderAmountVnd !== undefined && Number(item.minOrderAmountVnd) > 0
        ? Math.max(0, Math.round(Number(item.minOrderAmountVnd)))
        : undefined;
    const usageLimit =
      item.usageLimit !== undefined && Number(item.usageLimit) > 0
        ? Math.round(Number(item.usageLimit))
        : undefined;
    const appliesTo: SepayVoucherAppliesTo =
      item.appliesTo === 'vip_package' || item.appliesTo === 'custom_order'
        ? item.appliesTo
        : 'all';
    const nowIso = new Date().toISOString();
    out.push({
      id: String(item.id || `voucher_${code.toLowerCase()}`).trim().slice(0, 64),
      code,
      name: String(item.name || `Ưu đãi ${code}`).trim().slice(0, 120),
      description: String(item.description || '').trim().slice(0, 300),
      discountType,
      discountValue,
      ...(maxDiscountVnd ? { maxDiscountVnd } : {}),
      ...(minOrderAmountVnd ? { minOrderAmountVnd } : {}),
      claimStartTime: normalizeHhmm(item.claimStartTime, '00:00'),
      claimEndTime: normalizeHhmm(item.claimEndTime, '23:59'),
      ...(item.validFrom ? { validFrom: String(item.validFrom).trim().slice(0, 10) } : {}),
      ...(item.validTo ? { validTo: String(item.validTo).trim().slice(0, 10) } : {}),
      appliesTo,
      ...(usageLimit ? { usageLimit } : {}),
      isActive: item.isActive !== false,
      createdAt: item.createdAt ? String(item.createdAt) : nowIso,
      updatedAt: nowIso,
    });
  }
  return out;
}

function countVoucherClaims(store: SepayStore, voucherId: string, code: string): number {
  let count = 0;
  for (const list of Object.values(store.claimedVouchers || {})) {
    if (!Array.isArray(list)) continue;
    for (const c of list) {
      if (c.voucherId === voucherId || c.code === code) count++;
    }
  }
  return count;
}

function isVoucherInClaimWindow(voucher: SepayVoucherConfig, now: Date = new Date()): {
  allowed: boolean;
  reason?: string;
} {
  if (!voucher.isActive) {
    return { allowed: false, reason: 'Voucher hiện đang tạm ngưng bởi Quản trị viên.' };
  }
  const vn = getVietnamClockInfo(now);
  if (voucher.validFrom && vn.dateStr < voucher.validFrom) {
    return {
      allowed: false,
      reason: `Voucher chỉ bắt đầu mở nhận từ ngày ${voucher.validFrom}.`,
    };
  }
  if (voucher.validTo && vn.dateStr > voucher.validTo) {
    return {
      allowed: false,
      reason: `Voucher đã hết hạn nhận từ sau ngày ${voucher.validTo}.`,
    };
  }
  const startStr = normalizeHhmm(voucher.claimStartTime, '00:00');
  const endStr = normalizeHhmm(voucher.claimEndTime, '23:59');
  const startMin = parseHhmmMinutes(startStr);
  const endMin = parseHhmmMinutes(endStr);
  const inWindow =
    startMin <= endMin
      ? vn.minutesOfDay >= startMin && vn.minutesOfDay <= endMin
      : vn.minutesOfDay >= startMin || vn.minutesOfDay <= endMin;
  if (!inWindow) {
    return {
      allowed: false,
      reason: `Ngoài khung giờ nhận voucher (${startStr} – ${endStr} giờ Việt Nam, hiện tại là ${vn.hhmm}).`,
    };
  }
  return { allowed: true };
}

function computeVoucherDiscount(params: {
  originalAmountVnd: number;
  discountType: SepayVoucherDiscountType;
  discountValue: number;
  maxDiscountVnd?: number;
  minOrderAmountVnd?: number;
  appliesTo: SepayVoucherAppliesTo;
  orderType: 'vip_package' | 'custom_order';
}): { discountVnd: number; finalAmountVnd: number } {
  const original = Math.max(1000, Math.round(Number(params.originalAmountVnd) || 0));
  if (params.appliesTo !== 'all' && params.appliesTo !== params.orderType) {
    throw new Error('Voucher này không áp dụng cho loại đơn hàng đã chọn.');
  }
  if (params.minOrderAmountVnd && original < params.minOrderAmountVnd) {
    throw new Error(
      `Đơn hàng tối thiểu ${params.minOrderAmountVnd.toLocaleString('vi-VN')} đ mới được áp dụng voucher này.`
    );
  }
  let rawDiscount = 0;
  if (params.discountType === 'percent') {
    const pct = Math.max(1, Math.min(99, Number(params.discountValue) || 0));
    rawDiscount = Math.floor((original * pct) / 100);
    if (params.maxDiscountVnd && params.maxDiscountVnd > 0) {
      rawDiscount = Math.min(rawDiscount, params.maxDiscountVnd);
    }
  } else {
    rawDiscount = Math.max(0, Math.round(Number(params.discountValue) || 0));
  }
  const finalAmountVnd = Math.max(1000, original - rawDiscount);
  const discountVnd = Math.max(0, original - finalAmountVnd);
  return { discountVnd, finalAmountVnd };
}

function getStore(): SepayStore {
  if (globalForSepay.__tytSepayStore) {
    return globalForSepay.__tytSepayStore;
  }
  const storedCfg = readJsonFile<Partial<StoredSepayConfig>>(CONFIG_FILE);
  const defaultCfg = buildDefaultConfig();
  const legacyPkgIds = new Set(['vip_monthly', 'vip_yearly', 'vip_enterprise']);
  const hasStoredPackages = Array.isArray(storedCfg?.packages) && storedCfg.packages.length > 0;
  const isLegacyVipSet =
    hasStoredPackages && storedCfg!.packages!.every(pkg => legacyPkgIds.has(pkg.id));
  const suffixBounds = normalizeSuffixBounds(
    storedCfg?.orderSuffixMinLength,
    storedCfg?.orderSuffixMaxLength
  );

  const mergedCfg: StoredSepayConfig = {
    ...defaultCfg,
    ...(storedCfg || {}),
    qrTemplate: normalizeQrTemplate(storedCfg?.qrTemplate ?? defaultCfg.qrTemplate),
    webhookUrl: String(storedCfg?.webhookUrl || defaultCfg.webhookUrl).trim() || DEFAULT_WEBHOOK_URL,
    orderPrefix: normalizeOrderPrefix(storedCfg?.orderPrefix || defaultCfg.orderPrefix),
    orderSuffixMinLength: suffixBounds.minLen,
    orderSuffixMaxLength: suffixBounds.maxLen,
    orderSuffixType: 'integer',
    packages:
      hasStoredPackages && !isLegacyVipSet
        ? storedCfg!.packages!
        : defaultCfg.packages,
    apiKey: String(storedCfg?.apiKey || process.env.SEPAY_WEBHOOK_API_KEY || '').trim(),
    hmacSecret: String(storedCfg?.hmacSecret || process.env.SEPAY_HMAC_SECRET || '').trim(),
    oauthClientId: String(storedCfg?.oauthClientId || process.env.SEPAY_OAUTH_CLIENT_ID || '').trim(),
    oauthClientSecret: String(storedCfg?.oauthClientSecret || process.env.SEPAY_OAUTH_CLIENT_SECRET || '').trim(),
    userApiToken: String(storedCfg?.userApiToken || '').trim(),
    vouchers: normalizeVouchersList(storedCfg?.vouchers),
  };

  const storedOrders = readJsonFile<PaymentOrder[]>(ORDERS_FILE);
  const storedWebhooks = readJsonFile<SepayWebhookLog[]>(WEBHOOKS_FILE);
  const storedVips = readJsonFile<Record<string, StoredVipRecord>>(VIPS_FILE);
  const storedClaimedVouchers = readJsonFile<Record<string, UserClaimedVoucher[]>>(VOUCHERS_FILE);

  const store: SepayStore = {
    config: mergedCfg,
    orders: Array.isArray(storedOrders) ? storedOrders : [],
    webhooks: Array.isArray(storedWebhooks) ? storedWebhooks : [],
    vips: storedVips && typeof storedVips === 'object' ? storedVips : {},
    claimedVouchers:
      storedClaimedVouchers && typeof storedClaimedVouchers === 'object' ? storedClaimedVouchers : {},
  };

  globalForSepay.__tytSepayStore = store;
  return store;
}

function persistConfig(cfg: StoredSepayConfig): void {
  const store = getStore();
  store.config = cfg;
  writeJsonFile(CONFIG_FILE, cfg);
}

function persistOrders(orders: PaymentOrder[]): void {
  const store = getStore();
  store.orders = orders.slice(0, 500);
  writeJsonFile(ORDERS_FILE, store.orders);
}

function persistWebhooks(webhooks: SepayWebhookLog[]): void {
  const store = getStore();
  store.webhooks = webhooks.slice(0, 200);
  writeJsonFile(WEBHOOKS_FILE, store.webhooks);

  try {
    const fbCfg = readFirebaseServerConfig();
    const latest = webhooks[0];
    if (latest && fbCfg.projectId) {
      setFirestoreDocFields(fbCfg, 'sepayWebhooks', latest.id, {
        id: latest.id,
        sepayTransactionId: latest.sepayTransactionId || 0,
        gateway: latest.gateway || '',
        transactionDate: latest.transactionDate || '',
        accountNumber: latest.accountNumber || '',
        subAccount: latest.subAccount || '',
        code: latest.code || '',
        content: latest.content || '',
        transferType: latest.transferType || 'in',
        transferAmount: latest.transferAmount || 0,
        accumulated: latest.accumulated || 0,
        referenceCode: latest.referenceCode || '',
        description: latest.description || '',
        matchedOrderCode: latest.matchedOrderCode || '',
        matchStatus: latest.matchStatus || 'unmatched',
        authMethod: latest.authMethod || '',
        receivedAt: latest.receivedAt || new Date().toISOString(),
      }).catch(() => {});
    }
  } catch {}
}

function persistVips(vips: Record<string, StoredVipRecord>): void {
  const store = getStore();
  store.vips = vips;
  writeJsonFile(VIPS_FILE, store.vips);
}

function persistClaimedVouchers(claimedVouchers: Record<string, UserClaimedVoucher[]>): void {
  const store = getStore();
  store.claimedVouchers = claimedVouchers;
  writeJsonFile(VOUCHERS_FILE, store.claimedVouchers);
}

function releaseVoucherIfUnpaid(order: PaymentOrder): void {
  if (!order?.appliedVoucherCode || order.status === 'paid' || !order.uid) return;
  const store = getStore();
  const list = store.claimedVouchers[order.uid];
  if (!Array.isArray(list) || list.length === 0) return;
  let changed = false;
  const nextList = list.map(c => {
    if (c.usedOrderCode === order.orderCode) {
      changed = true;
      const { usedOrderCode: _o, usedAt: _u, ...rest } = c;
      return rest;
    }
    return c;
  });
  if (changed) {
    persistClaimedVouchers({
      ...store.claimedVouchers,
      [order.uid]: nextList,
    });
  }
}

function maskSecret(secret?: string): string {
  const s = String(secret || '').trim();
  if (!s) return '';
  if (s.length <= 6) return '••••••';
  return `${s.slice(0, 3)}••••••${s.slice(-3)}`;
}

function buildSepayQrUrl(params: {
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
  const template = normalizeQrTemplate(params.qrTemplate);
  const base = `https://qr.sepay.vn/img?acc=${acc}&bank=${bank}&amount=${amount}&des=${des}`;
  return template === 'default' ? base : `${base}&template=${encodeURIComponent(template)}`;
}

function normalizeVipStatusRecord(rec?: StoredVipRecord | null): VipStatusInfo {
  if (!rec || !rec.isVip) {
    return { isVip: false, source: 'none' };
  }
  const nowMs = Date.now();
  const expiresMs = rec.vipExpiresAt ? new Date(rec.vipExpiresAt).getTime() : 0;
  if (expiresMs && Number.isFinite(expiresMs) && expiresMs <= nowMs) {
    return {
      isVip: false,
      vipTier: rec.vipTier,
      vipPackageName: rec.vipPackageName,
      vipActivatedAt: rec.vipActivatedAt,
      vipExpiresAt: rec.vipExpiresAt,
      vipOrderCode: rec.vipOrderCode,
      source: rec.source,
    };
  }
  return {
    isVip: true,
    vipTier: rec.vipTier,
    vipPackageName: rec.vipPackageName,
    vipActivatedAt: rec.vipActivatedAt,
    vipExpiresAt: rec.vipExpiresAt,
    vipOrderCode: rec.vipOrderCode,
    source: rec.source,
  };
}

function getPublicSepayConfig(): SepayPublicConfig {
  const store = getStore();
  const cfg = store.config;
  const bounds = normalizeSuffixBounds(cfg.orderSuffixMinLength, cfg.orderSuffixMaxLength);
  const verifiedUids = Object.values(store.vips || {})
    .filter(rec => normalizeVipStatusRecord(rec).isVip)
    .map(rec => rec.uid)
    .filter(Boolean);
  const enrichedVouchers = (cfg.vouchers || []).map(v => ({
    ...v,
    claimedCount: countVoucherClaims(store, v.id, v.code),
  }));
  return {
    enabled: Boolean(cfg.enabled),
    bankCode: cfg.bankCode,
    bankName: cfg.bankName,
    accountNumber: cfg.accountNumber,
    accountHolder: cfg.accountHolder,
    ...(cfg.subAccount ? { subAccount: cfg.subAccount } : {}),
    orderPrefix: normalizeOrderPrefix(cfg.orderPrefix),
    orderSuffixMinLength: bounds.minLen,
    orderSuffixMaxLength: bounds.maxLen,
    orderSuffixType: 'integer',
    webhookUrl: cfg.webhookUrl || DEFAULT_WEBHOOK_URL,
    qrTemplate: normalizeQrTemplate(cfg.qrTemplate),
    packages: cfg.packages.map(p => ({ ...p, features: [...p.features] })),
    vouchers: enrichedVouchers,
    verifiedUids,
    updatedAt: cfg.updatedAt,
  };
}

function getEffectiveUserApiToken(cfg: StoredSepayConfig): {
  token: string;
  source: 'config' | 'env' | 'none';
} {
  const fromCfg = String(cfg.userApiToken || '').trim();
  if (fromCfg) return { token: fromCfg, source: 'config' };
  const fromEnv = String(process.env.SEPAY_USER_API_TOKEN || '').trim();
  if (fromEnv) return { token: fromEnv, source: 'env' };
  return { token: '', source: 'none' };
}

function getAdminSepayConfig(): SepayAdminConfig {
  const cfg = getStore().config;
  const effectiveApiKey = cfg.apiKey || String(process.env.SEPAY_WEBHOOK_API_KEY || '').trim();
  const effectiveHmac = cfg.hmacSecret || String(process.env.SEPAY_HMAC_SECRET || '').trim();
  const effectiveOauthClientId = cfg.oauthClientId || String(process.env.SEPAY_OAUTH_CLIENT_ID || '').trim();
  const effectiveOauthClientSecret =
    cfg.oauthClientSecret || String(process.env.SEPAY_OAUTH_CLIENT_SECRET || '').trim();
  const { token: effectiveUserApiToken, source: userApiTokenSource } = getEffectiveUserApiToken(cfg);
  return {
    ...getPublicSepayConfig(),
    authType: cfg.authType,
    hasApiKey: Boolean(effectiveApiKey),
    apiKeyMasked: maskSecret(effectiveApiKey),
    hasHmacSecret: Boolean(effectiveHmac),
    hmacSecretMasked: maskSecret(effectiveHmac),
    oauthClientId: effectiveOauthClientId,
    hasOauthClientSecret: Boolean(effectiveOauthClientSecret),
    oauthClientSecretMasked: maskSecret(effectiveOauthClientSecret),
    hasUserApiToken: Boolean(effectiveUserApiToken),
    userApiTokenMasked: maskSecret(effectiveUserApiToken),
    userApiTokenSource,
  };
}

interface FirebaseServerConfig {
  apiKey: string;
  projectId: string;
  firestoreDatabaseId: string;
}

function readFirebaseServerConfig(): FirebaseServerConfig {
  const envApiKey = String(
    process.env.FIREBASE_WEB_API_KEY ||
      process.env.FIREBASE_API_KEY ||
      process.env.VITE_FIREBASE_API_KEY ||
      ''
  ).trim();
  const envProjectId = String(
    process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || ''
  ).trim();
  const envDatabaseId = String(
    process.env.FIREBASE_DATABASE_ID || process.env.VITE_FIREBASE_DATABASE_ID || ''
  ).trim();

  let fileCfg: Partial<FirebaseServerConfig> = {};
  try {
    const candidates = [
      path.resolve(process.cwd(), 'firebase-applet-config.json'),
      path.resolve(ROOT_DIR, 'firebase-applet-config.json'),
      path.resolve(MODULE_DIR, '..', 'firebase-applet-config.json'),
    ];
    const cfgPath = candidates.find(p => fs.existsSync(p));
    if (cfgPath) {
      fileCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as Partial<FirebaseServerConfig>;
    }
  } catch {
    // ignore
  }

  return {
    apiKey: envApiKey || String(fileCfg.apiKey || '').trim(),
    projectId: envProjectId || String(fileCfg.projectId || '').trim(),
    firestoreDatabaseId:
      envDatabaseId || String(fileCfg.firestoreDatabaseId || '').trim() || '(default)',
  };
}

function extractBearerToken(req: any): string {
  const raw = String(req?.headers?.authorization || req?.headers?.Authorization || '').trim();
  if (!raw.toLowerCase().startsWith('bearer ')) return '';
  return raw.slice(7).trim();
}

interface VerifiedCaller {
  uid: string;
  email?: string;
  displayName?: string;
  idToken: string;
}

async function verifyAuthenticatedUser(req: any): Promise<VerifiedCaller> {
  const idToken = extractBearerToken(req);
  if (!idToken) {
    throw new Error('Vui lòng đăng nhập để thực hiện thao tác thanh toán.');
  }
  const fbCfg = readFirebaseServerConfig();
  if (!fbCfg.apiKey) {
    throw new Error('Máy chủ chưa cấu hình Firebase API Key để xác thực phiên người dùng.');
  }
  const resp = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(fbCfg.apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    }
  );
  const json = (await resp.json().catch(() => ({}))) as {
    users?: Array<{ localId?: string; email?: string; displayName?: string }>;
  };
  const user = json?.users?.[0];
  if (!resp.ok || !user?.localId) {
    throw new Error('Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
  }
  return {
    uid: String(user.localId),
    ...(user.email ? { email: String(user.email) } : {}),
    ...(user.displayName ? { displayName: String(user.displayName) } : {}),
    idToken,
  };
}

async function getFirestoreDocFields(
  fbCfg: FirebaseServerConfig,
  collectionName: string,
  docId: string,
  idToken?: string
): Promise<Record<string, any> | null> {
  if (!fbCfg.projectId || !docId) return null;
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    fbCfg.projectId
  )}/databases/${encodeURIComponent(fbCfg.firestoreDatabaseId || '(default)')}/documents`;
  try {
    const headers: Record<string, string> = {};
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    const resp = await fetch(
      `${baseUrl}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`,
      { method: 'GET', headers }
    );
    if (!resp.ok) return null;
    const json = (await resp.json().catch(() => null)) as { fields?: Record<string, any> } | null;
    if (!json?.fields) return null;
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(json.fields)) {
      if ('stringValue' in v) out[k] = String(v.stringValue);
      else if ('booleanValue' in v) out[k] = Boolean(v.booleanValue);
      else if ('integerValue' in v) out[k] = Number(v.integerValue);
      else if ('doubleValue' in v) out[k] = Number(v.doubleValue);
    }
    return out;
  } catch {
    return null;
  }
}

async function setFirestoreDocFields(
  fbCfg: FirebaseServerConfig,
  collectionName: string,
  docId: string,
  data: Record<string, any>,
  idToken?: string
): Promise<boolean> {
  if (!fbCfg.projectId || !docId) return false;
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    fbCfg.projectId
  )}/databases/${encodeURIComponent(fbCfg.firestoreDatabaseId || '(default)')}/documents`;
  try {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(data)) {
      if (v === undefined || v === null) continue;
      if (typeof v === 'string') fields[k] = { stringValue: v };
      else if (typeof v === 'boolean') fields[k] = { booleanValue: v };
      else if (typeof v === 'number') fields[k] = Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    const resp = await fetch(
      `${baseUrl}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`,
      { method: 'PATCH', headers, body: JSON.stringify({ fields }) }
    );
    return resp.ok;
  } catch {
    return false;
  }
}

async function verifyAdminCaller(req: any): Promise<VerifiedCaller> {
  const caller = await verifyAuthenticatedUser(req);
  const emailLower = (caller.email || '').trim().toLowerCase();
  if (emailLower && BOOTSTRAP_ADMIN_EMAILS.includes(emailLower)) {
    return caller;
  }
  const fbCfg = readFirebaseServerConfig();
  const userDoc = await getFirestoreDocFields(fbCfg, 'users', caller.uid, caller.idToken);
  const role = String(userDoc?.role || '').toLowerCase();
  if (role === 'admin' || role === 'super_admin') {
    return caller;
  }
  const adminDoc = await getFirestoreDocFields(fbCfg, 'admins', caller.uid, caller.idToken);
  if (adminDoc && (adminDoc.role === 'admin' || adminDoc.role === 'super_admin' || adminDoc.uid === caller.uid)) {
    return caller;
  }
  throw new Error('Bạn không có quyền Quản trị viên để cấu hình SePay hoặc chỉnh số tiền đơn hàng.');
}

async function getUserVipStatus(req: any): Promise<VipStatusInfo> {
  const caller = await verifyAuthenticatedUser(req);
  const store = getStore();
  const memVip = normalizeVipStatusRecord(store.vips[caller.uid]);
  if (memVip.isVip) {
    return memVip;
  }
  const fbCfg = readFirebaseServerConfig();
  const userDoc = await getFirestoreDocFields(fbCfg, 'users', caller.uid, caller.idToken);
  if (userDoc?.isVip) {
    const expiresAt = String(userDoc.vipExpiresAt || '');
    const expiresMs = expiresAt ? new Date(expiresAt).getTime() : 0;
    if (!expiresMs || expiresMs > Date.now()) {
      return {
        isVip: true,
        vipTier: String(userDoc.vipTier || 'account_verify'),
        vipPackageName: String(userDoc.vipPackageName || 'Xác Minh Tài Khoản Chính Thức (Verified)'),
        vipActivatedAt: String(userDoc.vipActivatedAt || ''),
        ...(expiresAt ? { vipExpiresAt: expiresAt } : {}),
        ...(userDoc.vipOrderCode ? { vipOrderCode: String(userDoc.vipOrderCode) } : {}),
        source: 'admin',
      };
    }
  }
  return { isVip: false, source: 'none' };
}

function generateOrderCode(
  prefix: string,
  minLen = 2,
  maxLen = 8,
  existingOrders: PaymentOrder[] = []
): string {
  const cleanPrefix = normalizeOrderPrefix(prefix);
  const bounds = normalizeSuffixBounds(minLen, maxLen);
  const targetLen = bounds.maxLen;
  const minInt = Math.pow(10, targetLen - 1);
  const maxInt = Math.pow(10, targetLen);

  for (let attempt = 0; attempt < 25; attempt++) {
    const digits = String(crypto.randomInt(minInt, maxInt));
    const candidate = `${cleanPrefix}${digits}`;
    if (!existingOrders.some(o => o.orderCode === candidate)) {
      return candidate;
    }
  }

  const fallbackDigits = String(Date.now()).slice(-targetLen).padStart(targetLen, '1');
  return `${cleanPrefix}${fallbackDigits}`;
}

function parseBody(req: any): Record<string, any> {
  const raw = req?.body;
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' ? raw : {};
}

function activateVipForUser(params: {
  uid: string;
  userEmail?: string;
  userName?: string;
  vipTier: string;
  vipPackageName: string;
  durationDays: number;
  orderCode?: string;
  source: 'sepay' | 'admin';
}): StoredVipRecord {
  const store = getStore();
  const now = new Date();
  const existing = store.vips[params.uid];
  let baseMs = now.getTime();
  if (existing?.isVip && existing.vipExpiresAt) {
    const prevExp = new Date(existing.vipExpiresAt).getTime();
    if (Number.isFinite(prevExp) && prevExp > baseMs) {
      baseMs = prevExp;
    }
  }
  const expiresAt = new Date(baseMs + Math.max(1, params.durationDays) * 86_400_000).toISOString();
  const record: StoredVipRecord = {
    uid: params.uid,
    ...(params.userEmail || existing?.userEmail ? { userEmail: params.userEmail || existing?.userEmail } : {}),
    ...(params.userName || existing?.userName ? { userName: params.userName || existing?.userName } : {}),
    isVip: true,
    vipTier: params.vipTier || 'account_verify',
    vipPackageName: params.vipPackageName || 'Xác Minh Tài Khoản Chính Thức (Verified)',
    vipActivatedAt: existing?.vipActivatedAt || now.toISOString(),
    vipExpiresAt: expiresAt,
    ...(params.orderCode ? { vipOrderCode: params.orderCode } : {}),
    source: params.source,
    updatedAt: now.toISOString(),
  };
  persistVips({ ...store.vips, [params.uid]: record });
  return record;
}

async function createUserPaymentOrder(req: any): Promise<{ ok: true; order: PaymentOrder; config: SepayPublicConfig }> {
  const caller = await verifyAuthenticatedUser(req);
  const currentVip = await getUserVipStatus(req);
  if (currentVip.isVip) {
    throw new Error(
      'Tài khoản của bạn đã được xác minh chính thức (Verified) và đang còn hiệu lực nên không thể mua lại gói Verify.'
    );
  }

  const store = getStore();
  const cfg = store.config;
  if (!cfg.enabled) {
    throw new Error('Cổng thanh toán SePay hiện đang tạm tắt bởi Quản trị viên.');
  }

  const body = parseBody(req);
  const packageId = String(body.packageId || '').trim();
  const pkg = cfg.packages.find(p => p.id === packageId && p.isActive);
  if (!pkg) {
    throw new Error('Gói xác minh tài khoản không tồn tại hoặc đang ngừng cung cấp.');
  }

  // Server-authoritative pricing (with optional validated voucher)
  const originalAmountVnd = Math.max(1000, Math.round(Number(pkg.priceVnd) || 0));
  let amountVnd = originalAmountVnd;
  let discountVnd = 0;
  let appliedVoucherCode: string | undefined;
  let appliedVoucherName: string | undefined;
  let claimToBindIndex = -1;
  let userClaims = [...(store.claimedVouchers[caller.uid] || [])];

  const requestedVoucherCode = normalizeVoucherCode(body.voucherCode);
  if (requestedVoucherCode) {
    const existingClaimIdx = userClaims.findIndex(
      c => c.code === requestedVoucherCode && !c.usedOrderCode
    );
    if (existingClaimIdx >= 0) {
      const claim = userClaims[existingClaimIdx];
      const computed = computeVoucherDiscount({
        originalAmountVnd,
        discountType: claim.discountType,
        discountValue: claim.discountValue,
        maxDiscountVnd: claim.maxDiscountVnd,
        minOrderAmountVnd: claim.minOrderAmountVnd,
        appliesTo: claim.appliesTo,
        orderType: 'vip_package',
      });
      discountVnd = computed.discountVnd;
      amountVnd = computed.finalAmountVnd;
      appliedVoucherCode = claim.code;
      appliedVoucherName = claim.name;
      claimToBindIndex = existingClaimIdx;
    } else {
      const cfgVoucher = (cfg.vouchers || []).find(v => v.code === requestedVoucherCode);
      if (!cfgVoucher) {
        throw new Error(`Mã ưu đãi "${requestedVoucherCode}" không tồn tại.`);
      }
      const alreadyUsed = userClaims.some(c => c.code === requestedVoucherCode && c.usedOrderCode);
      if (alreadyUsed) {
        throw new Error(`Bạn đã sử dụng mã ưu đãi "${requestedVoucherCode}" rồi.`);
      }
      const win = isVoucherInClaimWindow(cfgVoucher);
      if (!win.allowed) {
        throw new Error(win.reason || 'Voucher chưa nhận và hiện ngoài khung giờ nhận.');
      }
      if (
        cfgVoucher.usageLimit &&
        countVoucherClaims(store, cfgVoucher.id, cfgVoucher.code) >= cfgVoucher.usageLimit
      ) {
        throw new Error(`Voucher "${cfgVoucher.code}" đã hết lượt nhận.`);
      }
      const computed = computeVoucherDiscount({
        originalAmountVnd,
        discountType: cfgVoucher.discountType,
        discountValue: cfgVoucher.discountValue,
        maxDiscountVnd: cfgVoucher.maxDiscountVnd,
        minOrderAmountVnd: cfgVoucher.minOrderAmountVnd,
        appliesTo: cfgVoucher.appliesTo,
        orderType: 'vip_package',
      });
      discountVnd = computed.discountVnd;
      amountVnd = computed.finalAmountVnd;
      appliedVoucherCode = cfgVoucher.code;
      appliedVoucherName = cfgVoucher.name;
      const newClaim: UserClaimedVoucher = {
        id: `claim_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        uid: caller.uid,
        voucherId: cfgVoucher.id,
        code: cfgVoucher.code,
        name: cfgVoucher.name,
        description: cfgVoucher.description,
        discountType: cfgVoucher.discountType,
        discountValue: cfgVoucher.discountValue,
        ...(cfgVoucher.maxDiscountVnd ? { maxDiscountVnd: cfgVoucher.maxDiscountVnd } : {}),
        ...(cfgVoucher.minOrderAmountVnd ? { minOrderAmountVnd: cfgVoucher.minOrderAmountVnd } : {}),
        appliesTo: cfgVoucher.appliesTo,
        claimedAt: new Date().toISOString(),
      };
      userClaims = [newClaim, ...userClaims];
      claimToBindIndex = 0;
    }
  }

  const orderCode = generateOrderCode(
    cfg.orderPrefix,
    cfg.orderSuffixMinLength,
    cfg.orderSuffixMaxLength,
    store.orders
  );
  const now = new Date().toISOString();
  const userName = String(body.userName || caller.displayName || caller.email || 'Người dùng').trim().slice(0, 120);

  const order: PaymentOrder = {
    id: orderCode,
    orderCode,
    uid: caller.uid,
    ...(caller.email ? { userEmail: caller.email } : {}),
    userName,
    packageId: pkg.id,
    packageName: pkg.name,
    orderType: 'vip_package',
    amountVnd,
    ...(discountVnd > 0 ? { originalAmountVnd, discountVnd, appliedVoucherCode, appliedVoucherName } : {}),
    currency: 'VND',
    status: 'pending',
    description: `Thanh toán ${pkg.name} (${orderCode})`,
    durationDays: pkg.durationDays,
    qrUrl: buildSepayQrUrl({
      bankCode: cfg.bankCode,
      accountNumber: cfg.accountNumber,
      subAccount: cfg.subAccount,
      amountVnd,
      orderCode,
      qrTemplate: cfg.qrTemplate,
    }),
    createdAt: now,
    updatedAt: now,
  };

  persistOrders([order, ...store.orders]);
  if (claimToBindIndex >= 0 && userClaims[claimToBindIndex]) {
    userClaims[claimToBindIndex] = {
      ...userClaims[claimToBindIndex],
      usedOrderCode: orderCode,
      usedAt: now,
    };
    persistClaimedVouchers({
      ...store.claimedVouchers,
      [caller.uid]: userClaims,
    });
  }
  return { ok: true, order, config: getPublicSepayConfig() };
}

async function listUserVouchers(req: any): Promise<{
  ok: true;
  vouchers: SepayVoucherConfig[];
  claimed: UserClaimedVoucher[];
  serverTimeVn: string;
  serverDateVn: string;
  serverHhmmVn: string;
}> {
  const caller = await verifyAuthenticatedUser(req);
  const store = getStore();
  const vn = getVietnamClockInfo();
  const pubCfg = getPublicSepayConfig();
  return {
    ok: true,
    vouchers: pubCfg.vouchers || [],
    claimed: [...(store.claimedVouchers[caller.uid] || [])],
    serverTimeVn: vn.fullText,
    serverDateVn: vn.dateStr,
    serverHhmmVn: vn.hhmm,
  };
}

async function claimUserVoucher(req: any): Promise<{
  ok: true;
  claim: UserClaimedVoucher;
  claimed: UserClaimedVoucher[];
  vouchers: SepayVoucherConfig[];
}> {
  const caller = await verifyAuthenticatedUser(req);
  const body = parseBody(req);
  const store = getStore();
  const voucherId = String(body.voucherId || '').trim();
  const code = normalizeVoucherCode(body.code);

  const cfgVoucher = (store.config.vouchers || []).find(
    v => (voucherId && v.id === voucherId) || (code && v.code === code)
  );
  if (!cfgVoucher) {
    throw new Error('Không tìm thấy mã ưu đãi (voucher) này.');
  }

  const userClaims = [...(store.claimedVouchers[caller.uid] || [])];
  if (userClaims.some(c => c.voucherId === cfgVoucher.id || c.code === cfgVoucher.code)) {
    throw new Error(`Bạn đã nhận voucher "${cfgVoucher.code}" trước đó rồi.`);
  }

  const win = isVoucherInClaimWindow(cfgVoucher);
  if (!win.allowed) {
    throw new Error(win.reason || 'Ngoài khung giờ nhận voucher.');
  }

  if (
    cfgVoucher.usageLimit &&
    countVoucherClaims(store, cfgVoucher.id, cfgVoucher.code) >= cfgVoucher.usageLimit
  ) {
    throw new Error(`Voucher "${cfgVoucher.code}" đã hết số lượng phát hành.`);
  }

  const claim: UserClaimedVoucher = {
    id: `claim_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    uid: caller.uid,
    voucherId: cfgVoucher.id,
    code: cfgVoucher.code,
    name: cfgVoucher.name,
    description: cfgVoucher.description,
    discountType: cfgVoucher.discountType,
    discountValue: cfgVoucher.discountValue,
    ...(cfgVoucher.maxDiscountVnd ? { maxDiscountVnd: cfgVoucher.maxDiscountVnd } : {}),
    ...(cfgVoucher.minOrderAmountVnd ? { minOrderAmountVnd: cfgVoucher.minOrderAmountVnd } : {}),
    appliesTo: cfgVoucher.appliesTo,
    claimedAt: new Date().toISOString(),
  };

  const nextUserClaims = [claim, ...userClaims];
  persistClaimedVouchers({
    ...store.claimedVouchers,
    [caller.uid]: nextUserClaims,
  });

  return {
    ok: true,
    claim,
    claimed: nextUserClaims,
    vouchers: getPublicSepayConfig().vouchers || [],
  };
}

async function applyVoucherToExistingOrder(req: any): Promise<{
  ok: true;
  order: PaymentOrder;
  claimed: UserClaimedVoucher[];
}> {
  const caller = await verifyAuthenticatedUser(req);
  const body = parseBody(req);
  const store = getStore();
  const orderCode = String(body.orderCode || '').trim().toUpperCase();
  const voucherCode = normalizeVoucherCode(body.voucherCode);
  if (!orderCode || !voucherCode) {
    throw new Error('Thiếu mã đơn hàng hoặc mã voucher cần áp dụng.');
  }
  const orderIdx = store.orders.findIndex(o => o.orderCode === orderCode);
  if (orderIdx < 0) {
    throw new Error(`Không tìm thấy đơn hàng ${orderCode}.`);
  }
  const order = store.orders[orderIdx];
  if (order.uid !== caller.uid) {
    throw new Error('Bạn không có quyền áp dụng voucher cho đơn hàng này.');
  }
  if (order.status !== 'pending') {
    throw new Error('Chỉ có thể áp dụng voucher cho đơn hàng đang chờ thanh toán.');
  }
  if (order.appliedVoucherCode) {
    throw new Error(`Đơn hàng ${orderCode} đã áp dụng mã ưu đãi ${order.appliedVoucherCode}.`);
  }

  const userClaims = [...(store.claimedVouchers[caller.uid] || [])];
  const claimIdx = userClaims.findIndex(c => c.code === voucherCode && !c.usedOrderCode);
  if (claimIdx < 0) {
    throw new Error('Bạn chưa nhận voucher này hoặc voucher đã được sử dụng.');
  }
  const claim = userClaims[claimIdx];
  const originalAmountVnd = Math.max(1000, Math.round(Number(order.originalAmountVnd || order.amountVnd) || 0));
  const { discountVnd, finalAmountVnd } = computeVoucherDiscount({
    originalAmountVnd,
    discountType: claim.discountType,
    discountValue: claim.discountValue,
    maxDiscountVnd: claim.maxDiscountVnd,
    minOrderAmountVnd: claim.minOrderAmountVnd,
    appliesTo: claim.appliesTo,
    orderType: order.orderType,
  });

  const now = new Date().toISOString();
  const updatedOrder: PaymentOrder = {
    ...order,
    originalAmountVnd,
    discountVnd,
    appliedVoucherCode: claim.code,
    appliedVoucherName: claim.name,
    amountVnd: finalAmountVnd,
    qrUrl: buildSepayQrUrl({
      bankCode: store.config.bankCode,
      accountNumber: store.config.accountNumber,
      subAccount: store.config.subAccount,
      amountVnd: finalAmountVnd,
      orderCode: order.orderCode,
      qrTemplate: store.config.qrTemplate,
    }),
    updatedAt: now,
  };

  const nextOrders = [...store.orders];
  nextOrders[orderIdx] = updatedOrder;
  persistOrders(nextOrders);

  userClaims[claimIdx] = {
    ...claim,
    usedOrderCode: updatedOrder.orderCode,
    usedAt: now,
  };
  persistClaimedVouchers({
    ...store.claimedVouchers,
    [caller.uid]: userClaims,
  });

  return {
    ok: true,
    order: updatedOrder,
    claimed: userClaims,
  };
}

async function listUserOrders(req: any): Promise<{ ok: true; orders: PaymentOrder[]; vipStatus: VipStatusInfo }> {
  const caller = await verifyAuthenticatedUser(req);
  const store = getStore();
  const orders = store.orders
    .filter(o => o.uid === caller.uid)
    .map(o => ({
      ...o,
      qrUrl: buildSepayQrUrl({
        bankCode: store.config.bankCode,
        accountNumber: store.config.accountNumber,
        subAccount: store.config.subAccount,
        amountVnd: o.amountVnd,
        orderCode: o.orderCode,
        qrTemplate: store.config.qrTemplate,
      }),
    }));
  const vipStatus = await getUserVipStatus(req);
  return { ok: true, orders, vipStatus };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasOrderCodeMatch(rawText: string, orderCode: string): boolean {
  const cleanCode = String(orderCode || '').trim().toUpperCase();
  const upperText = String(rawText || '').toUpperCase();
  if (!cleanCode || !upperText) return false;
  const regex = new RegExp(`(?:^|[^A-Z0-9])${escapeRegExp(cleanCode)}(?:$|[^A-Z0-9])`, 'i');
  return regex.test(upperText);
}

function parseSepayTimestampMs(raw?: string | null): number | null {
  const val = String(raw || '').trim();
  if (!val) return null;
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(val)) {
    const ms = Date.parse(`${val.replace(' ', 'T')}+07:00`);
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(val);
  return Number.isFinite(ms) ? ms : null;
}

const TX_CREATED_SKEW_BUFFER_MS = 5 * 60 * 1000;

function isTxCreatedForOrder(txDateRaw?: string | null, orderCreatedAtRaw?: string | null): boolean {
  const orderMs = parseSepayTimestampMs(orderCreatedAtRaw);
  const txMs = parseSepayTimestampMs(txDateRaw);
  if (orderMs === null || txMs === null) return true;
  return txMs >= orderMs - TX_CREATED_SKEW_BUFFER_MS;
}

function isSepayTxConsumedByOtherOrder(
  store: SepayStore,
  txId: number,
  currentOrderCode: string
): boolean {
  if (!txId || txId <= 0) return false;
  if (
    store.orders.some(
      o => o.orderCode !== currentOrderCode && Number(o.sepayTransactionId || 0) === txId
    )
  ) {
    return true;
  }
  if (
    store.webhooks.some(
      w =>
        Number(w.sepayTransactionId || 0) === txId &&
        Boolean(w.matchedOrderCode) &&
        w.matchedOrderCode !== currentOrderCode &&
        w.matchStatus !== 'unmatched' &&
        w.matchStatus !== 'duplicate_ignored'
    )
  ) {
    return true;
  }
  return false;
}

async function getUserOrderStatus(req: any, orderCodeParam?: string): Promise<{
  ok: true;
  order: PaymentOrder;
  vipStatus: VipStatusInfo;
}> {
  const caller = await verifyAuthenticatedUser(req);
  const callerUid = caller.uid;
  const callerToken = caller.idToken;

  const store = getStore();
  const code = String(orderCodeParam || parseBody(req).orderCode || req?.query?.orderCode || '')
    .trim()
    .toUpperCase();

  let order = store.orders.find(o => o.orderCode === code);

  // If order is not in local memory (e.g. serverless cold start / fresh container), recover from Firestore
  if (!order && code) {
    const fbCfg = readFirebaseServerConfig();
    const docFields = await getFirestoreDocFields(fbCfg, 'paymentOrders', code, callerToken);
    if (docFields && docFields.orderCode) {
      order = {
        id: String(docFields.id || docFields.orderCode),
        orderCode: String(docFields.orderCode),
        uid: String(docFields.uid || ''),
        userEmail: docFields.userEmail ? String(docFields.userEmail) : undefined,
        userName: String(docFields.userName || 'Người dùng'),
        packageId: String(docFields.packageId || 'account_verify'),
        packageName: String(docFields.packageName || 'Xác Minh Tài Khoản Chính Thức (Verified)'),
        orderType: docFields.orderType === 'custom_order' ? 'custom_order' : 'vip_package',
        amountVnd: Number(docFields.amountVnd) || 50000,
        currency: 'VND',
        status: (docFields.status as SepayOrderStatus) || 'pending',
        description: String(docFields.description || `Thanh toán ${docFields.orderCode}`),
        customAmountConfiguredByAdmin: Boolean(docFields.customAmountConfiguredByAdmin),
        durationDays: docFields.durationDays !== undefined ? Number(docFields.durationDays) : 365,
        ...(docFields.originalAmountVnd ? { originalAmountVnd: Number(docFields.originalAmountVnd) } : {}),
        ...(docFields.discountVnd ? { discountVnd: Number(docFields.discountVnd) } : {}),
        ...(docFields.appliedVoucherCode ? { appliedVoucherCode: String(docFields.appliedVoucherCode) } : {}),
        ...(docFields.appliedVoucherName ? { appliedVoucherName: String(docFields.appliedVoucherName) } : {}),
        ...(docFields.adminNote ? { adminNote: String(docFields.adminNote) } : {}),
        paidAmountVnd: docFields.paidAmountVnd ? Number(docFields.paidAmountVnd) : undefined,
        paidAt: docFields.paidAt ? String(docFields.paidAt) : undefined,
        sepayTransactionId: docFields.sepayTransactionId ? Number(docFields.sepayTransactionId) : undefined,
        sepayReferenceCode: docFields.sepayReferenceCode ? String(docFields.sepayReferenceCode) : undefined,
        sepayGateway: docFields.sepayGateway ? String(docFields.sepayGateway) : undefined,
        createdAt: String(docFields.createdAt || new Date().toISOString()),
        updatedAt: String(docFields.updatedAt || new Date().toISOString()),
      };
      persistOrders([order, ...store.orders.filter(o => o.orderCode !== code)]);
    }
  }

  if (!order) {
    throw new Error('Không tìm thấy mã đơn hàng.');
  }

  if (order.uid !== callerUid) {
    await verifyAdminCaller(req).catch(() => {
      throw new Error('Bạn không có quyền xem đơn hàng này.');
    });
  }

  // Active check if order is still pending/underpaid:
  if (order.status !== 'paid' && order.status !== 'cancelled') {
    const now = new Date().toISOString();
    const latestStore = getStore();
    const orderIdx = latestStore.orders.findIndex(o => o.orderCode === order!.orderCode);

    // 1. Check if any real incoming webhook log matched this order
    const matchingLog = latestStore.webhooks.find(w => {
      if (w.transferType !== 'in') return false;
      if (w.matchStatus === 'duplicate_ignored' || w.matchStatus === 'ignored_out') return false;
      if (w.authMethod === 'demo_simulate' || w.authMethod === 'admin_manual_test') return false;
      if (w.matchedOrderCode && w.matchedOrderCode !== order!.orderCode) return false;
      if (isSepayTxConsumedByOtherOrder(latestStore, Number(w.sepayTransactionId || 0), order!.orderCode)) {
        return false;
      }
      if (!isTxCreatedForOrder(w.transactionDate || w.receivedAt, order!.createdAt)) {
        return false;
      }
      const matchedExplicit = String(w.matchedOrderCode || '').trim().toUpperCase() === order!.orderCode;
      const matchedText = hasOrderCodeMatch(
        `${w.code || ''} ${w.content || ''} ${w.description || ''}`,
        order!.orderCode
      );
      return matchedExplicit || matchedText;
    });

    if (matchingLog) {
      const isPaid = matchingLog.transferAmount >= order.amountVnd;
      order = {
        ...order,
        status: isPaid ? 'paid' : 'underpaid',
        paidAmountVnd: matchingLog.transferAmount,
        ...(isPaid ? { paidAt: now } : {}),
        sepayTransactionId: matchingLog.sepayTransactionId || order.sepayTransactionId,
        sepayReferenceCode: matchingLog.referenceCode || order.sepayReferenceCode,
        sepayGateway: matchingLog.gateway || order.sepayGateway,
        updatedAt: now,
      };
      if (orderIdx >= 0) {
        const nextOrders = [...latestStore.orders];
        nextOrders[orderIdx] = order;
        persistOrders(nextOrders);
      } else {
        persistOrders([order, ...latestStore.orders.filter(o => o.orderCode !== order!.orderCode)]);
      }

      if (isPaid && order.uid && (order.orderType === 'vip_package' || (order.durationDays || 0) > 0)) {
        activateVipForUser({
          uid: order.uid,
          userEmail: order.userEmail,
          userName: order.userName,
          vipTier: order.packageId,
          vipPackageName: order.packageName,
          durationDays: order.durationDays || 365,
          orderCode: order.orderCode,
          source: 'sepay',
        });
      }
    } else {
      // 2. Query SePay User API for recent bank transactions (strict orderCode + timestamp + non-reused txId)
      const { token: userApiToken } = getEffectiveUserApiToken(latestStore.config);
      const sepayToken = userApiToken || String(latestStore.config.apiKey || process.env.SEPAY_WEBHOOK_API_KEY || '').trim();
      if (sepayToken) {
        try {
          const qs = new URLSearchParams({ limit: '25' });
          if (latestStore.config.accountNumber) qs.set('account_number', latestStore.config.accountNumber);
          const sepayResp = await fetch(`https://my.sepay.vn/userapi/transactions/list?${qs.toString()}`, {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${sepayToken}`,
              'Content-Type': 'application/json',
            },
            signal: AbortSignal.timeout(10000),
          });
          if (sepayResp.ok) {
            const sepayJson = (await sepayResp.json().catch(() => null)) as { transactions?: Array<Record<string, any>> } | null;
            const txList = Array.isArray(sepayJson?.transactions) ? sepayJson!.transactions : [];
            const matchedTx = txList.find(tx => {
              const amountIn = Number(tx.amount_in || 0);
              if (amountIn <= 0) return false;
              const txId = Number(tx.id || 0);
              if (isSepayTxConsumedByOtherOrder(latestStore, txId, order!.orderCode)) return false;
              if (!isTxCreatedForOrder(tx.transaction_date ? String(tx.transaction_date) : null, order!.createdAt)) {
                return false;
              }
              const txCodeDirect = String(tx.code || '').trim().toUpperCase();
              if (txCodeDirect === order!.orderCode) return true;
              const searchStr = `${tx.transaction_content || ''} ${tx.reference_number || ''} ${tx.code || ''}`;
              return hasOrderCodeMatch(searchStr, order!.orderCode);
            });

            if (matchedTx) {
              const amountIn = Math.max(0, Number(matchedTx.amount_in) || 0);
              const isPaid = amountIn >= order.amountVnd;
              const sepayTxId = Number(matchedTx.id || 0);
              const sepayRef = matchedTx.reference_number ? String(matchedTx.reference_number) : order.sepayReferenceCode;
              const sepayGw = String(matchedTx.bank_brand_name || latestStore.config.bankCode || order.sepayGateway || '');
              order = {
                ...order,
                status: isPaid ? 'paid' : 'underpaid',
                paidAmountVnd: amountIn,
                ...(isPaid ? { paidAt: now } : {}),
                sepayTransactionId: sepayTxId || order.sepayTransactionId,
                ...(sepayRef ? { sepayReferenceCode: sepayRef } : {}),
                ...(sepayGw ? { sepayGateway: sepayGw } : {}),
                updatedAt: now,
              };
              if (orderIdx >= 0) {
                const nextOrders = [...latestStore.orders];
                nextOrders[orderIdx] = order;
                persistOrders(nextOrders);
              } else {
                persistOrders([order, ...latestStore.orders.filter(o => o.orderCode !== order!.orderCode)]);
              }

              const alreadyLogged =
                sepayTxId > 0 && latestStore.webhooks.some(w => w.sepayTransactionId === sepayTxId);
              if (!alreadyLogged) {
                const logEntry: SepayWebhookLog = {
                  id: `wh_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
                  sepayTransactionId: sepayTxId,
                  gateway: sepayGw || latestStore.config.bankCode,
                  transactionDate: String(matchedTx.transaction_date || now),
                  accountNumber: String(matchedTx.account_number || latestStore.config.accountNumber),
                  subAccount: matchedTx.sub_account ? String(matchedTx.sub_account) : null,
                  code: order.orderCode,
                  content: String(matchedTx.transaction_content || ''),
                  transferType: 'in',
                  transferAmount: amountIn,
                  accumulated: matchedTx.accumulated !== undefined ? Number(matchedTx.accumulated) : undefined,
                  referenceCode: sepayRef,
                  description: 'Đối soát tự động qua SePay API',
                  matchedOrderCode: order.orderCode,
                  matchStatus: isPaid ? 'matched_paid' : 'underpaid',
                  authMethod: 'sepay_api_direct',
                  receivedAt: now,
                };
                persistWebhooks([logEntry, ...latestStore.webhooks]);
              }

              if (isPaid && order.uid && (order.orderType === 'vip_package' || (order.durationDays || 0) > 0)) {
                activateVipForUser({
                  uid: order.uid,
                  userEmail: order.userEmail,
                  userName: order.userName,
                  vipTier: order.packageId,
                  vipPackageName: order.packageName,
                  durationDays: order.durationDays || 365,
                  orderCode: order.orderCode,
                  source: 'sepay',
                });
              }
            }
          }
        } catch {}
      }
    }

    if (order.status === 'paid' || order.status === 'underpaid') {
      const fbCfg = readFirebaseServerConfig();
      await setFirestoreDocFields(fbCfg, 'paymentOrders', order.orderCode, {
        status: order.status,
        paidAmountVnd: order.paidAmountVnd || 0,
        ...(order.paidAt ? { paidAt: order.paidAt } : {}),
        ...(order.sepayTransactionId ? { sepayTransactionId: order.sepayTransactionId } : {}),
        ...(order.sepayReferenceCode ? { sepayReferenceCode: order.sepayReferenceCode } : {}),
        ...(order.sepayGateway ? { sepayGateway: order.sepayGateway } : {}),
        updatedAt: order.updatedAt,
      }, callerToken);
    }
  }

  const vipStatus: VipStatusInfo = callerUid
    ? await getUserVipStatus(req).catch(() => ({ isVip: order!.status === 'paid', source: order!.status === 'paid' ? 'sepay' : 'none' }))
    : { isVip: order.status === 'paid', source: order.status === 'paid' ? 'sepay' : 'none' };

  return {
    ok: true,
    order: {
      ...order,
      qrUrl: buildSepayQrUrl({
        bankCode: store.config.bankCode,
        accountNumber: store.config.accountNumber,
        subAccount: store.config.subAccount,
        amountVnd: order.amountVnd,
        orderCode: order.orderCode,
        qrTemplate: store.config.qrTemplate,
      }),
    },
    vipStatus,
  };
}

async function getAdminSepayState(req: any): Promise<{
  ok: true;
  config: SepayAdminConfig;
  orders: PaymentOrder[];
  webhooks: SepayWebhookLog[];
  vips: StoredVipRecord[];
}> {
  await verifyAdminCaller(req);
  const store = getStore();
  const orders = store.orders.map(o => ({
    ...o,
    qrUrl: buildSepayQrUrl({
      bankCode: store.config.bankCode,
      accountNumber: store.config.accountNumber,
      subAccount: store.config.subAccount,
      amountVnd: o.amountVnd,
      orderCode: o.orderCode,
      qrTemplate: store.config.qrTemplate,
    }),
  }));
  return {
    ok: true,
    config: getAdminSepayConfig(),
    orders,
    webhooks: store.webhooks,
    vips: Object.values(store.vips).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
  };
}

async function saveAdminSepayConfig(req: any): Promise<{ ok: true; config: SepayAdminConfig }> {
  await verifyAdminCaller(req);
  const body = parseBody(req);
  const store = getStore();
  const prev = store.config;

  const allowedAuthTypes: SepayAuthType[] = ['api_key', 'hmac_sha256', 'oauth2', 'none'];
  const nextAuthType = allowedAuthTypes.includes(body.authType) ? body.authType : prev.authType;
  const nextTemplate =
    body.qrTemplate !== undefined
      ? normalizeQrTemplate(body.qrTemplate)
      : normalizeQrTemplate(prev.qrTemplate);

  let nextPackages = prev.packages;
  if (Array.isArray(body.packages) && body.packages.length > 0) {
    nextPackages = body.packages.slice(0, 12).map((item: any, idx: number) => ({
      id: String(item.id || `vip_custom_${idx + 1}`).trim().slice(0, 64),
      name: String(item.name || 'Gói VIP').trim().slice(0, 120),
      subtitle: item.subtitle ? String(item.subtitle).trim().slice(0, 240) : '',
      priceVnd: Math.max(1000, Math.round(Number(item.priceVnd) || 49000)),
      durationDays: Math.max(1, Math.min(3650, Math.round(Number(item.durationDays) || 30))),
      badgeText: item.badgeText ? String(item.badgeText).trim().slice(0, 40) : '',
      isPopular: Boolean(item.isPopular),
      isActive: item.isActive !== false,
      features: Array.isArray(item.features)
        ? item.features.map((f: unknown) => String(f || '').trim()).filter(Boolean).slice(0, 12)
        : [],
    }));
  }

  const nextApiKey =
    typeof body.apiKey === 'string' && body.apiKey.trim()
      ? body.apiKey.trim()
      : body.clearApiKey
      ? ''
      : prev.apiKey || '';

  const nextHmacSecret =
    typeof body.hmacSecret === 'string' && body.hmacSecret.trim()
      ? body.hmacSecret.trim()
      : body.clearHmacSecret
      ? ''
      : prev.hmacSecret || '';

  const nextOauthClientId =
    typeof body.oauthClientId === 'string'
      ? body.oauthClientId.trim().slice(0, 120)
      : prev.oauthClientId || '';

  const nextOauthClientSecret =
    typeof body.oauthClientSecret === 'string' && body.oauthClientSecret.trim()
      ? body.oauthClientSecret.trim()
      : body.clearOauthClientSecret
      ? ''
      : prev.oauthClientSecret || '';

  const nextUserApiToken =
    typeof body.userApiToken === 'string' && body.userApiToken.trim()
      ? body.userApiToken.trim().slice(0, 512)
      : body.clearUserApiToken
      ? ''
      : prev.userApiToken || '';

  const rawPrefixInput =
    typeof body.orderPrefix === 'string' ? body.orderPrefix.trim().toUpperCase() : prev.orderPrefix;
  const lettersOnlyPrefix = rawPrefixInput.replace(/[^A-Z]/g, '').slice(0, 5);
  if (typeof body.orderPrefix === 'string' && (lettersOnlyPrefix.length < 2 || lettersOnlyPrefix.length > 5)) {
    throw new Error('Tiền tố mã thanh toán phải gồm 2–5 ký tự chữ cái (A-Z), ví dụ: TYT.');
  }
  const suffixBounds = normalizeSuffixBounds(
    body.orderSuffixMinLength ?? prev.orderSuffixMinLength,
    body.orderSuffixMaxLength ?? prev.orderSuffixMaxLength
  );

  const nextWebhookUrl =
    body.webhookUrl !== undefined
      ? normalizeConfiguredWebhookUrl(body.webhookUrl)
      : prev.webhookUrl || DEFAULT_WEBHOOK_URL;

  const nextCfg: StoredSepayConfig = {
    enabled: typeof body.enabled === 'boolean' ? body.enabled : prev.enabled,
    bankCode: String(body.bankCode || prev.bankCode).trim().slice(0, 40) || 'MBBank',
    bankName: String(body.bankName || prev.bankName).trim().slice(0, 120) || 'MB Bank',
    accountNumber: String(body.accountNumber || prev.accountNumber).trim().slice(0, 40),
    accountHolder: String(body.accountHolder || prev.accountHolder).trim().slice(0, 120),
    subAccount: typeof body.subAccount === 'string' ? body.subAccount.trim().slice(0, 40) : prev.subAccount,
    orderPrefix: lettersOnlyPrefix.length >= 2 ? lettersOnlyPrefix : normalizeOrderPrefix(prev.orderPrefix),
    orderSuffixMinLength: suffixBounds.minLen,
    orderSuffixMaxLength: suffixBounds.maxLen,
    orderSuffixType: 'integer',
    webhookUrl: nextWebhookUrl,
    qrTemplate: nextTemplate,
    packages: nextPackages,
    vouchers: Array.isArray(body.vouchers) ? normalizeVouchersList(body.vouchers) : (prev.vouchers || []),
    authType: nextAuthType,
    apiKey: nextApiKey,
    hmacSecret: nextHmacSecret,
    oauthClientId: nextOauthClientId,
    oauthClientSecret: nextOauthClientSecret,
    userApiToken: nextUserApiToken,
    updatedAt: new Date().toISOString(),
  };

  persistConfig(nextCfg);
  return { ok: true, config: getAdminSepayConfig() };
}

async function createAdminCustomOrder(req: any): Promise<{
  ok: true;
  order: PaymentOrder;
  orders: PaymentOrder[];
  count: number;
}> {
  const admin = await verifyAdminCaller(req);
  const body = parseBody(req);
  const store = getStore();
  const cfg = store.config;

  const rawTargets: Array<{ uid: string; userName: string; userEmail?: string }> = [];
  if (Array.isArray(body.targets) && body.targets.length > 0) {
    const seen = new Set<string>();
    for (const t of body.targets.slice(0, 500)) {
      const uid = String(t?.uid || '').trim();
      if (!uid || seen.has(uid)) continue;
      seen.add(uid);
      rawTargets.push({
        uid,
        userName: String(t?.userName || 'Khách hàng / Doanh nghiệp').trim().slice(0, 120),
        ...(t?.userEmail ? { userEmail: String(t.userEmail).trim().slice(0, 160) } : {}),
      });
    }
  } else {
    rawTargets.push({
      uid: String(body.uid || admin.uid).trim(),
      userName: String(body.userName || 'Khách hàng / Doanh nghiệp').trim().slice(0, 120),
      ...(body.userEmail ? { userEmail: String(body.userEmail).trim().slice(0, 160) } : {}),
    });
  }

  if (rawTargets.length === 0) {
    throw new Error('Vui lòng chọn ít nhất 1 tài khoản nhận đơn hàng.');
  }

  const packageId = String(body.packageId || 'custom_order').trim();
  const matchedPkg = cfg.packages.find(p => p.id === packageId);
  const packageName =
    String(body.packageName || matchedPkg?.name || 'Đơn hàng thanh toán tùy chỉnh').trim().slice(0, 140);
  const amountVnd = Math.max(1000, Math.round(Number(body.amountVnd) || 0));
  const durationDays = Math.max(0, Math.min(3650, Math.round(Number(body.durationDays ?? matchedPkg?.durationDays ?? 30))));
  const orderType: 'vip_package' | 'custom_order' =
    body.orderType === 'custom_order'
      ? 'custom_order'
      : body.orderType === 'vip_package' || matchedPkg
      ? 'vip_package'
      : 'custom_order';

  const existingPool = [...store.orders];
  const createdOrders: PaymentOrder[] = [];
  const now = new Date().toISOString();

  for (let i = 0; i < rawTargets.length; i++) {
    const target = rawTargets[i];
    const orderCode =
      rawTargets.length === 1 && body.orderCode
        ? String(body.orderCode).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24)
        : generateOrderCode(
            cfg.orderPrefix,
            cfg.orderSuffixMinLength,
            cfg.orderSuffixMaxLength,
            existingPool
          );

    if (existingPool.some(o => o.orderCode === orderCode)) {
      throw new Error(`Mã đơn hàng ${orderCode} đã tồn tại.`);
    }

    const order: PaymentOrder = {
      id: orderCode,
      orderCode,
      uid: target.uid,
      ...(target.userEmail ? { userEmail: target.userEmail } : {}),
      userName: target.userName,
      packageId,
      packageName,
      orderType,
      amountVnd,
      currency: 'VND',
      status: 'pending',
      description: String(body.description || `Thanh toán đơn hàng ${orderCode}`).trim().slice(0, 240),
      customAmountConfiguredByAdmin: true,
      durationDays,
      ...(body.adminNote ? { adminNote: String(body.adminNote).trim().slice(0, 240) } : {}),
      qrUrl: buildSepayQrUrl({
        bankCode: cfg.bankCode,
        accountNumber: cfg.accountNumber,
        subAccount: cfg.subAccount,
        amountVnd,
        orderCode,
        qrTemplate: cfg.qrTemplate,
      }),
      createdAt: now,
      updatedAt: now,
    };

    existingPool.unshift(order);
    createdOrders.push(order);
  }

  persistOrders([...createdOrders, ...store.orders]);
  return {
    ok: true,
    order: createdOrders[0],
    orders: createdOrders,
    count: createdOrders.length,
  };
}

async function updateAdminOrder(req: any, orderCodeParam?: string): Promise<{ ok: true; order: PaymentOrder }> {
  await verifyAdminCaller(req);
  const body = parseBody(req);
  const store = getStore();
  const code = String(orderCodeParam || body.orderCode || '')
    .trim()
    .toUpperCase();
  const existing = store.orders.find(o => o.orderCode === code);
  if (!existing) {
    throw new Error('Không tìm thấy đơn hàng.');
  }
  throw new Error('Đơn hàng đã tạo không thể sửa thông tin.');
}

async function deleteAdminOrder(
  req: any,
  orderCodeParam?: string
): Promise<{ ok: true; deletedOrderCode: string }> {
  await verifyAdminCaller(req);
  const body = parseBody(req);
  const store = getStore();
  const code = String(orderCodeParam || body.orderCode || req?.query?.orderCode || '')
    .trim()
    .toUpperCase();
  if (!code) {
    throw new Error('Thiếu mã đơn hàng cần xóa.');
  }
  const existing = store.orders.find(o => o.orderCode === code);
  if (!existing) {
    throw new Error(`Không tìm thấy đơn hàng ${code} để xóa.`);
  }
  releaseVoucherIfUnpaid(existing);
  const nextOrders = store.orders.filter(o => o.orderCode !== code);
  persistOrders(nextOrders);
  return { ok: true, deletedOrderCode: code };
}

async function deleteUserOrder(
  req: any,
  orderCodeParam?: string
): Promise<{ ok: true; deletedOrderCode: string }> {
  await verifyAdminCaller(req).catch(() => {
    throw new Error(
      'Bạn không có quyền tự xóa lịch sử giao dịch vì ảnh hưởng đến trạng thái xác minh. Chỉ Quản trị viên mới có quyền xóa.'
    );
  });
  const body = parseBody(req);
  const store = getStore();
  const code = String(orderCodeParam || body.orderCode || req?.query?.orderCode || '')
    .trim()
    .toUpperCase();
  if (!code) {
    throw new Error('Thiếu mã đơn hàng cần xóa.');
  }
  const existing = store.orders.find(o => o.orderCode === code);
  if (!existing) {
    throw new Error(`Không tìm thấy đơn hàng ${code}.`);
  }
  releaseVoucherIfUnpaid(existing);
  const nextOrders = store.orders.filter(o => o.orderCode !== code);
  persistOrders(nextOrders);
  return { ok: true, deletedOrderCode: code };
}

async function deleteAdminWebhookLog(
  req: any,
  logIdParam?: string
): Promise<{ ok: true; deletedId?: string; clearedAll?: boolean; remainingCount: number }> {
  await verifyAdminCaller(req);
  const body = parseBody(req);
  const store = getStore();
  if (body.clearAll === true) {
    persistWebhooks([]);
    return { ok: true, clearedAll: true, remainingCount: 0 };
  }
  const id = String(logIdParam || body.id || req?.query?.id || '').trim();
  if (!id) {
    throw new Error('Thiếu mã nhật ký webhook cần xóa.');
  }
  const exists = store.webhooks.some(w => w.id === id);
  if (!exists) {
    throw new Error('Không tìm thấy bản ghi nhật ký webhook cần xóa.');
  }
  const nextLogs = store.webhooks.filter(w => w.id !== id);
  persistWebhooks(nextLogs);
  return { ok: true, deletedId: id, remainingCount: nextLogs.length };
}

async function checkAdminOrderPayment(req: any): Promise<{
  ok: true;
  order: PaymentOrder;
  paid: boolean;
  matched: boolean;
  checkedAt: string;
  message: string;
}> {
  await verifyAdminCaller(req);
  const body = parseBody(req);
  const store = getStore();
  const code = String(body.orderCode || req?.query?.orderCode || '')
    .trim()
    .toUpperCase();
  if (!code) {
    throw new Error('Thiếu mã đơn hàng cần kiểm tra.');
  }

  const orderIdx = store.orders.findIndex(o => o.orderCode === code);
  if (orderIdx < 0) {
    throw new Error(`Không tìm thấy đơn hàng ${code}.`);
  }

  let order = store.orders[orderIdx];
  const checkedAt = new Date().toISOString();

  const buildFreshQrOrder = (ord: PaymentOrder): PaymentOrder => ({
    ...ord,
    qrUrl: buildSepayQrUrl({
      bankCode: store.config.bankCode,
      accountNumber: store.config.accountNumber,
      subAccount: store.config.subAccount,
      amountVnd: ord.amountVnd,
      orderCode: ord.orderCode,
      qrTemplate: store.config.qrTemplate,
    }),
  });

  if (order.status === 'paid') {
    if (order.uid && (order.orderType === 'vip_package' || (order.durationDays || 0) > 0)) {
      const existingVip = store.vips[order.uid];
      if (!existingVip?.isVip || existingVip.vipOrderCode !== order.orderCode) {
        activateVipForUser({
          uid: order.uid,
          userEmail: order.userEmail,
          userName: order.userName,
          vipTier: order.packageId,
          vipPackageName: order.packageName,
          durationDays: order.durationDays || 365,
          orderCode: order.orderCode,
          source: 'sepay',
        });
      }
    }
    return {
      ok: true,
      order: buildFreshQrOrder(order),
      paid: true,
      matched: true,
      checkedAt,
      message: `Đơn ${order.orderCode} đã thanh toán thành công (${order.paidAmountVnd ? `${order.paidAmountVnd.toLocaleString('vi-VN')} đ` : 'đã xác nhận'}) và đã kích hoạt Verify.`,
    };
  }

  const matchingIncomingLogs = store.webhooks.filter(w => {
    if (w.transferType !== 'in') return false;
    if (w.matchStatus === 'duplicate_ignored' || w.matchStatus === 'ignored_out') return false;
    if (w.authMethod === 'demo_simulate' || w.authMethod === 'admin_manual_test') return false;
    if (w.matchedOrderCode && w.matchedOrderCode !== order.orderCode) return false;
    if (isSepayTxConsumedByOtherOrder(store, Number(w.sepayTransactionId || 0), order.orderCode)) return false;
    if (!isTxCreatedForOrder(w.transactionDate || w.receivedAt, order.createdAt)) return false;
    const matchedExplicit = String(w.matchedOrderCode || '').trim().toUpperCase() === order.orderCode;
    return matchedExplicit || hasOrderCodeMatch(`${w.code || ''} ${w.content || ''} ${w.description || ''}`, order.orderCode);
  });

  if (matchingIncomingLogs.length > 0) {
    const bestLog = matchingIncomingLogs.reduce((best, cur) =>
      cur.transferAmount > best.transferAmount ? cur : best
    );
    const isPaid = bestLog.transferAmount >= order.amountVnd;
    const nextStatus: SepayOrderStatus = isPaid ? 'paid' : 'underpaid';

    const updatedOrder: PaymentOrder = buildFreshQrOrder({
      ...order,
      status: nextStatus,
      sepayTransactionId: bestLog.sepayTransactionId || order.sepayTransactionId,
      sepayReferenceCode: bestLog.referenceCode || order.sepayReferenceCode,
      sepayGateway: bestLog.gateway || order.sepayGateway,
      paidAmountVnd: bestLog.transferAmount,
      ...(isPaid ? { paidAt: checkedAt } : {}),
      updatedAt: checkedAt,
    });

    const nextOrders = [...store.orders];
    nextOrders[orderIdx] = updatedOrder;
    persistOrders(nextOrders);

    const nextLogs = store.webhooks.map(w =>
      w.id === bestLog.id
        ? {
            ...w,
            matchedOrderCode: updatedOrder.orderCode,
            matchStatus: isPaid ? ('matched_paid' as const) : ('underpaid' as const),
          }
        : w
    );
    persistWebhooks(nextLogs);

    if (isPaid && updatedOrder.uid && (updatedOrder.orderType === 'vip_package' || (updatedOrder.durationDays || 0) > 0)) {
      activateVipForUser({
        uid: updatedOrder.uid,
        userEmail: updatedOrder.userEmail,
        userName: updatedOrder.userName,
        vipTier: updatedOrder.packageId,
        vipPackageName: updatedOrder.packageName,
        durationDays: updatedOrder.durationDays || 365,
        orderCode: updatedOrder.orderCode,
        source: 'sepay',
      });
    }

    return {
      ok: true,
      order: updatedOrder,
      paid: isPaid,
      matched: true,
      checkedAt,
      message: isPaid
        ? `Đã đối soát giao dịch SePay #${bestLog.sepayTransactionId}: đơn ${updatedOrder.orderCode} đã thanh toán đủ và kích hoạt Verify.`
        : `Đã tìm thấy giao dịch #${bestLog.sepayTransactionId} nhưng số tiền chuyển (${bestLog.transferAmount.toLocaleString('vi-VN')} đ) nhỏ hơn giá trị đơn (${updatedOrder.amountVnd.toLocaleString('vi-VN')} đ).`,
    };
  }

  const { token: userApiToken } = getEffectiveUserApiToken(store.config);
  const sepayUserToken = userApiToken || String(store.config.apiKey || process.env.SEPAY_WEBHOOK_API_KEY || '').trim();
  if (sepayUserToken) {
    try {
      const qs = new URLSearchParams({ limit: '25' });
      if (store.config.accountNumber) {
        qs.set('account_number', store.config.accountNumber);
      }
      const resp = await fetch(`https://my.sepay.vn/userapi/transactions/list?${qs.toString()}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${sepayUserToken}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(10000),
      });
      if (resp.ok) {
        const json = (await resp.json().catch(() => null)) as { transactions?: Array<Record<string, any>> } | null;
        const txList = Array.isArray(json?.transactions) ? json!.transactions : [];
        const matchedTx = txList.find(tx => {
          const amountIn = Number(tx.amount_in || 0);
          if (amountIn <= 0) return false;
          const txId = Number(tx.id || 0);
          if (isSepayTxConsumedByOtherOrder(store, txId, order.orderCode)) return false;
          if (!isTxCreatedForOrder(tx.transaction_date ? String(tx.transaction_date) : null, order.createdAt)) {
            return false;
          }
          const txCodeDirect = String(tx.code || '').trim().toUpperCase();
          if (txCodeDirect === order.orderCode) return true;
          const searchStr = `${tx.transaction_content || ''} ${tx.reference_number || ''} ${tx.code || ''}`;
          return hasOrderCodeMatch(searchStr, order.orderCode);
        });
        if (matchedTx) {
          const amountIn = Math.max(0, Number(matchedTx.amount_in) || 0);
          const isPaid = amountIn >= order.amountVnd;
          const sepayTxId = Number(matchedTx.id || 0);
          const updatedOrder: PaymentOrder = buildFreshQrOrder({
            ...order,
            status: isPaid ? 'paid' : 'underpaid',
            sepayTransactionId: sepayTxId || order.sepayTransactionId,
            sepayReferenceCode: matchedTx.reference_number ? String(matchedTx.reference_number) : order.sepayReferenceCode,
            sepayGateway: matchedTx.bank_brand_name ? String(matchedTx.bank_brand_name) : store.config.bankCode,
            paidAmountVnd: amountIn,
            ...(isPaid ? { paidAt: checkedAt } : {}),
            updatedAt: checkedAt,
          });
          const nextOrders = [...store.orders];
          nextOrders[orderIdx] = updatedOrder;
          persistOrders(nextOrders);

          const logEntry: SepayWebhookLog = {
            id: `wh_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
            sepayTransactionId: sepayTxId,
            gateway: updatedOrder.sepayGateway || store.config.bankCode,
            transactionDate: String(matchedTx.transaction_date || checkedAt),
            accountNumber: String(matchedTx.account_number || store.config.accountNumber),
            subAccount: matchedTx.sub_account ? String(matchedTx.sub_account) : null,
            code: order.orderCode,
            content: String(matchedTx.transaction_content || ''),
            transferType: 'in',
            transferAmount: amountIn,
            accumulated: matchedTx.accumulated !== undefined ? Number(matchedTx.accumulated) : undefined,
            referenceCode: matchedTx.reference_number ? String(matchedTx.reference_number) : undefined,
            description: 'Kiểm tra trực tiếp qua SePay API',
            matchedOrderCode: updatedOrder.orderCode,
            matchStatus: isPaid ? 'matched_paid' : 'underpaid',
            authMethod: 'sepay_api_direct',
            receivedAt: checkedAt,
          };
          persistWebhooks([logEntry, ...store.webhooks]);

          if (isPaid && updatedOrder.uid && (updatedOrder.orderType === 'vip_package' || (updatedOrder.durationDays || 0) > 0)) {
            activateVipForUser({
              uid: updatedOrder.uid,
              userEmail: updatedOrder.userEmail,
              userName: updatedOrder.userName,
              vipTier: updatedOrder.packageId,
              vipPackageName: updatedOrder.packageName,
              durationDays: updatedOrder.durationDays || 365,
              orderCode: updatedOrder.orderCode,
              source: 'sepay',
            });
          }

          return {
            ok: true,
            order: updatedOrder,
            paid: isPaid,
            matched: true,
            checkedAt,
            message: isPaid
              ? `Đã xác nhận giao dịch thật từ SePay (#${sepayTxId}): đơn ${updatedOrder.orderCode} đã thanh toán và kích hoạt Verify.`
              : `Đã tìm thấy giao dịch #${sepayTxId} nhưng số tiền chuyển (${amountIn.toLocaleString('vi-VN')} đ) chưa đủ ${updatedOrder.amountVnd.toLocaleString('vi-VN')} đ.`,
          };
        }
      }
    } catch {
      // Non-fatal fallback
    }
  }

  order = buildFreshQrOrder(order);
  return {
    ok: true,
    order,
    paid: false,
    matched: false,
    checkedAt,
    message:
      order.status === 'underpaid'
        ? `Đơn ${order.orderCode} hiện ở trạng thái Chuyển thiếu tiền (${(order.paidAmountVnd || 0).toLocaleString('vi-VN')} đ / ${order.amountVnd.toLocaleString('vi-VN')} đ).`
        : order.status === 'cancelled'
        ? `Đơn ${order.orderCode} đã bị hủy.`
        : `Đơn ${order.orderCode} đang chờ thanh toán — chưa ghi nhận giao dịch chuyển khoản thật khớp từ SePay.`,
  };
}

async function updateAdminUserVip(req: any): Promise<{ ok: true; vip: StoredVipRecord }> {
  await verifyAdminCaller(req);
  const body = parseBody(req);
  const uid = String(body.uid || '').trim();
  if (!uid) {
    throw new Error('Thiếu UID tài khoản.');
  }
  const grant = body.isVip !== false;
  if (!grant) {
    const store = getStore();
    const existing = store.vips[uid];
    const revoked: StoredVipRecord = {
      uid,
      userEmail: existing?.userEmail || (body.userEmail ? String(body.userEmail) : undefined),
      userName: existing?.userName || (body.userName ? String(body.userName) : undefined),
      isVip: false,
      vipTier: existing?.vipTier || 'none',
      vipPackageName: existing?.vipPackageName || '',
      vipActivatedAt: existing?.vipActivatedAt || '',
      vipExpiresAt: new Date().toISOString(),
      source: 'admin',
      updatedAt: new Date().toISOString(),
    };
    persistVips({ ...store.vips, [uid]: revoked });
    return { ok: true, vip: revoked };
  }

  const vip = activateVipForUser({
    uid,
    userEmail: body.userEmail ? String(body.userEmail) : undefined,
    userName: body.userName ? String(body.userName) : undefined,
    vipTier: String(body.vipTier || 'account_verify').trim(),
    vipPackageName: String(body.vipPackageName || 'Xác Minh Tài Khoản Chính Thức (Verified)').trim(),
    durationDays: Math.max(1, Math.min(3650, Math.round(Number(body.durationDays) || 365))),
    orderCode: body.orderCode ? String(body.orderCode) : undefined,
    source: 'admin',
  });
  return { ok: true, vip };
}

async function exportAdminSepayBackup(req: any): Promise<{
  ok: true;
  hasConfigured: boolean;
  record: {
    id: string;
    config: StoredSepayConfig;
    orders: PaymentOrder[];
    webhooks: SepayWebhookLog[];
    vips: Record<string, StoredVipRecord>;
    claimedVouchers: Record<string, UserClaimedVoucher[]>;
    exportedAt: string;
  };
}> {
  await verifyAdminCaller(req);
  const store = getStore();
  const cfg = store.config;
  const fullConfig: StoredSepayConfig = {
    ...cfg,
    apiKey: String(cfg.apiKey || process.env.SEPAY_WEBHOOK_API_KEY || '').trim(),
    hmacSecret: String(cfg.hmacSecret || process.env.SEPAY_HMAC_SECRET || '').trim(),
    oauthClientId: String(cfg.oauthClientId || process.env.SEPAY_OAUTH_CLIENT_ID || '').trim(),
    oauthClientSecret: String(cfg.oauthClientSecret || process.env.SEPAY_OAUTH_CLIENT_SECRET || '').trim(),
    userApiToken: getEffectiveUserApiToken(cfg).token,
    packages: Array.isArray(cfg.packages) ? cfg.packages.map(p => ({ ...p, features: [...(p.features || [])] })) : [],
    vouchers: normalizeVouchersList(cfg.vouchers),
  };

  const hasConfigured = Boolean(
    fullConfig.accountNumber ||
      fullConfig.apiKey ||
      fullConfig.hmacSecret ||
      fullConfig.oauthClientSecret ||
      fullConfig.userApiToken ||
      fullConfig.vouchers?.length ||
      store.orders.length > 0 ||
      store.webhooks.length > 0 ||
      Object.keys(store.vips).length > 0
  );

  return {
    ok: true,
    hasConfigured,
    record: {
      id: 'default',
      config: fullConfig,
      orders: store.orders,
      webhooks: store.webhooks,
      vips: store.vips,
      claimedVouchers: store.claimedVouchers,
      exportedAt: new Date().toISOString(),
    },
  };
}

async function restoreAdminSepayBackup(req: any): Promise<{
  ok: true;
  restoredConfig: boolean;
  ordersCount: number;
  webhooksCount: number;
  vipsCount: number;
}> {
  await verifyAdminCaller(req);
  const body = parseBody(req);
  const record =
    body.record && typeof body.record === 'object' ? (body.record as Record<string, any>) : body;
  const mergeOnly = body.mergeOnly === true;
  const store = getStore();
  const prevCfg = store.config;
  let restoredConfig = false;

  const incomingCfg =
    record?.config && typeof record.config === 'object'
      ? (record.config as Partial<StoredSepayConfig>)
      : null;

  if (incomingCfg) {
    const prevHasSecrets = Boolean(
      prevCfg.apiKey || prevCfg.hmacSecret || prevCfg.oauthClientSecret || prevCfg.userApiToken
    );
    const shouldHydrateConfig = !mergeOnly || !prevHasSecrets || store.orders.length === 0;
    if (shouldHydrateConfig) {
      const allowedAuthTypes: SepayAuthType[] = ['api_key', 'hmac_sha256', 'oauth2', 'none'];
      const nextAuthType = allowedAuthTypes.includes(incomingCfg.authType as SepayAuthType)
        ? (incomingCfg.authType as SepayAuthType)
        : prevCfg.authType;
      const bounds = normalizeSuffixBounds(
        incomingCfg.orderSuffixMinLength ?? prevCfg.orderSuffixMinLength,
        incomingCfg.orderSuffixMaxLength ?? prevCfg.orderSuffixMaxLength
      );
      let safeWebhookUrl = prevCfg.webhookUrl || DEFAULT_WEBHOOK_URL;
      if (incomingCfg.webhookUrl !== undefined) {
        try {
          safeWebhookUrl = normalizeConfiguredWebhookUrl(incomingCfg.webhookUrl);
        } catch {
          safeWebhookUrl = prevCfg.webhookUrl || DEFAULT_WEBHOOK_URL;
        }
      }
      const nextPackages =
        Array.isArray(incomingCfg.packages) && incomingCfg.packages.length > 0
          ? incomingCfg.packages.slice(0, 12).map((item: any, idx: number) => ({
              id: String(item.id || `vip_custom_${idx + 1}`).trim().slice(0, 64),
              name: String(item.name || 'Gói VIP').trim().slice(0, 120),
              subtitle: item.subtitle ? String(item.subtitle).trim().slice(0, 240) : '',
              priceVnd: Math.max(1000, Math.round(Number(item.priceVnd) || 50000)),
              durationDays: Math.max(1, Math.min(3650, Math.round(Number(item.durationDays) || 365))),
              badgeText: item.badgeText ? String(item.badgeText).trim().slice(0, 40) : '',
              isPopular: Boolean(item.isPopular),
              isActive: item.isActive !== false,
              features: Array.isArray(item.features)
                ? item.features.map((f: unknown) => String(f || '').trim()).filter(Boolean).slice(0, 12)
                : [],
            }))
          : prevCfg.packages;

      const pickSecret = (incomingVal: unknown, prevVal?: string): string => {
        if (typeof incomingVal === 'string') {
          const t = incomingVal.trim();
          if (t || !mergeOnly) return t;
        }
        return String(prevVal || '').trim();
      };

      const nextCfg: StoredSepayConfig = {
        enabled: typeof incomingCfg.enabled === 'boolean' ? incomingCfg.enabled : prevCfg.enabled,
        bankCode: String(incomingCfg.bankCode || prevCfg.bankCode).trim().slice(0, 40) || 'MBBank',
        bankName: String(incomingCfg.bankName || prevCfg.bankName).trim().slice(0, 120) || 'MB Bank',
        accountNumber: String(incomingCfg.accountNumber ?? prevCfg.accountNumber ?? '').trim().slice(0, 40),
        accountHolder: String(incomingCfg.accountHolder ?? prevCfg.accountHolder ?? '').trim().slice(0, 120),
        subAccount:
          typeof incomingCfg.subAccount === 'string'
            ? incomingCfg.subAccount.trim().slice(0, 40)
            : prevCfg.subAccount || '',
        orderPrefix: normalizeOrderPrefix(incomingCfg.orderPrefix || prevCfg.orderPrefix),
        orderSuffixMinLength: bounds.minLen,
        orderSuffixMaxLength: bounds.maxLen,
        orderSuffixType: 'integer',
        webhookUrl: safeWebhookUrl,
        qrTemplate: normalizeQrTemplate(incomingCfg.qrTemplate ?? prevCfg.qrTemplate),
        packages: nextPackages,
        vouchers: Array.isArray(incomingCfg.vouchers)
          ? normalizeVouchersList(incomingCfg.vouchers)
          : prevCfg.vouchers || [],
        authType: nextAuthType,
        apiKey: pickSecret(incomingCfg.apiKey, prevCfg.apiKey),
        hmacSecret: pickSecret(incomingCfg.hmacSecret, prevCfg.hmacSecret),
        oauthClientId:
          typeof incomingCfg.oauthClientId === 'string'
            ? incomingCfg.oauthClientId.trim().slice(0, 120)
            : prevCfg.oauthClientId || '',
        oauthClientSecret: pickSecret(incomingCfg.oauthClientSecret, prevCfg.oauthClientSecret),
        userApiToken: pickSecret(incomingCfg.userApiToken, prevCfg.userApiToken).slice(0, 512),
        updatedAt: new Date().toISOString(),
      };
      persistConfig(nextCfg);
      restoredConfig = true;
    }
  }

  const incomingOrdersRaw = Array.isArray(record?.orders)
    ? record.orders
    : Array.isArray(body.orders)
    ? body.orders
    : [];
  const orderMap = new Map<string, PaymentOrder>();
  for (const o of store.orders) {
    if (o?.orderCode) orderMap.set(o.orderCode, o);
  }
  for (const rawOrd of incomingOrdersRaw) {
    if (!rawOrd || typeof rawOrd !== 'object' || !rawOrd.orderCode) continue;
    const ord = rawOrd as PaymentOrder;
    const existing = orderMap.get(ord.orderCode);
    if (
      !existing ||
      (!mergeOnly && existing.status !== 'paid') ||
      (ord.status === 'paid' && existing.status !== 'paid')
    ) {
      orderMap.set(ord.orderCode, ord);
    }
  }
  const mergedOrders = Array.from(orderMap.values()).sort(
    (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  );
  persistOrders(mergedOrders);

  const incomingWebhooksRaw = Array.isArray(record?.webhooks)
    ? record.webhooks
    : Array.isArray(body.webhooks)
    ? body.webhooks
    : [];
  const whMap = new Map<string, SepayWebhookLog>();
  for (const w of store.webhooks) {
    if (w?.id) whMap.set(w.id, w);
  }
  for (const rawWh of incomingWebhooksRaw) {
    if (!rawWh || typeof rawWh !== 'object' || !rawWh.id) continue;
    const w = rawWh as SepayWebhookLog;
    if (!whMap.has(w.id) || !mergeOnly) {
      whMap.set(w.id, w);
    }
  }
  const mergedWebhooks = Array.from(whMap.values()).sort(
    (a, b) => new Date(b.receivedAt || 0).getTime() - new Date(a.receivedAt || 0).getTime()
  );
  const latestStore = getStore();
  latestStore.webhooks = mergedWebhooks.slice(0, 200);
  writeJsonFile(WEBHOOKS_FILE, latestStore.webhooks);

  const incomingVips =
    record?.vips && typeof record.vips === 'object' ? (record.vips as Record<string, StoredVipRecord>) : {};
  const nextVips: Record<string, StoredVipRecord> = { ...store.vips };
  for (const [uid, rec] of Object.entries(incomingVips)) {
    if (!uid || !rec || typeof rec !== 'object') continue;
    const existing = nextVips[uid];
    if (!existing || (!mergeOnly && !existing.isVip) || (rec.isVip && !existing.isVip)) {
      nextVips[uid] = rec;
    }
  }
  persistVips(nextVips);

  const incomingClaimed =
    record?.claimedVouchers && typeof record.claimedVouchers === 'object'
      ? (record.claimedVouchers as Record<string, UserClaimedVoucher[]>)
      : {};
  const nextClaimed: Record<string, UserClaimedVoucher[]> = { ...store.claimedVouchers };
  for (const [uid, list] of Object.entries(incomingClaimed)) {
    if (!uid || !Array.isArray(list)) continue;
    const existingList = Array.isArray(nextClaimed[uid]) ? nextClaimed[uid] : [];
    const combined = mergeOnly ? [...existingList] : [];
    const seenMerged = new Set(combined.map(c => c.id));
    for (const c of list) {
      if (c?.id && !seenMerged.has(c.id)) {
        seenMerged.add(c.id);
        combined.push(c);
      }
    }
    if (!mergeOnly) {
      for (const c of existingList) {
        if (c?.id && !seenMerged.has(c.id)) {
          seenMerged.add(c.id);
          combined.push(c);
        }
      }
    }
    nextClaimed[uid] = combined;
  }
  persistClaimedVouchers(nextClaimed);

  return {
    ok: true,
    restoredConfig,
    ordersCount: latestStore.orders.length,
    webhooksCount: latestStore.webhooks.length,
    vipsCount: Object.keys(nextVips).length,
  };
}

function constantTimeEquals(aStr: string, bStr: string): boolean {
  const a = Buffer.from(aStr, 'utf8');
  const b = Buffer.from(bStr, 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

interface OAuthTokenPayload {
  sub: string;
  typ: 'access' | 'refresh';
  scope: string;
  iat: number;
  exp: number;
}

function signSepayOAuthToken(payload: OAuthTokenPayload, secret: string): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encodedPayload, 'utf8').digest('base64url');
  return `${encodedPayload}.${sig}`;
}

function verifySepayOAuthToken(
  token: string,
  secret: string,
  expectedTyp: 'access' | 'refresh',
  expectedClientId?: string
): { valid: boolean; payload?: OAuthTokenPayload; error?: string } {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, error: 'Định dạng Bearer Token OAuth 2.0 không hợp lệ.' };
  }
  const [encodedPayload, incomingSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload, 'utf8')
    .digest('base64url');
  if (!constantTimeEquals(incomingSig, expectedSig)) {
    return { valid: false, error: 'Chữ ký Token OAuth 2.0 không hợp lệ.' };
  }
  try {
    const decoded = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as OAuthTokenPayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!decoded || decoded.typ !== expectedTyp) {
      return { valid: false, error: 'Loại Token OAuth 2.0 không phù hợp.' };
    }
    if (!decoded.exp || decoded.exp <= nowSec) {
      return { valid: false, error: 'Token OAuth 2.0 đã hết hạn.' };
    }
    if (expectedClientId && decoded.sub !== expectedClientId) {
      return { valid: false, error: 'Client ID trong Token OAuth 2.0 không khớp.' };
    }
    return { valid: true, payload: decoded };
  } catch {
    return { valid: false, error: 'Không thể giải mã Token OAuth 2.0.' };
  }
}

function parseOAuthRequestBody(req: any): Record<string, any> {
  const raw = req?.body;
  if (!raw) return {};
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        return parsed && typeof parsed === 'object' ? parsed : {};
      } catch {
        return {};
      }
    }
    const params = new URLSearchParams(trimmed);
    const out: Record<string, string> = {};
    params.forEach((v, k) => {
      out[k] = v;
    });
    return out;
  }
  return typeof raw === 'object' ? raw : {};
}

interface SepayWebhookResult {
  statusCode: number;
  body: Record<string, any>;
}

function handleSepayOAuthToken(req: any): SepayWebhookResult {
  const cfg = getStore().config;
  const expectedClientId = String(
    cfg.oauthClientId || process.env.SEPAY_OAUTH_CLIENT_ID || ''
  ).trim();
  const expectedClientSecret = String(
    cfg.oauthClientSecret || process.env.SEPAY_OAUTH_CLIENT_SECRET || ''
  ).trim();

  if (!expectedClientId || !expectedClientSecret) {
    return {
      statusCode: 400,
      body: {
        error: 'invalid_client',
        error_description: 'OAuth 2.0 Client ID và Client Secret chưa được cấu hình trên máy chủ.',
      },
    };
  }

  const body = parseOAuthRequestBody(req);
  const authHeader = String(req?.headers?.authorization || req?.headers?.Authorization || '').trim();
  let basicClientId = '';
  let basicClientSecret = '';
  if (authHeader.toLowerCase().startsWith('basic ')) {
    try {
      const decoded = Buffer.from(authHeader.slice(6).trim(), 'base64').toString('utf8');
      const colonIdx = decoded.indexOf(':');
      if (colonIdx >= 0) {
        basicClientId = decodeURIComponent(decoded.slice(0, colonIdx));
        basicClientSecret = decodeURIComponent(decoded.slice(colonIdx + 1));
      }
    } catch {
      // ignore
    }
  }

  const incomingClientId = String(
    basicClientId || body.client_id || body.clientId || ''
  ).trim();
  const incomingClientSecret = String(
    basicClientSecret || body.client_secret || body.clientSecret || ''
  ).trim();
  const incomingRefreshToken = String(
    body.refresh_token || body.refreshToken || ''
  ).trim();
  const grantType = String(
    body.grant_type || (incomingRefreshToken ? 'refresh_token' : 'client_credentials')
  )
    .trim()
    .toLowerCase();

  const usesCamelCaseClient =
    Boolean(body.clientId || body.clientSecret || body.refreshToken) && !body.grant_type;

  if (grantType === 'refresh_token') {
    if (!incomingRefreshToken) {
      return {
        statusCode: 400,
        body: {
          error: 'invalid_request',
          error_description: 'Thiếu refresh_token.',
        },
      };
    }
    if (incomingClientId && !constantTimeEquals(incomingClientId, expectedClientId)) {
      return {
        statusCode: 401,
        body: {
          error: 'invalid_client',
          error_description: 'Client ID không hợp lệ.',
        },
      };
    }
    const verifiedRefresh = verifySepayOAuthToken(
      incomingRefreshToken,
      expectedClientSecret,
      'refresh',
      expectedClientId
    );
    if (!verifiedRefresh.valid) {
      return {
        statusCode: 401,
        body: {
          error: 'invalid_grant',
          error_description: verifiedRefresh.error || 'Refresh token không hợp lệ hoặc đã hết hạn.',
        },
      };
    }
  } else if (grantType === 'client_credentials' || grantType === 'password') {
    if (
      !incomingClientId ||
      !incomingClientSecret ||
      !constantTimeEquals(incomingClientId, expectedClientId) ||
      !constantTimeEquals(incomingClientSecret, expectedClientSecret)
    ) {
      return {
        statusCode: 401,
        body: {
          error: 'invalid_client',
          error_description: 'client_id hoặc client_secret không chính xác.',
        },
      };
    }
  } else {
    return {
      statusCode: 400,
      body: {
        error: 'unsupported_grant_type',
        error_description: 'Chỉ hỗ trợ grant_type=client_credentials hoặc grant_type=refresh_token.',
      },
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const accessExpiresIn = 3600;
  const refreshExpiresIn = 30 * 86400;

  const accessToken = signSepayOAuthToken(
    {
      sub: expectedClientId,
      typ: 'access',
      scope: 'webhook',
      iat: nowSec,
      exp: nowSec + accessExpiresIn,
    },
    expectedClientSecret
  );
  const refreshToken = signSepayOAuthToken(
    {
      sub: expectedClientId,
      typ: 'refresh',
      scope: 'webhook',
      iat: nowSec,
      exp: nowSec + refreshExpiresIn,
    },
    expectedClientSecret
  );

  return {
    statusCode: 200,
    body: {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: accessExpiresIn,
      refresh_token: refreshToken,
      scope: 'webhook',
      ...(usesCamelCaseClient
        ? {
            data: {
              accessToken,
              refreshToken,
              expiredIn: accessExpiresIn,
            },
          }
        : {}),
    },
  };
}

function verifyWebhookAuth(req: any, cfg: StoredSepayConfig): { ok: boolean; method: string; error?: string } {
  const authType = cfg.authType || 'none';
  if (authType === 'none') {
    return { ok: true, method: 'none' };
  }

  if (authType === 'api_key') {
    const expectedKey = String(cfg.apiKey || process.env.SEPAY_WEBHOOK_API_KEY || '').trim();
    if (!expectedKey) {
      return { ok: true, method: 'api_key' };
    }
    const authHeader = String(req?.headers?.authorization || req?.headers?.Authorization || '').trim();
    const xApiKey = String(req?.headers?.['x-api-key'] || '').trim();
    const queryKey = String(req?.query?.api_key || req?.query?.key || '').trim();

    let incomingKey = '';
    if (authHeader) {
      if (/^Apikey\s+/i.test(authHeader)) {
        incomingKey = authHeader.replace(/^Apikey\s+/i, '').trim();
      } else if (/^Bearer\s+/i.test(authHeader)) {
        incomingKey = authHeader.replace(/^Bearer\s+/i, '').trim();
      } else {
        incomingKey = authHeader;
      }
    } else if (xApiKey) {
      incomingKey = xApiKey;
    } else if (queryKey) {
      incomingKey = queryKey;
    }

    if (!incomingKey || !constantTimeEquals(incomingKey, expectedKey)) {
      return { ok: false, method: 'api_key', error: 'API Key xác thực SePay Webhook không hợp lệ hoặc thiếu.' };
    }
    return { ok: true, method: 'api_key' };
  }

  if (authType === 'oauth2') {
    const expectedClientId = String(
      cfg.oauthClientId || process.env.SEPAY_OAUTH_CLIENT_ID || ''
    ).trim();
    const expectedSecret = String(
      cfg.oauthClientSecret || process.env.SEPAY_OAUTH_CLIENT_SECRET || ''
    ).trim();
    if (!expectedClientId || !expectedSecret) {
      return {
        ok: false,
        method: 'oauth2',
        error: 'OAuth 2.0 Client ID và Client Secret chưa được cấu hình đầy đủ trên máy chủ.',
      };
    }
    const authHeader = String(req?.headers?.authorization || req?.headers?.Authorization || '').trim();
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    const token = match ? match[1].trim() : '';
    if (!token) {
      return { ok: false, method: 'oauth2', error: 'Thiếu header Authorization: Bearer {access_token}.' };
    }
    const verified = verifySepayOAuthToken(
      token,
      expectedSecret,
      'access',
      expectedClientId
    );
    if (!verified.valid) {
      return { ok: false, method: 'oauth2', error: verified.error || 'OAuth 2.0 Access Token không hợp lệ.' };
    }
    return { ok: true, method: 'oauth2' };
  }

  if (authType === 'hmac_sha256') {
    const secret = String(cfg.hmacSecret || process.env.SEPAY_HMAC_SECRET || '').trim();
    if (!secret) {
      return { ok: false, method: 'hmac_sha256', error: 'SePay HMAC Secret chưa được cấu hình trên máy chủ.' };
    }
    const sigHeader = String(req?.headers?.['x-sepay-signature'] || '').trim();
    const tsHeader = String(req?.headers?.['x-sepay-timestamp'] || '').trim();

    if (!tsHeader || !/^\d+$/.test(tsHeader)) {
      return {
        ok: false,
        method: 'hmac_sha256',
        error: 'Thiếu hoặc sai định dạng header X-SePay-Timestamp (Unix timestamp giây).',
      };
    }
    const tsNum = Number(tsHeader);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > 300) {
      return {
        ok: false,
        method: 'hmac_sha256',
        error: 'X-SePay-Timestamp đã hết hạn hoặc chênh lệch quá 300 giây.',
      };
    }

    const sigMatch = sigHeader.match(/^sha256=([a-f0-9]{64})$/i);
    if (!sigMatch) {
      return {
        ok: false,
        method: 'hmac_sha256',
        error: 'Thiếu hoặc sai định dạng header X-SePay-Signature (chuẩn: sha256={hex_64}).',
      };
    }
    const incomingHex = sigMatch[1].toLowerCase();

    let rawBodyStr = '';
    if (req?.rawBody !== undefined && req.rawBody !== null) {
      rawBodyStr = Buffer.isBuffer(req.rawBody) ? req.rawBody.toString('utf8') : String(req.rawBody);
    } else if (typeof req?.body === 'string') {
      rawBodyStr = req.body;
    } else {
      rawBodyStr = JSON.stringify(req?.body ?? {});
    }

    const payloadToSign = `${tsHeader}.${rawBodyStr}`;
    const expectedHex = crypto
      .createHmac('sha256', secret)
      .update(payloadToSign, 'utf8')
      .digest('hex')
      .toLowerCase();

    if (!constantTimeEquals(incomingHex, expectedHex)) {
      return { ok: false, method: 'hmac_sha256', error: 'Chữ ký HMAC-SHA256 (X-SePay-Signature) không khớp.' };
    }
    return { ok: true, method: 'hmac_sha256' };
  }

  return { ok: false, method: authType, error: 'Phương thức xác thực không được hỗ trợ.' };
}

function extractOrderCodeFromWebhook(payload: Record<string, any>, store: SepayStore): string {
  const directCode = String(payload.code || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (directCode && store.orders.some(o => o.orderCode === directCode)) {
    return directCode;
  }

  const searchSpace = `${String(payload.code || '')} ${String(payload.content || '')} ${String(
    payload.description || ''
  )}`.toUpperCase();

  const prioritizedOrders = [
    ...store.orders.filter(o => o.status === 'pending' || o.status === 'underpaid'),
    ...store.orders.filter(o => o.status !== 'pending' && o.status !== 'underpaid'),
  ];
  for (const ord of prioritizedOrders) {
    if (ord.orderCode && hasOrderCodeMatch(searchSpace, ord.orderCode)) {
      return ord.orderCode;
    }
  }

  const prefix = normalizeOrderPrefix(store.config.orderPrefix);
  const { minLen, maxLen } = normalizeSuffixBounds(
    store.config.orderSuffixMinLength,
    store.config.orderSuffixMaxLength
  );
  const regex = new RegExp(`\\b(${prefix}\\d{${minLen},${maxLen}})\\b`, 'i');
  const match = searchSpace.match(regex);
  if (match?.[1]) {
    return match[1].toUpperCase();
  }
  return directCode;
}

function processSepayWebhook(
  req: any,
  options?: { bypassHeaderAuth?: boolean; authMethodLabel?: string }
): SepayWebhookResult {
  const store = getStore();
  const cfg = store.config;

  const authCheck = options?.bypassHeaderAuth
    ? { ok: true, method: options.authMethodLabel || 'demo_simulate' }
    : verifyWebhookAuth(req, cfg);

  if (!authCheck.ok) {
    return {
      statusCode: 401,
      body: { success: false, message: authCheck.error || 'Unauthorized' },
    };
  }

  const payload = parseBody(req);
  const sepayTxId = Number(payload.id || 0);
  const transferType = String(payload.transferType || '').toLowerCase() === 'out' ? 'out' : 'in';
  const transferAmount = Math.max(0, Number(payload.transferAmount) || 0);
  const gateway = String(payload.gateway || 'Bank').trim();
  const transactionDate = String(payload.transactionDate || new Date().toISOString()).trim();
  const accountNumber = String(payload.accountNumber || '').trim();
  const subAccount = payload.subAccount ? String(payload.subAccount).trim() : null;
  const content = String(payload.content || '').trim();
  const referenceCode = payload.referenceCode ? String(payload.referenceCode).trim() : '';
  const description = payload.description ? String(payload.description).trim() : '';
  const accumulated = payload.accumulated !== undefined ? Number(payload.accumulated) : undefined;
  const now = new Date().toISOString();

  if (
    sepayTxId > 0 &&
    store.webhooks.some(
      w => w.sepayTransactionId === sepayTxId && w.matchStatus !== 'duplicate_ignored'
    )
  ) {
    const dupLog: SepayWebhookLog = {
      id: `wh_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      sepayTransactionId: sepayTxId,
      gateway,
      transactionDate,
      accountNumber,
      subAccount,
      code: payload.code ? String(payload.code) : null,
      content,
      transferType,
      transferAmount,
      accumulated,
      referenceCode,
      description,
      matchStatus: 'duplicate_ignored',
      authMethod: authCheck.method,
      receivedAt: now,
    };
    persistWebhooks([dupLog, ...store.webhooks]);
    return {
      statusCode: 200,
      body: { success: true, duplicate: true, message: 'Giao dịch đã được xử lý trước đó.' },
    };
  }

  if (transferType !== 'in') {
    const outLog: SepayWebhookLog = {
      id: `wh_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      sepayTransactionId: sepayTxId,
      gateway,
      transactionDate,
      accountNumber,
      subAccount,
      code: payload.code ? String(payload.code) : null,
      content,
      transferType,
      transferAmount,
      accumulated,
      referenceCode,
      description,
      matchStatus: 'ignored_out',
      authMethod: authCheck.method,
      receivedAt: now,
    };
    persistWebhooks([outLog, ...store.webhooks]);
    return {
      statusCode: 200,
      body: { success: true, ignored: true, reason: 'outgoing_transfer' },
    };
  }

  let matchedOrderCode = extractOrderCodeFromWebhook(payload, store);
  let orderIdx = matchedOrderCode
    ? store.orders.findIndex(o => o.orderCode === matchedOrderCode)
    : -1;

  if (orderIdx >= 0) {
    const candidate = store.orders[orderIdx];
    if (
      isSepayTxConsumedByOtherOrder(store, sepayTxId, candidate.orderCode) ||
      !isTxCreatedForOrder(transactionDate, candidate.createdAt)
    ) {
      orderIdx = -1;
    }
  }

  if (orderIdx < 0 && !matchedOrderCode && transferAmount > 0) {
    const exactPendingMatches = store.orders.filter(
      o =>
        o.status === 'pending' &&
        Math.abs(o.amountVnd - transferAmount) < 100 &&
        !isSepayTxConsumedByOtherOrder(store, sepayTxId, o.orderCode) &&
        isTxCreatedForOrder(transactionDate, o.createdAt)
    );
    if (exactPendingMatches.length === 1) {
      matchedOrderCode = exactPendingMatches[0].orderCode;
      orderIdx = store.orders.findIndex(o => o.orderCode === matchedOrderCode);
    }
  }

  if (orderIdx < 0) {
    const unmatchedLog: SepayWebhookLog = {
      id: `wh_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      sepayTransactionId: sepayTxId,
      gateway,
      transactionDate,
      accountNumber,
      subAccount,
      code: payload.code ? String(payload.code) : null,
      content,
      transferType,
      transferAmount,
      accumulated,
      referenceCode,
      description,
      ...(matchedOrderCode ? { matchedOrderCode } : {}),
      matchStatus: 'unmatched',
      authMethod: authCheck.method,
      receivedAt: now,
    };
    persistWebhooks([unmatchedLog, ...store.webhooks]);
    return {
      statusCode: 200,
      body: {
        success: true,
        invoiceId: matchedOrderCode || (payload.code ? String(payload.code) : null),
        matched: false,
        orderCode: matchedOrderCode || null,
        message: 'Đã tiếp nhận webhook giao dịch nhưng chưa khớp mã đơn hàng chờ thanh toán.',
      },
    };
  }

  const order = store.orders[orderIdx];
  const isPaid = transferAmount >= order.amountVnd;
  const nextStatus: SepayOrderStatus = isPaid ? 'paid' : 'underpaid';

  const updatedOrder: PaymentOrder = {
    ...order,
    status: order.status === 'paid' ? 'paid' : nextStatus,
    sepayTransactionId: sepayTxId || order.sepayTransactionId,
    sepayReferenceCode: referenceCode || order.sepayReferenceCode,
    sepayGateway: gateway || order.sepayGateway,
    paidAmountVnd: transferAmount,
    ...(isPaid ? { paidAt: now } : {}),
    updatedAt: now,
  };

  const nextOrders = [...store.orders];
  nextOrders[orderIdx] = updatedOrder;
  persistOrders(nextOrders);

  let activatedVip: StoredVipRecord | undefined;
  if (isPaid && updatedOrder.uid && (updatedOrder.orderType === 'vip_package' || (updatedOrder.durationDays || 0) > 0)) {
    activatedVip = activateVipForUser({
      uid: updatedOrder.uid,
      userEmail: updatedOrder.userEmail,
      userName: updatedOrder.userName,
      vipTier: updatedOrder.packageId,
      vipPackageName: updatedOrder.packageName,
      durationDays: updatedOrder.durationDays || 30,
      orderCode: updatedOrder.orderCode,
      source: 'sepay',
    });
  }

  const logEntry: SepayWebhookLog = {
    id: `wh_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    sepayTransactionId: sepayTxId,
    gateway,
    transactionDate,
    accountNumber,
    subAccount,
    code: payload.code ? String(payload.code) : matchedOrderCode,
    content,
    transferType,
    transferAmount,
    accumulated,
    referenceCode,
    description,
    matchedOrderCode: updatedOrder.orderCode,
    matchStatus: isPaid ? 'matched_paid' : 'underpaid',
    authMethod: authCheck.method,
    receivedAt: now,
  };
  persistWebhooks([logEntry, ...store.webhooks]);

  return {
    statusCode: 200,
    body: {
      success: true,
      invoiceId: updatedOrder.orderCode,
      matched: true,
      order: updatedOrder,
      vipActivated: Boolean(activatedVip),
      vipStatus: activatedVip ? normalizeVipStatusRecord(activatedVip) : undefined,
    },
  };
}

async function simulateSepayDemoPayment(req: any): Promise<Record<string, any>> {
  await verifyAdminCaller(req);
  const body = parseBody(req);
  const store = getStore();
  const code = String(body.orderCode || '').trim().toUpperCase();
  if (!code) {
    throw new Error('Thiếu mã đơn hàng để chạy Sandbox thành công.');
  }

  const orderIdx = store.orders.findIndex(o => o.orderCode === code);
  if (orderIdx < 0) {
    throw new Error(`Không tìm thấy đơn hàng ${code}.`);
  }

  const order = store.orders[orderIdx];
  if (order.status === 'cancelled') {
    throw new Error(`Đơn hàng ${code} đã bị hủy.`);
  }

  const buildFreshQr = (ord: PaymentOrder): PaymentOrder => ({
    ...ord,
    qrUrl: buildSepayQrUrl({
      bankCode: store.config.bankCode,
      accountNumber: store.config.accountNumber,
      subAccount: store.config.subAccount,
      amountVnd: ord.amountVnd,
      orderCode: ord.orderCode,
      qrTemplate: store.config.qrTemplate,
    }),
  });

  if (order.status === 'paid') {
    let existingVip = order.uid ? store.vips[order.uid] : undefined;
    if (order.uid && (!existingVip?.isVip || existingVip.vipOrderCode !== order.orderCode) && (order.orderType === 'vip_package' || (order.durationDays || 0) > 0)) {
      existingVip = activateVipForUser({
        uid: order.uid,
        userEmail: order.userEmail,
        userName: order.userName,
        vipTier: order.packageId,
        vipPackageName: order.packageName,
        durationDays: order.durationDays || 365,
        orderCode: order.orderCode,
        source: 'admin',
      });
    }
    return {
      ok: true,
      sandbox: true,
      order: buildFreshQr(order),
      vipStatus: normalizeVipStatusRecord(existingVip),
    };
  }

  const now = new Date().toISOString();
  const sandboxTxId = 900000000 + crypto.randomInt(100000, 99999999);
  const sandboxRef = `SANDBOX-${order.orderCode}`;

  const updatedOrder: PaymentOrder = buildFreshQr({
    ...order,
    status: 'paid',
    sepayTransactionId: sandboxTxId,
    sepayReferenceCode: sandboxRef,
    sepayGateway: store.config.bankCode || 'SePay Sandbox',
    paidAmountVnd: order.amountVnd,
    paidAt: now,
    updatedAt: now,
    adminNote: order.adminNote
      ? `${order.adminNote} · Sandbox thành công (Admin)`
      : 'Sandbox thành công (Admin)',
  });

  const nextOrders = [...store.orders];
  nextOrders[orderIdx] = updatedOrder;
  persistOrders(nextOrders);

  let activatedVip: StoredVipRecord | undefined;
  if (updatedOrder.uid && (updatedOrder.orderType === 'vip_package' || (updatedOrder.durationDays || 0) > 0)) {
    activatedVip = activateVipForUser({
      uid: updatedOrder.uid,
      userEmail: updatedOrder.userEmail,
      userName: updatedOrder.userName,
      vipTier: updatedOrder.packageId,
      vipPackageName: updatedOrder.packageName,
      durationDays: updatedOrder.durationDays || 365,
      orderCode: updatedOrder.orderCode,
      source: 'admin',
    });
  }

  const sandboxLog: SepayWebhookLog = {
    id: `wh_sandbox_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    sepayTransactionId: sandboxTxId,
    gateway: `${store.config.bankCode || 'MBBank'} (Sandbox Admin)`,
    transactionDate: now,
    accountNumber: store.config.subAccount || store.config.accountNumber,
    subAccount: store.config.subAccount || null,
    code: updatedOrder.orderCode,
    content: `SANDBOX ${updatedOrder.orderCode}`,
    transferType: 'in',
    transferAmount: updatedOrder.amountVnd,
    referenceCode: sandboxRef,
    description: 'Sandbox thành công kích hoạt trực tiếp bởi Admin',
    matchedOrderCode: updatedOrder.orderCode,
    matchStatus: 'matched_paid',
    authMethod: 'admin_sandbox',
    receivedAt: now,
  };
  persistWebhooks([sandboxLog, ...store.webhooks]);

  return {
    ok: true,
    sandbox: true,
    order: updatedOrder,
    vipStatus: normalizeVipStatusRecord(activatedVip),
  };
}

function formatVietnamDateTime(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  return `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second}`;
}

function maskSecretForInspector(secret: string): string {
  const clean = String(secret || '').trim();
  if (!clean) return '';
  if (clean.length <= 10) return '****';
  return `${clean.slice(0, 6)}...${clean.slice(-4)}`;
}

function isDisallowedOutboundIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!normalized) return true;
  if (normalized === '::1' || normalized === '::' || normalized === '0.0.0.0') return true;
  if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) {
    return true;
  }
  const v4 = normalized.startsWith('::ffff:') ? normalized.slice(7) : normalized;
  if (net.isIPv4(v4)) {
    const octets = v4.split('.').map(n => Number(n));
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

async function assertSafeOutboundWebhookUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Webhook URL kiểm tra không hợp lệ. Vui lòng nhập URL đầy đủ bắt đầu bằng https://');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Webhook URL chỉ hỗ trợ giao thức http:// hoặc https://.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error(
      'Không thể gửi POST trực tiếp từ server tới localhost/mạng nội bộ. Hãy dùng chế độ "Gửi thử nội bộ" hoặc nhập tên miền HTTPS công khai.'
    );
  }
  if (net.isIP(hostname) && isDisallowedOutboundIp(hostname)) {
    throw new Error('Địa chỉ IP đích thuộc dải nội bộ/hệ thống nên không được phép gửi POST trực tiếp.');
  }
  try {
    const records = await dns.promises.lookup(hostname, { all: true });
    if (!records.length || records.some(r => isDisallowedOutboundIp(r.address))) {
      throw new Error('Tên miền đích phân giải về địa chỉ IP nội bộ nên bị từ chối.');
    }
  } catch (err: any) {
    if (err?.message?.includes('nội bộ')) throw err;
    throw new Error(`Không thể phân giải DNS cho tên miền "${hostname}".`);
  }
  return parsed;
}

function buildWebhookDiagnosticHint(params: {
  statusCode: number;
  targetUrl: string;
  redirectLocation: string | null;
  rawText?: string;
}): string | null {
  const { statusCode, targetUrl, redirectLocation, rawText } = params;
  if (statusCode >= 300 && statusCode < 400) {
    const loc = redirectLocation || '';
    if (
      loc.includes('__cookie_check.html') ||
      loc.includes('accounts.google.com') ||
      /ais-(dev|pre).*\.run\.app/i.test(targetUrl)
    ) {
      return `Endpoint trả về HTTP ${statusCode} chuyển hướng tới "${loc || '/__cookie_check.html'}". Khi bạn mở trong trình duyệt thì thấy {"status":"ready"} vì trình duyệt đã có cookie đăng nhập Google, nhưng máy chủ SePay bên ngoài không có cookie này nên bị Google Frontend chặn bằng HTTP 302. Hãy triển khai lên Vercel / tên miền công khai (ví dụ: https://tyt.slhd.id.vn/hooks/sepay-payment) thay vì dùng link ais-dev/ais-pre.`;
    }
    if (targetUrl.startsWith('http://') && loc.startsWith('https://')) {
      return `Endpoint trả về HTTP ${statusCode} do đang dùng http:// và server tự chuyển hướng sang https:// (${loc}). SePay không tự đi theo redirect khi gửi POST — hãy đổi Webhook URL thành ${loc}.`;
    }
    return `Endpoint trả về HTTP ${statusCode}${loc ? ` chuyển hướng tới ${loc}` : ''}. SePay Webhook KHÔNG đi theo lệnh chuyển hướng (301/302/307/308). Kiểm tra xem tên miền có bị redirect (www ↔ non-www, domain phụ → domain chính, hoặc bật Vercel Authentication / Cloudflare Bot Fight Mode) hay không và khai báo đúng URL đích cuối cùng trả HTTP 200.`;
  }
  if (statusCode === 401) {
    return 'Endpoint trả về HTTP 401 Unauthorized: Kiểu xác thực hoặc khóa (API Key / HMAC Secret / OAuth2 Client) giữa cấu hình SePay và máy chủ chưa khớp.';
  }
  if (statusCode === 404) {
    if (rawText && /DEPLOYMENT_NOT_FOUND|NOT_FOUND/i.test(rawText)) {
      return 'Tên miền đích trả về HTTP 404 từ Vercel (DEPLOYMENT_NOT_FOUND / NOT_FOUND): Domain này chưa có bản deploy hoạt động trên Vercel hoặc chưa gắn domain vào project Vercel. Hãy deploy project lên Vercel và kiểm tra tab Domains.';
    }
    return 'Endpoint trả về HTTP 404 Not Found: Đường dẫn này chưa được trỏ về handler SePay. Hãy dùng /hooks/sepay-payment, /api/hooks/... hoặc /api/sepay/webhook-hook.';
  }
  if (statusCode >= 500) {
    return `Endpoint trả về lỗi máy chủ HTTP ${statusCode}. Hãy kiểm tra log trên Vercel Functions hoặc biến môi trường Firebase/SePay.`;
  }
  return null;
}

async function testAdminWebhookEndpoint(req: any): Promise<Record<string, any>> {
  await verifyAdminCaller(req);
  const body = parseBody(req);
  const store = getStore();
  const cfg = store.config;

  const deliveryMode: 'internal' | 'http_url' =
    body.deliveryMode === 'http_url' ? 'http_url' : 'internal';
  const requestedOrderCode = String(body.orderCode || '').trim().toUpperCase();
  const matchedOrder = requestedOrderCode
    ? store.orders.find(o => o.orderCode === requestedOrderCode)
    : undefined;

  const prefix = normalizeOrderPrefix(cfg.orderPrefix);
  const fallbackCode = `${prefix}${crypto.randomInt(100000, 999999)}`;
  const codeValue =
    body.code === null
      ? null
      : String(body.code || matchedOrder?.orderCode || fallbackCode).trim() || null;

  const accountNumber = String(
    body.accountNumber ?? (cfg.subAccount || cfg.accountNumber || '00010302003')
  ).trim();
  const subAccount =
    body.subAccount !== undefined
      ? body.subAccount === null || String(body.subAccount).trim() === ''
        ? null
        : String(body.subAccount).trim()
      : cfg.subAccount
      ? String(cfg.subAccount).trim()
      : null;

  const gateway = String(body.gateway || cfg.bankCode || 'MBBank').trim() || 'MBBank';
  const transferType: 'in' | 'out' =
    String(body.transferType || 'in').toLowerCase() === 'out' ? 'out' : 'in';
  const transferAmount = Math.max(
    0,
    Math.round(
      Number(body.transferAmount) ||
        matchedOrder?.amountVnd ||
        cfg.packages?.[0]?.priceVnd ||
        20000
    )
  );
  const referenceCode =
    String(body.referenceCode || '').trim() ||
    `FT${crypto.randomInt(10000000000000, 99999999999999)}`;
  const accumulated =
    body.accumulated !== undefined && Number.isFinite(Number(body.accumulated))
      ? Number(body.accumulated)
      : 419999;
  const transactionId =
    body.transactionId !== undefined && Number(body.transactionId) > 0
      ? Math.round(Number(body.transactionId))
      : 62000000 + crypto.randomInt(1000, 999999);
  const transactionDate =
    String(body.transactionDate || '').trim() || formatVietnamDateTime();

  const defaultContent = `MBVCB.${crypto.randomInt(1000000000, 9999999999)}.${crypto.randomInt(100000, 999999)}.${codeValue || fallbackCode}.CT tu 0891000650891 ${cfg.accountHolder || 'KHACH HANG'} toi ${accountNumber} ${cfg.accountHolder || 'TRAM Y TE'} tai MB- Ma GD ACSP/ cr${crypto.randomInt(100000, 999999)}`;
  const content = String(body.content || '').trim() || defaultContent;
  const description = String(body.description || '').trim() || `BankAPINotify ${content}`;

  const webhookPayload = {
    gateway,
    transactionDate,
    accountNumber,
    subAccount,
    code: codeValue,
    content,
    transferType,
    description,
    transferAmount,
    referenceCode,
    accumulated,
    id: transactionId,
  };
  const rawBody = JSON.stringify(webhookPayload);

  const authType = cfg.authType || 'none';
  const actualHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const maskedHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (authType === 'api_key') {
    const expectedKey = String(cfg.apiKey || process.env.SEPAY_WEBHOOK_API_KEY || '').trim();
    if (!expectedKey) {
      throw new Error('Chưa cấu hình SePay API Key. Hãy nhập và lưu API Key trước khi gửi thử.');
    }
    actualHeaders['Authorization'] = `Apikey ${expectedKey}`;
    maskedHeaders['Authorization'] = `Apikey ${maskSecretForInspector(expectedKey)}`;
  } else if (authType === 'hmac_sha256') {
    const hmacSecret = String(cfg.hmacSecret || process.env.SEPAY_HMAC_SECRET || '').trim();
    if (!hmacSecret) {
      throw new Error('Chưa cấu hình SePay HMAC Secret. Hãy nhập và lưu Secret trước khi gửi thử.');
    }
    const ts = String(Math.floor(Date.now() / 1000));
    const sigHex = crypto
      .createHmac('sha256', hmacSecret)
      .update(`${ts}.${rawBody}`, 'utf8')
      .digest('hex');
    actualHeaders['X-SePay-Timestamp'] = ts;
    actualHeaders['X-SePay-Signature'] = `sha256=${sigHex}`;
    maskedHeaders['X-SePay-Timestamp'] = ts;
    maskedHeaders['X-SePay-Signature'] = `sha256=${sigHex}`;
  } else if (authType === 'oauth2') {
    const clientId = String(cfg.oauthClientId || process.env.SEPAY_OAUTH_CLIENT_ID || '').trim();
    const clientSecret = String(
      cfg.oauthClientSecret || process.env.SEPAY_OAUTH_CLIENT_SECRET || ''
    ).trim();
    if (!clientId || !clientSecret) {
      throw new Error('Chưa cấu hình đầy đủ OAuth 2.0 Client ID và Client Secret trước khi gửi thử.');
    }
    const tokenResult = handleSepayOAuthToken({
      headers: {},
      body: {
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
      },
    });
    if (tokenResult.statusCode !== 200 || !tokenResult.body?.access_token) {
      throw new Error(
        tokenResult.body?.error_description || 'Không thể cấp phát Bearer Token OAuth 2.0 để gửi thử.'
      );
    }
    const accessToken = String(tokenResult.body.access_token);
    actualHeaders['Authorization'] = `Bearer ${accessToken}`;
    maskedHeaders['Authorization'] = `Bearer ${maskSecretForInspector(accessToken)}`;
  }

  const testedAt = new Date().toISOString();
  const testedAtVn = formatVietnamDateTime();

  if (deliveryMode === 'http_url') {
    const rawTarget = String(body.targetUrl || cfg.webhookUrl || DEFAULT_WEBHOOK_URL).trim();
    const parsedTarget = await assertSafeOutboundWebhookUrl(rawTarget);
    const t0 = performance.now();
    let resp: Response;
    try {
      resp = await fetch(parsedTarget.toString(), {
        method: 'POST',
        headers: actualHeaders,
        body: rawBody,
        redirect: 'manual',
        signal: AbortSignal.timeout(10000),
      });
    } catch (fetchErr: any) {
      const durationMs = Number((performance.now() - t0).toFixed(3));
      throw new Error(
        `Không kết nối được tới ${parsedTarget.toString()} (${durationMs}ms): ${fetchErr?.message || 'Timeout / Network error'}`
      );
    }
    const durationMs = Number((performance.now() - t0).toFixed(3));
    const redirectLocation = resp.headers.get('location') || null;
    const rawRespText = await resp.text();
    let parsedRespBody: Record<string, any>;
    try {
      parsedRespBody = rawRespText.trim() ? JSON.parse(rawRespText) : {};
    } catch {
      parsedRespBody = {
        rawText: rawRespText.slice(0, 1500),
      };
    }

    return {
      ok: true,
      deliveryMode: 'http_url',
      method: 'POST',
      targetUrl: parsedTarget.toString(),
      targetHost: parsedTarget.host,
      statusCode: resp.status,
      statusText: resp.statusText || (resp.status === 200 ? 'OK' : ''),
      durationMs,
      authTypeUsed: authType,
      redirectLocation,
      diagnosticHint: buildWebhookDiagnosticHint({
        statusCode: resp.status,
        targetUrl: parsedTarget.toString(),
        redirectLocation,
        rawText: rawRespText,
      }),
      testedAt,
      testedAtVn,
      transactionId,
      requestHeaders: maskedHeaders,
      webhookPayload,
      webhookResponse: parsedRespBody,
    };
  }

  const lowerHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(actualHeaders)) {
    lowerHeaders[k.toLowerCase()] = v;
  }

  const t0 = performance.now();
  const simResult = processSepayWebhook({
    headers: lowerHeaders,
    body: webhookPayload,
    rawBody,
  });
  const durationMs = Number((performance.now() - t0).toFixed(3));

  const configuredTarget = String(body.targetUrl || cfg.webhookUrl || DEFAULT_WEBHOOK_URL).trim();
  let targetHost = 'internal';
  try {
    targetHost = new URL(configuredTarget).host;
  } catch {
    targetHost = configuredTarget;
  }

  return {
    ok: true,
    deliveryMode: 'internal',
    method: 'POST',
    targetUrl: configuredTarget,
    targetHost,
    statusCode: simResult.statusCode,
    statusText: simResult.statusCode === 200 ? 'OK' : 'Error',
    durationMs,
    authTypeUsed: authType,
    redirectLocation: null,
    diagnosticHint: buildWebhookDiagnosticHint({
      statusCode: simResult.statusCode,
      targetUrl: configuredTarget,
      redirectLocation: null,
    }),
    testedAt,
    testedAtVn,
    transactionId,
    requestHeaders: maskedHeaders,
    webhookPayload,
    webhookResponse: simResult.body,
  };
}

async function adminMarkOrderPaid(req: any): Promise<{ ok: true; order: PaymentOrder }> {
  await verifyAdminCaller(req);
  const body = parseBody(req);
  const store = getStore();
  const code = String(body.orderCode || '').trim().toUpperCase();
  const orderIdx = store.orders.findIndex(o => o.orderCode === code);
  if (orderIdx < 0) {
    throw new Error(`Không tìm thấy đơn hàng ${code}.`);
  }
  const order = store.orders[orderIdx];
  const now = new Date().toISOString();
  const updatedOrder: PaymentOrder = {
    ...order,
    status: 'paid',
    paidAmountVnd: order.amountVnd,
    paidAt: now,
    updatedAt: now,
    adminNote: body.adminNote
      ? String(body.adminNote).trim()
      : order.adminNote
      ? `${order.adminNote} · Xác nhận thủ công bởi Admin`
      : 'Xác nhận thủ công bởi Admin',
  };
  const nextOrders = [...store.orders];
  nextOrders[orderIdx] = updatedOrder;
  persistOrders(nextOrders);

  if (updatedOrder.uid && (updatedOrder.orderType === 'vip_package' || (updatedOrder.durationDays || 0) > 0)) {
    activateVipForUser({
      uid: updatedOrder.uid,
      userEmail: updatedOrder.userEmail,
      userName: updatedOrder.userName,
      vipTier: updatedOrder.packageId,
      vipPackageName: updatedOrder.packageName,
      durationDays: updatedOrder.durationDays || 365,
      orderCode: updatedOrder.orderCode,
      source: 'admin',
    });
  }

  return { ok: true, order: updatedOrder };
}

async function testAdminSepayApiToken(req: any): Promise<SepayApiTokenTestResult> {
  await verifyAdminCaller(req);
  const body = parseBody(req);
  const store = getStore();

  const rawInputToken = String(body.userApiToken ?? body.token ?? '').trim();
  if (/[\r\n]/.test(rawInputToken) || rawInputToken.length > 512) {
    throw new Error('Định dạng API Access Token không hợp lệ.');
  }

  let token = rawInputToken;
  let tokenSource: 'input' | 'config' | 'env' = 'input';
  if (!token) {
    const resolved = getEffectiveUserApiToken(store.config);
    token = resolved.token;
    tokenSource = resolved.source === 'env' ? 'env' : 'config';
  }

  if (!token) {
    throw new Error(
      'Chưa có API Access Token từ my.sepay.vn/companyapi. Vui lòng dán token vào ô cấu hình hoặc thiết lập biến môi trường SEPAY_USER_API_TOKEN.'
    );
  }

  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  const [txOutcome, bankOutcome] = await Promise.allSettled([
    fetch('https://my.sepay.vn/userapi/transactions/list?limit=5', {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(10000),
    }),
    fetch('https://my.sepay.vn/userapi/bankaccounts/list', {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(10000),
    }),
  ]);

  if (txOutcome.status === 'rejected') {
    throw new Error(
      `Không thể kết nối đến máy chủ SePay: ${txOutcome.reason?.message || 'Timeout / Lỗi mạng'}`
    );
  }

  const txResp = txOutcome.value;
  const txJson = (await txResp.json().catch(() => null)) as any;
  if (!txResp.ok) {
    const errMsg = txJson?.error || txJson?.message || `Mã HTTP ${txResp.status}`;
    throw new Error(
      `Xác thực SePay API Access Token thất bại (${errMsg}). Vui lòng kiểm tra lại token đã tạo tại my.sepay.vn/companyapi.`
    );
  }

  const txList = Array.isArray(txJson?.transactions) ? txJson.transactions : [];
  let bankAccounts: SepayApiTokenTestResult['bankAccounts'] = [];

  if (bankOutcome.status === 'fulfilled' && bankOutcome.value.ok) {
    const bankJson = (await bankOutcome.value.json().catch(() => null)) as any;
    const rawAccounts = Array.isArray(bankJson?.bankaccounts)
      ? bankJson.bankaccounts
      : Array.isArray(bankJson?.bank_accounts)
      ? bankJson.bank_accounts
      : [];
    bankAccounts = rawAccounts.slice(0, 10).map((acc: any, idx: number) => ({
      id: acc.id ?? idx + 1,
      bankCode: String(acc.bank_short_name || acc.bank_brand_name || acc.bank_code || '').trim(),
      bankName: String(acc.bank_full_name || acc.bank_short_name || acc.bank_name || '').trim(),
      accountNumber: String(acc.account_number || '').trim(),
      accountHolder: String(acc.account_holder_name || '').trim(),
    }));
  }

  return {
    ok: true,
    message: `Kết nối API Access SePay thành công! Tìm thấy ${bankAccounts.length} tài khoản ngân hàng liên kết và ${txList.length} giao dịch gần nhất.`,
    tokenSource,
    transactionCount: txList.length,
    sampleTransactions: txList.slice(0, 3).map((t: any) => ({
      id: t.id ?? '',
      bank: String(t.bank_brand_name || ''),
      amount: Number(t.amount_in || t.amount_out || 0),
      date: String(t.transaction_date || ''),
      content: String(t.transaction_content || ''),
    })),
    bankAccounts,
  };
}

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
    } else if (typeof req.body === 'object' && req.body !== null) {
      req.rawBody = Buffer.from(JSON.stringify(req.body), 'utf8');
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
    if (action === 'vouchers' && req.method === 'GET') {
      return res.status(200).json(await listUserVouchers(req));
    }
    if (action === 'claim-voucher' && req.method === 'POST') {
      return res.status(200).json(await claimUserVoucher(req));
    }
    if (action === 'apply-voucher' && req.method === 'POST') {
      return res.status(200).json(await applyVoucherToExistingOrder(req));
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
    if (action === 'admin-test-api-token' && req.method === 'POST') {
      return res.status(200).json(await testAdminSepayApiToken(req));
    }
    if (action === 'admin-order-mark-paid' && req.method === 'POST') {
      return res.status(200).json(await adminMarkOrderPaid(req));
    }
    if (action === 'admin-backup-export' && req.method === 'GET') {
      return res.status(200).json(await exportAdminSepayBackup(req));
    }
    if (action === 'admin-backup-restore' && req.method === 'POST') {
      return res.status(200).json(await restoreAdminSepayBackup(req));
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
    const status = msg.includes('đăng nhập') || msg.includes('hết hạn') ? 401 : msg.includes('quyền') ? 403 : 500;
    return res.status(status).json({ ok: false, error: msg });
  }
}
