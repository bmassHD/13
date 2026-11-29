import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(MODULE_DIR, '..', '..');
const DEFAULT_BHXH_BASE_URL = 'https://egw.baohiemxahoi.gov.vn';

type BhxhLookupEndpoint = 'KQNhanLichSuKCB2024' | 'NhanLichSuKCB2024' | 'NhanLichSuKCB2018';

interface ServerBhxhConfig {
  enabled: boolean;
  baseUrl: string;
  lookupEndpoint: BhxhLookupEndpoint;
  username: string;
  passwordMd5: string;
  defaultMaCskcb: string;
  defaultHoTenCb: string;
  defaultCccdCb: string;
  autoLookupFacilityName: boolean;
  showHistoryKcb: boolean;
  updatedAt?: string;
}

interface CachedBhxhToken {
  accessToken: string;
  idToken: string;
  expiresAtMs: number;
  maKetQua: string;
  username: string;
  expiresIn?: string;
  cacheKey: string;
}

const globalForBhxh = globalThis as typeof globalThis & {
  __tytBhxhConfigCache?: ServerBhxhConfig;
  __tytBhxhTokenCache?: CachedBhxhToken | null;
};

function getBhxhConfigFilePath(): string {
  return path.resolve(process.env.VERCEL ? '/tmp' : ROOT_DIR, '.bhxh-api-config.json');
}

function normalizeBhxhLookupEndpoint(raw?: unknown): BhxhLookupEndpoint {
  const str = typeof raw === 'string' ? raw.trim() : '';
  if (str === 'NhanLichSuKCB2024') return 'NhanLichSuKCB2024';
  if (str === 'NhanLichSuKCB2018') return 'NhanLichSuKCB2018';
  return 'KQNhanLichSuKCB2024';
}

function normalizeBhxhBaseUrl(raw?: unknown): string {
  const str = typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
  if (!str) return DEFAULT_BHXH_BASE_URL;
  try {
    const parsed = new URL(str);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return DEFAULT_BHXH_BASE_URL;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return DEFAULT_BHXH_BASE_URL;
  }
}

function toMd5Upper(raw: string): string {
  return crypto.createHash('md5').update(raw, 'utf8').digest('hex').toUpperCase();
}

function loadBhxhConfig(): ServerBhxhConfig {
  let fileCfg: Partial<ServerBhxhConfig> = {};
  const primaryPath = getBhxhConfigFilePath();
  const fallbackPath = path.resolve(ROOT_DIR, '.bhxh-api-config.json');
  try {
    if (fs.existsSync(primaryPath)) {
      fileCfg = JSON.parse(fs.readFileSync(primaryPath, 'utf-8')) || {};
    } else if (primaryPath !== fallbackPath && fs.existsSync(fallbackPath)) {
      fileCfg = JSON.parse(fs.readFileSync(fallbackPath, 'utf-8')) || {};
    } else if (globalForBhxh.__tytBhxhConfigCache) {
      fileCfg = globalForBhxh.__tytBhxhConfigCache;
    }
  } catch {
    fileCfg = globalForBhxh.__tytBhxhConfigCache || {};
  }

  const envUser = String(process.env.BHXH_USERNAME || '').trim();
  const envPassMd5 = String(process.env.BHXH_PASSWORD_MD5 || '').trim().toUpperCase();
  const envBaseUrl = process.env.BHXH_API_BASE_URL;
  const envEndpoint = process.env.BHXH_LOOKUP_ENDPOINT;
  const envMaCskcb = String(process.env.BHXH_MACSKCB || '').trim();
  const envHoTenCb = String(process.env.BHXH_HOTEN_CB || '').trim();
  const envCccdCb = String(process.env.BHXH_CCCD_CB || '').trim();

  const merged: ServerBhxhConfig = {
    enabled: Boolean(fileCfg.enabled ?? (envUser && envPassMd5)),
    baseUrl: normalizeBhxhBaseUrl(fileCfg.baseUrl || envBaseUrl),
    lookupEndpoint: normalizeBhxhLookupEndpoint(fileCfg.lookupEndpoint || envEndpoint),
    username: String(fileCfg.username ?? envUser).trim(),
    passwordMd5: String(fileCfg.passwordMd5 ?? envPassMd5).trim().toUpperCase(),
    defaultMaCskcb: String(fileCfg.defaultMaCskcb ?? envMaCskcb).trim(),
    defaultHoTenCb: String(fileCfg.defaultHoTenCb ?? envHoTenCb).trim(),
    defaultCccdCb: String(fileCfg.defaultCccdCb ?? envCccdCb).replace(/\s+/g, '').trim(),
    autoLookupFacilityName: fileCfg.autoLookupFacilityName !== false,
    showHistoryKcb: fileCfg.showHistoryKcb !== false,
    updatedAt: fileCfg.updatedAt,
  };
  globalForBhxh.__tytBhxhConfigCache = merged;
  return merged;
}

function saveBhxhConfig(cfg: ServerBhxhConfig): void {
  globalForBhxh.__tytBhxhConfigCache = cfg;
  try {
    fs.writeFileSync(getBhxhConfigFilePath(), JSON.stringify(cfg, null, 2), 'utf-8');
  } catch {
    // Keep memory cache active if serverless FS write fails
  }
}

function maskUsername(u: string): string {
  if (!u) return '';
  if (u.length <= 3) return `${u[0]}***`;
  return `${u.slice(0, 3)}***${u.slice(-2)}`;
}

function getFirebaseAppletCfg() {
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

  let fileCfg: Record<string, any> = {};
  try {
    const candidates = [
      path.resolve(process.cwd(), 'firebase-applet-config.json'),
      path.resolve(ROOT_DIR, 'firebase-applet-config.json'),
      path.resolve(MODULE_DIR, '..', 'firebase-applet-config.json'),
    ];
    const cfgPath = candidates.find(p => fs.existsSync(p));
    if (cfgPath) {
      fileCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) || {};
    }
  } catch {
    fileCfg = {};
  }

  return {
    ...fileCfg,
    apiKey: envApiKey || String(fileCfg.apiKey || '').trim(),
    projectId: envProjectId || String(fileCfg.projectId || '').trim(),
    firestoreDatabaseId: envDatabaseId || String(fileCfg.firestoreDatabaseId || '').trim() || '(default)',
  };
}

const BOOTSTRAP_ADMIN_SET = new Set([
  'sonlyhongduc@gmail.com',
  'sonlyhongduc2003@gmail.com',
  'tytvtd@gmail.com',
  'bmassk3@gmail.com',
]);

async function verifyFirebaseRole(
  authHeader?: string
): Promise<{ isAdmin: boolean; isStaff: boolean; email?: string; error?: string }> {
  const token = String(authHeader || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return { isAdmin: false, isStaff: false, error: 'Thiếu mã xác thực Quản trị viên (Bearer token).' };
  }
  const fbCfg = getFirebaseAppletCfg();
  if (!fbCfg?.apiKey) {
    return { isAdmin: false, isStaff: false, error: 'Không tìm thấy cấu hình Firebase API Key máy chủ.' };
  }
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(fbCfg.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
      }
    );
    if (!resp.ok) {
      return { isAdmin: false, isStaff: false, error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' };
    }
    const data = (await resp.json()) as { users?: Array<{ localId?: string; email?: string }> };
    const user = data?.users?.[0];
    if (!user?.localId) {
      return { isAdmin: false, isStaff: false, error: 'Không xác minh được danh tính tài khoản Firebase.' };
    }
    const email = String(user.email || '').trim().toLowerCase();
    if (BOOTSTRAP_ADMIN_SET.has(email)) {
      return { isAdmin: true, isStaff: true, email };
    }
    if (fbCfg.projectId && fbCfg.firestoreDatabaseId) {
      const adminUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        fbCfg.projectId
      )}/databases/${encodeURIComponent(fbCfg.firestoreDatabaseId)}/documents/admins/${encodeURIComponent(
        user.localId
      )}`;
      const adminResp = await fetch(adminUrl, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (adminResp.ok) {
        return { isAdmin: true, isStaff: true, email };
      }
      const userUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        fbCfg.projectId
      )}/databases/${encodeURIComponent(fbCfg.firestoreDatabaseId)}/documents/users/${encodeURIComponent(
        user.localId
      )}`;
      const userResp = await fetch(userUrl, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (userResp.ok) {
        const userDoc = (await userResp.json().catch(() => ({}))) as {
          fields?: { role?: { stringValue?: string }; accountType?: { stringValue?: string } };
        };
        const role = userDoc?.fields?.role?.stringValue || '';
        const accountType = userDoc?.fields?.accountType?.stringValue || '';
        const docIsAdmin = role === 'admin' || role === 'super_admin' || accountType === 'admin';
        const docIsStaff =
          docIsAdmin ||
          accountType === 'employee' ||
          ['doctor', 'nurse', 'communicator', 'staff', 'leadership'].includes(role);
        return { isAdmin: docIsAdmin, isStaff: docIsStaff, email };
      }
    }
    return {
      isAdmin: false,
      isStaff: false,
      email,
      error: 'Chỉ Quản trị viên hệ thống mới có quyền cấu hình tài khoản kết nối BHXH.',
    };
  } catch (err: any) {
    return { isAdmin: false, isStaff: false, error: err?.message || 'Lỗi xác minh quyền Quản trị viên.' };
  }
}

const BHXH_CARD_STATUS_MAP: Record<
  string,
  { code: string; description: string; severity: 'valid' | 'warning' | 'error' }
> = {
  '000': { code: '000', description: 'Thẻ còn giá trị sử dụng', severity: 'valid' },
  '001': {
    code: '001',
    description: 'Thẻ do BHXH Bộ Quốc Phòng quản lý, đề nghị kiểm tra thẻ và thông tin giấy tờ tùy thân',
    severity: 'warning',
  },
  '002': {
    code: '002',
    description: 'Thẻ do BHXH Bộ Công An quản lý, đề nghị kiểm tra thẻ và thông tin giấy tờ tùy thân',
    severity: 'warning',
  },
  '003': {
    code: '003',
    description: 'Thẻ cũ hết giá trị sử dụng nhưng đã được cấp thẻ mới',
    severity: 'warning',
  },
  '004': {
    code: '004',
    description: 'Thẻ cũ còn giá trị sử dụng nhưng đã được cấp thẻ mới',
    severity: 'valid',
  },
  '005': { code: '005', description: 'Không có quyền tra cứu thông tin thẻ BHYT', severity: 'error' },
  '006': { code: '006', description: 'Không có quyền tra cứu lịch sử khám chữa bệnh', severity: 'error' },
  '007': {
    code: '007',
    description: 'Không tìm thấy hoặc chưa phân quyền thông tin cán bộ tra cứu (hoTenCb / cccdCb)',
    severity: 'error',
  },
  '008': {
    code: '008',
    description: 'Lỗi xác thực thông tin cán bộ thực hiện tra cứu (hoTenCb / cccdCb)',
    severity: 'error',
  },
  '009': {
    code: '009',
    description: 'Tài khoản hoặc thông tin cán bộ tra cứu không hợp lệ / đã bị khóa',
    severity: 'error',
  },
  '010': { code: '010', description: 'Thẻ hết giá trị sử dụng', severity: 'error' },
  '051': { code: '051', description: 'Mã thẻ không đúng', severity: 'error' },
  '052': {
    code: '052',
    description: 'Mã tỉnh cấp thẻ (kí tự thứ 4,5 của mã thẻ) không đúng',
    severity: 'error',
  },
  '053': {
    code: '053',
    description: 'Mã quyền lợi thẻ (kí tự thứ 3 của mã thẻ) không đúng',
    severity: 'error',
  },
  '054': {
    code: '054',
    description: 'Số CCCD của cán bộ thực hiện tra cứu không tồn tại trong danh sách người sử dụng do CSKCB đăng ký',
    severity: 'error',
  },
  '055': {
    code: '055',
    description: 'Họ và tên của cán bộ thực hiện tra cứu không khớp với số CCCD',
    severity: 'error',
  },
  '050': { code: '050', description: 'Không thấy thông tin thẻ BHYT', severity: 'error' },
  '060': { code: '060', description: 'Thẻ sai họ tên', severity: 'error' },
  '061': { code: '061', description: 'Thẻ sai họ tên (đúng kí tự đầu)', severity: 'error' },
  '070': { code: '070', description: 'Thẻ sai ngày sinh', severity: 'error' },
  '100': { code: '100', description: 'Lỗi khi lấy dữ liệu sổ thẻ', severity: 'error' },
  '101': { code: '101', description: 'Lỗi server', severity: 'error' },
  '110': { code: '110', description: 'Thẻ đã thu hồi', severity: 'error' },
  '120': { code: '120', description: 'Thẻ đã báo giảm', severity: 'error' },
  '121': { code: '121', description: 'Thẻ đã báo giảm. Giảm chuyển ngoại tỉnh', severity: 'error' },
  '122': { code: '122', description: 'Thẻ đã báo giảm. Giảm chuyển nội tỉnh', severity: 'error' },
  '123': { code: '123', description: 'Thẻ đã báo giảm. Thu hồi do tăng lại cùng đơn vị', severity: 'error' },
  '124': { code: '124', description: 'Thẻ đã báo giảm. Ngừng tham gia', severity: 'error' },
  '130': { code: '130', description: 'Trẻ em không xuất trình thẻ', severity: 'warning' },
  '205': { code: '205', description: 'Lỗi sai định dạng tham số truyền vào', severity: 'error' },
  '401': { code: '401', description: 'Lỗi xác thực tài khoản', severity: 'error' },
  '403': {
    code: '403',
    description: 'Địa chỉ IP hoặc tài khoản chưa được cấp quyền gọi API KQNhanLichSuKCB2024',
    severity: 'error',
  },
  '500': { code: '500', description: 'Lỗi máy chủ Cổng tiếp nhận dữ liệu BHXH', severity: 'error' },
};

function translateBhxhNetworkError(err: any): string {
  if (err?.name === 'AbortError') {
    return 'Quá thời gian chờ phản hồi từ Cổng Giám định BHYT (15 giây)';
  }
  const code = String(err?.cause?.code || err?.code || '').toUpperCase();
  const rawMsg = String(err?.message || '');
  if (code === 'ECONNREFUSED' || /ECONNREFUSED/i.test(rawMsg)) {
    return 'Máy chủ Cổng BHXH từ chối kết nối';
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || /ENOTFOUND|EAI_AGAIN/i.test(rawMsg)) {
    return 'Không tìm thấy địa chỉ máy chủ Cổng BHXH (lỗi DNS)';
  }
  if (code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT' || /timeout/i.test(rawMsg)) {
    return 'Kết nối tới Cổng BHXH bị quá thời gian';
  }
  if (code === 'ECONNRESET' || /ECONNRESET|socket hang up/i.test(rawMsg)) {
    return 'Kết nối tới Cổng BHXH bị ngắt đột ngột';
  }
  return 'Không thể kết nối tới máy chủ Cổng BHXH (vui lòng kiểm tra IP/mạng kết nối tới BHXH Việt Nam)';
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function takeBhxhToken(cfg: ServerBhxhConfig, forceRefresh = false): Promise<CachedBhxhToken> {
  if (!cfg.username || !cfg.passwordMd5) {
    throw new Error(
      'Chưa khai báo Tài khoản (username) và Mật khẩu MD5 kết nối Cổng Giám định BHYT trong Bảng Quản trị.'
    );
  }
  const cacheKey = `${cfg.baseUrl}|${cfg.username}|${cfg.passwordMd5}`;
  const cached = globalForBhxh.__tytBhxhTokenCache;
  if (!forceRefresh && cached && cached.cacheKey === cacheKey && Date.now() < cached.expiresAtMs - 60_000) {
    return cached;
  }

  const tokenUrl = `${cfg.baseUrl}/api/token/take`;
  let res: Response;
  try {
    res = await fetchWithTimeout(tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        username: cfg.username,
        password: cfg.passwordMd5,
      }),
    });
  } catch (err: any) {
    throw new Error(`Không thể kết nối đến Cổng BHXH (${tokenUrl}): ${translateBhxhNetworkError(err)}.`);
  }

  const rawText = await res.text();
  let json: any = {};
  try {
    json = JSON.parse(rawText);
  } catch {
    throw new Error(`Cổng BHXH (/api/token/take) trả về mã HTTP ${res.status} với dữ liệu không hợp lệ.`);
  }

  const maKetQua = String(json?.maKetQua ?? json?.maketqua ?? '');
  const apiKey = json?.APIKey || json?.apiKey;
  if (!res.ok || !apiKey?.access_token || !apiKey?.id_token) {
    throw new Error(
      `Xác thực tài khoản BHXH thất bại (Mã ${maKetQua || res.status}): ${
        json?.message || 'Vui lòng kiểm tra lại tên đăng nhập và mật khẩu MD5 theo Công văn 366/BHXH-CNTT.'
      }`
    );
  }

  let expiresAtMs = Date.now() + 25 * 60 * 1000;
  if (apiKey.expires_in) {
    const parsedExp = Date.parse(String(apiKey.expires_in));
    if (!Number.isNaN(parsedExp) && parsedExp > Date.now() + 30_000) {
      expiresAtMs = parsedExp;
    }
  }

  const fresh: CachedBhxhToken = {
    accessToken: String(apiKey.access_token),
    idToken: String(apiKey.id_token),
    expiresAtMs,
    maKetQua: maKetQua || '200',
    username: String(apiKey.username || cfg.username),
    expiresIn: apiKey.expires_in ? String(apiKey.expires_in) : undefined,
    cacheKey,
  };
  globalForBhxh.__tytBhxhTokenCache = fresh;
  return fresh;
}

async function callNhanThongTinCSKCB(
  cfg: ServerBhxhConfig,
  macskcb: string,
  retried = false
): Promise<Record<string, any>> {
  const tok = await takeBhxhToken(cfg, retried);
  const qs = new URLSearchParams({
    username: cfg.username,
    password: cfg.passwordMd5,
    token: tok.accessToken,
    id_token: tok.idToken,
    macskcb: macskcb.trim(),
  });
  const url = `${cfg.baseUrl}/api/egw/NhanThongTinCSKCB?${qs.toString()}`;
  let res: Response;
  try {
    res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({}),
    });
  } catch (err: any) {
    throw new Error(`Lỗi kết nối hàm NhanThongTinCSKCB (${cfg.baseUrl}): ${translateBhxhNetworkError(err)}.`);
  }

  if (res.status === 401 && !retried) {
    globalForBhxh.__tytBhxhTokenCache = null;
    return callNhanThongTinCSKCB(cfg, macskcb, true);
  }
  const json = (await res.json().catch(() => null)) as Record<string, any> | null;
  if (!json) {
    throw new Error(`Hàm NhanThongTinCSKCB trả về mã HTTP ${res.status} không hợp lệ.`);
  }
  if (String(json.maketqua ?? json.maKetQua ?? '') === '401' && !retried) {
    globalForBhxh.__tytBhxhTokenCache = null;
    return callNhanThongTinCSKCB(cfg, macskcb, true);
  }
  return json;
}

async function callNhanLichSuKCB(
  cfg: ServerBhxhConfig,
  payload: {
    maThe: string;
    hoTen: string;
    ngaySinh: string;
    hoTenCb?: string;
    cccdCb?: string;
  },
  retried = false
): Promise<{ endpointName: BhxhLookupEndpoint; data: Record<string, any> }> {
  const tok = await takeBhxhToken(cfg, retried);
  const endpointName = cfg.lookupEndpoint || 'KQNhanLichSuKCB2024';
  const is2024 = endpointName === 'KQNhanLichSuKCB2024' || endpointName === 'NhanLichSuKCB2024';

  const qs = new URLSearchParams({
    token: tok.accessToken,
    id_token: tok.idToken,
    username: cfg.username,
    password: cfg.passwordMd5,
  });
  const url = `${cfg.baseUrl}/api/egw/${endpointName}?${qs.toString()}`;

  const requestBody: Record<string, string> = {
    maThe: payload.maThe,
    hoTen: payload.hoTen,
    ngaySinh: payload.ngaySinh,
  };
  if (is2024) {
    requestBody.hoTenCb = (payload.hoTenCb || cfg.defaultHoTenCb || '').trim();
    requestBody.cccdCb = (payload.cccdCb || cfg.defaultCccdCb || '').replace(/\s+/g, '').trim();
  }

  let res: Response;
  try {
    res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Accept: 'application/json',
      },
      body: JSON.stringify(requestBody),
    });
  } catch (err: any) {
    throw new Error(
      `Không thể kết nối tới Cổng Giám định BHYT (${cfg.baseUrl}/api/egw/${endpointName}): ${translateBhxhNetworkError(err)}.`
    );
  }

  if (res.status === 401 && !retried) {
    globalForBhxh.__tytBhxhTokenCache = null;
    return callNhanLichSuKCB(cfg, payload, true);
  }

  if (res.status === 403) {
    throw new Error(
      `Cổng BHXH (/api/egw/${endpointName}) từ chối truy cập (403). Vui lòng kiểm tra đăng ký IP tĩnh và phân quyền tài khoản cán bộ theo Công văn 1923/BHXH-CNTT.`
    );
  }

  const json = (await res.json().catch(() => null)) as Record<string, any> | null;
  if (!json) {
    throw new Error(
      `Cổng Giám định BHYT (/api/egw/${endpointName}) trả về mã HTTP ${res.status} với dữ liệu không hợp lệ.`
    );
  }
  if (String(json.maKetQua ?? json.maketqua ?? '') === '401' && !retried) {
    globalForBhxh.__tytBhxhTokenCache = null;
    return callNhanLichSuKCB(cfg, payload, true);
  }
  return { endpointName, data: json };
}

function getBody(req: any): Record<string, any> {
  if (!req?.body) return {};
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof req.body === 'object' ? req.body : {};
}

function resolveAction(req: any): string {
  const raw = req.query?.action;
  if (typeof raw === 'string' && raw.trim()) return raw.trim().toLowerCase();
  if (Array.isArray(raw) && raw[0]) return String(raw[0]).trim().toLowerCase();
  try {
    const pathname = new URL(req.url || '', 'http://localhost').pathname;
    const parts = pathname.split('/').filter(Boolean);
    const bhxhIdx = parts.indexOf('bhxh');
    if (bhxhIdx >= 0) {
      return parts.slice(bhxhIdx + 1).join('/').toLowerCase();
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
  const authHeader = req.headers?.authorization || req.headers?.Authorization;

  if (action === 'status' && req.method === 'GET') {
    const cfg = loadBhxhConfig();
    const configured = Boolean(cfg.username && cfg.passwordMd5 && cfg.baseUrl);
    const hasOfficerInfo = Boolean(cfg.defaultHoTenCb && /^\d{12}$/.test(cfg.defaultCccdCb));
    return res.status(200).json({
      enabled: cfg.enabled,
      configured,
      baseUrl: cfg.baseUrl,
      lookupEndpoint: cfg.lookupEndpoint,
      defaultMaCskcb: cfg.defaultMaCskcb,
      usernameMasked: maskUsername(cfg.username),
      hasCredentials: configured,
      hasOfficerInfo,
      autoLookupFacilityName: cfg.autoLookupFacilityName,
      showHistoryKcb: cfg.showHistoryKcb,
      updatedAt: cfg.updatedAt,
    });
  }

  if (action === 'admin-config' && req.method === 'GET') {
    const roleCheck = await verifyFirebaseRole(authHeader);
    if (!roleCheck.isAdmin) {
      return res.status(403).json({ error: roleCheck.error || 'Bạn không có quyền Quản trị viên.' });
    }
    const cfg = loadBhxhConfig();
    return res.status(200).json({
      enabled: cfg.enabled,
      configured: Boolean(cfg.username && cfg.passwordMd5 && cfg.baseUrl),
      baseUrl: cfg.baseUrl,
      lookupEndpoint: cfg.lookupEndpoint,
      username: cfg.username,
      hasPassword: Boolean(cfg.passwordMd5),
      defaultMaCskcb: cfg.defaultMaCskcb,
      defaultHoTenCb: cfg.defaultHoTenCb,
      defaultCccdCb: cfg.defaultCccdCb,
      autoLookupFacilityName: cfg.autoLookupFacilityName,
      showHistoryKcb: cfg.showHistoryKcb,
      updatedAt: cfg.updatedAt,
    });
  }

  if (action === 'config' && req.method === 'POST') {
    const roleCheck = await verifyFirebaseRole(authHeader);
    if (!roleCheck.isAdmin) {
      return res.status(403).json({ error: roleCheck.error || 'Bạn không có quyền Quản trị viên.' });
    }
    const existing = loadBhxhConfig();
    const body = getBody(req);

    let nextPasswordMd5 = existing.passwordMd5;
    if (body.clearPassword) {
      nextPasswordMd5 = '';
    } else if (typeof body.password === 'string' && body.password.trim()) {
      const raw = body.password.trim();
      if (body.passwordMode === 'md5') {
        if (!/^[a-fA-F0-9]{32}$/.test(raw)) {
          return res.status(400).json({
            error: 'Chuỗi MD5 phải gồm đúng 32 ký tự hệ thập lục phân (0-9, A-F).',
          });
        }
        nextPasswordMd5 = raw.toUpperCase();
      } else {
        nextPasswordMd5 = toMd5Upper(raw);
      }
    }

    const nextCccdCb = String(body.defaultCccdCb ?? existing.defaultCccdCb).replace(/\s+/g, '').trim();
    if (nextCccdCb && !/^\d{12}$/.test(nextCccdCb)) {
      return res.status(400).json({
        error: 'Số CCCD cán bộ tra cứu (cccdCb) phải gồm đúng 12 chữ số.',
      });
    }

    const updated: ServerBhxhConfig = {
      enabled: Boolean(body.enabled),
      baseUrl: normalizeBhxhBaseUrl(body.baseUrl ?? existing.baseUrl),
      lookupEndpoint: normalizeBhxhLookupEndpoint(body.lookupEndpoint ?? existing.lookupEndpoint),
      username: String(body.username ?? existing.username).trim(),
      passwordMd5: nextPasswordMd5,
      defaultMaCskcb: String(body.defaultMaCskcb ?? existing.defaultMaCskcb).trim(),
      defaultHoTenCb: String(body.defaultHoTenCb ?? existing.defaultHoTenCb).trim(),
      defaultCccdCb: nextCccdCb,
      autoLookupFacilityName: body.autoLookupFacilityName !== false,
      showHistoryKcb: body.showHistoryKcb !== false,
      updatedAt: new Date().toISOString(),
    };

    try {
      saveBhxhConfig(updated);
      globalForBhxh.__tytBhxhTokenCache = null;
      return res.status(200).json({
        ok: true,
        config: {
          enabled: updated.enabled,
          configured: Boolean(updated.username && updated.passwordMd5 && updated.baseUrl),
          baseUrl: updated.baseUrl,
          lookupEndpoint: updated.lookupEndpoint,
          username: updated.username,
          hasPassword: Boolean(updated.passwordMd5),
          defaultMaCskcb: updated.defaultMaCskcb,
          defaultHoTenCb: updated.defaultHoTenCb,
          defaultCccdCb: updated.defaultCccdCb,
          autoLookupFacilityName: updated.autoLookupFacilityName,
          showHistoryKcb: updated.showHistoryKcb,
          updatedAt: updated.updatedAt,
        },
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Không thể lưu cấu hình API BHXH.' });
    }
  }

  if (action === 'backup-export' && req.method === 'GET') {
    const roleCheck = await verifyFirebaseRole(authHeader);
    if (!roleCheck.isAdmin) {
      return res.status(403).json({ error: roleCheck.error || 'Bạn không có quyền Quản trị viên.' });
    }
    const cfg = loadBhxhConfig();
    const hasConfigured = Boolean(
      cfg.enabled ||
        cfg.username ||
        cfg.passwordMd5 ||
        cfg.defaultMaCskcb ||
        cfg.defaultHoTenCb ||
        cfg.defaultCccdCb
    );
    return res.status(200).json({
      ok: true,
      hasConfigured,
      record: hasConfigured
        ? {
            id: 'bhxh_gateway',
            enabled: cfg.enabled,
            baseUrl: cfg.baseUrl,
            lookupEndpoint: cfg.lookupEndpoint,
            username: cfg.username,
            passwordMd5: cfg.passwordMd5,
            defaultMaCskcb: cfg.defaultMaCskcb,
            defaultHoTenCb: cfg.defaultHoTenCb,
            defaultCccdCb: cfg.defaultCccdCb,
            autoLookupFacilityName: cfg.autoLookupFacilityName,
            showHistoryKcb: cfg.showHistoryKcb,
            updatedAt: cfg.updatedAt || new Date().toISOString(),
          }
        : null,
    });
  }

  if (action === 'backup-restore' && req.method === 'POST') {
    const roleCheck = await verifyFirebaseRole(authHeader);
    if (!roleCheck.isAdmin) {
      return res.status(403).json({ error: roleCheck.error || 'Bạn không có quyền Quản trị viên.' });
    }
    const rawBody = getBody(req);
    const body = rawBody?.record || rawBody || {};
    if (!body || typeof body !== 'object') {
      return res.status(400).json({ error: 'Dữ liệu cấu hình BHXH sao lưu không hợp lệ.' });
    }
    const existing = loadBhxhConfig();
    const nextCccdCb = String(body.defaultCccdCb ?? existing.defaultCccdCb)
      .replace(/\s+/g, '')
      .trim();
    if (nextCccdCb && !/^\d{12}$/.test(nextCccdCb)) {
      return res.status(400).json({ error: 'Số CCCD cán bộ tra cứu (cccdCb) không hợp lệ.' });
    }
    const rawPassMd5 =
      typeof body.passwordMd5 === 'string' && body.passwordMd5.trim()
        ? body.passwordMd5.trim().toUpperCase()
        : existing.passwordMd5;
    if (rawPassMd5 && !/^[a-fA-F0-9]{32}$/.test(rawPassMd5)) {
      return res.status(400).json({ error: 'Định dạng mật khẩu MD5 trong bản sao lưu không hợp lệ.' });
    }
    const updated: ServerBhxhConfig = {
      enabled: Boolean(body.enabled),
      baseUrl: normalizeBhxhBaseUrl(body.baseUrl ?? existing.baseUrl),
      lookupEndpoint: normalizeBhxhLookupEndpoint(body.lookupEndpoint ?? existing.lookupEndpoint),
      username: String(body.username ?? existing.username).trim(),
      passwordMd5: rawPassMd5,
      defaultMaCskcb: String(body.defaultMaCskcb ?? existing.defaultMaCskcb).trim(),
      defaultHoTenCb: String(body.defaultHoTenCb ?? existing.defaultHoTenCb).trim(),
      defaultCccdCb: nextCccdCb,
      autoLookupFacilityName: body.autoLookupFacilityName !== false,
      showHistoryKcb: body.showHistoryKcb !== false,
      updatedAt: typeof body.updatedAt === 'string' && body.updatedAt ? body.updatedAt : new Date().toISOString(),
    };
    try {
      saveBhxhConfig(updated);
      globalForBhxh.__tytBhxhTokenCache = null;
      return res.status(200).json({ ok: true });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Không thể khôi phục cấu hình API BHXH.' });
    }
  }

  if (action === 'test-token' && req.method === 'POST') {
    const roleCheck = await verifyFirebaseRole(authHeader);
    if (!roleCheck.isAdmin) {
      return res.status(403).json({ error: roleCheck.error || 'Bạn không có quyền Quản trị viên.' });
    }
    const cfg = loadBhxhConfig();
    try {
      const tok = await takeBhxhToken(cfg, true);
      return res.status(200).json({
        ok: true,
        maKetQua: tok.maKetQua,
        username: tok.username,
        expiresIn: tok.expiresIn,
        message: 'Lấy phiên làm việc (access_token & id_token) từ Cổng Giám định BHYT thành công.',
      });
    } catch (err: any) {
      return res.status(502).json({ error: err?.message || 'Không thể lấy Token BHXH.' });
    }
  }

  if (action === 'cskcb' && req.method === 'POST') {
    const cfg = loadBhxhConfig();
    const roleCheck = authHeader ? await verifyFirebaseRole(authHeader) : { isAdmin: false, isStaff: false };
    const body = getBody(req);

    if (!cfg.enabled && !roleCheck.isAdmin) {
      return res.status(400).json({
        error: 'Tính năng kết nối API BHXH (Công văn 366) hiện chưa được kích hoạt.',
      });
    }
    if (!cfg.username || !cfg.passwordMd5) {
      return res.status(400).json({
        error: 'Chưa cấu hình tài khoản & mật khẩu MD5 kết nối Cổng BHXH trong Bảng Quản trị.',
      });
    }
    const macskcb = String(body?.macskcb || cfg.defaultMaCskcb || '').trim();
    if (!macskcb) {
      return res.status(400).json({ error: 'Vui lòng nhập Mã cơ sở KCB (macskcb).' });
    }
    try {
      const data = await callNhanThongTinCSKCB(cfg, macskcb);
      return res.status(200).json({ ok: true, data });
    } catch (err: any) {
      return res.status(502).json({ error: err?.message || 'Tra cứu NhanThongTinCSKCB thất bại.' });
    }
  }

  if (action === 'lookup' && req.method === 'POST') {
    const cfg = loadBhxhConfig();
    const roleCheck = authHeader ? await verifyFirebaseRole(authHeader) : { isAdmin: false, isStaff: false };
    const body = getBody(req);

    if (!cfg.enabled && !roleCheck.isAdmin) {
      return res.status(400).json({
        error:
          'Cổng tra cứu BHYT trực tuyến hiện đang TẮT. Quản trị viên cần bật và khai báo tài khoản Cổng Giám định BHYT trong Bảng Quản trị.',
      });
    }
    if (!cfg.username || !cfg.passwordMd5) {
      return res.status(400).json({
        error:
          'Hệ thống chưa được cấu hình Tài khoản & Mật khẩu MD5 kết nối API BHXH. Vui lòng liên hệ Quản trị viên Trạm Y tế.',
      });
    }

    const maThe = String(body?.maThe || '').trim().toUpperCase();
    const hoTen = String(body?.hoTen || '').trim();
    const rawDob = String(body?.ngaySinh || '').trim();
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rawDob);
    const dmyCompact = /^(\d{2})(\d{2})(\d{4})$/.exec(rawDob);
    const ngaySinh = isoMatch
      ? `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`
      : dmyCompact
      ? `${dmyCompact[1]}/${dmyCompact[2]}/${dmyCompact[3]}`
      : rawDob;

    if (!maThe || !hoTen || !ngaySinh) {
      return res.status(400).json({
        error: 'Vui lòng nhập đầy đủ Số CCCD / Mã thẻ BHYT, Họ và tên, và Ngày sinh (DD/MM/YYYY hoặc YYYY).',
      });
    }
    if (!/^\d{4}$/.test(ngaySinh) && !/^\d{2}\/\d{2}\/\d{4}$/.test(ngaySinh)) {
      return res.status(400).json({
        error: 'Ngày sinh phải đúng định dạng DD/MM/YYYY hoặc năm sinh YYYY.',
      });
    }

    const endpointName = cfg.lookupEndpoint || 'KQNhanLichSuKCB2024';
    const is2024 = endpointName === 'KQNhanLichSuKCB2024' || endpointName === 'NhanLichSuKCB2024';
    const canOverrideOfficer = roleCheck.isAdmin || roleCheck.isStaff;
    const hoTenCb = (
      canOverrideOfficer && typeof body?.hoTenCb === 'string' && body.hoTenCb.trim()
        ? body.hoTenCb
        : cfg.defaultHoTenCb
    ).trim();
    const cccdCb = (
      canOverrideOfficer && typeof body?.cccdCb === 'string' && body.cccdCb.trim()
        ? body.cccdCb
        : cfg.defaultCccdCb
    )
      .replace(/\s+/g, '')
      .trim();

    if (is2024 && (!hoTenCb || !/^\d{12}$/.test(cccdCb))) {
      return res.status(400).json({
        error:
          'API KQNhanLichSuKCB2024 yêu cầu cấu hình Họ tên cán bộ (hoTenCb) và CCCD 12 số của cán bộ tra cứu (cccdCb) trong Bảng Quản trị (theo Công văn 1923/BHXH-CNTT).',
      });
    }

    try {
      const { endpointName: usedEndpoint, data: rawResult } = await callNhanLichSuKCB(cfg, {
        maThe,
        hoTen,
        ngaySinh,
        hoTenCb,
        cccdCb,
      });
      const code = String(rawResult.maKetQua ?? rawResult.maketqua ?? '').trim();
      const statusInfo = BHXH_CARD_STATUS_MAP[code] || {
        code: code || 'UNKNOWN',
        description: rawResult.ghiChu || 'Mã phản hồi khác từ Cổng Giám định BHYT.',
        severity: code.startsWith('00') ? 'valid' : 'error',
      };

      let dkbdFacility: Record<string, any> | null = null;
      const maDKBD = typeof rawResult.maDKBD === 'string' ? rawResult.maDKBD.trim() : '';
      if (cfg.autoLookupFacilityName && maDKBD) {
        try {
          const facRes = await callNhanThongTinCSKCB(cfg, maDKBD);
          if (String(facRes?.maketqua ?? facRes?.maKetQua ?? '') === '200') {
            dkbdFacility = facRes;
          }
        } catch {
          // non-fatal enrichment failure
        }
      }

      const includeHistory = cfg.showHistoryKcb || roleCheck.isAdmin || roleCheck.isStaff;
      const normalizedKcb =
        rawResult.dsLichSuKCB2024 ?? rawResult.dsLichSuKCB2018 ?? rawResult.dsLichSuKCB ?? null;
      const normalizedKt =
        rawResult.dsLichSuKT2024 ?? rawResult.dsLichSuKT2018 ?? rawResult.dsLichSuKT ?? null;

      return res.status(200).json({
        ok: true,
        data: {
          ...rawResult,
          maKetQua: code,
          endpointUsed: usedEndpoint,
          dsLichSuKCB2024: includeHistory ? rawResult.dsLichSuKCB2024 ?? null : null,
          dsLichSuKT2024: includeHistory ? rawResult.dsLichSuKT2024 ?? null : null,
          dsLichSuKCB2018: includeHistory ? rawResult.dsLichSuKCB2018 ?? null : null,
          dsLichSuKT2018: includeHistory ? rawResult.dsLichSuKT2018 ?? null : null,
          dsLichSuKCB: includeHistory ? normalizedKcb : null,
          dsLichSuKT: includeHistory ? normalizedKt : null,
          statusInfo,
          dkbdFacility,
          queriedAt: new Date().toISOString(),
        },
      });
    } catch (err: any) {
      return res.status(502).json({
        error: err?.message || 'Lỗi kết nối Cổng tiếp nhận dữ liệu Giám định BHYT.',
      });
    }
  }

  return res.status(404).json({ ok: false, error: 'Endpoint BHXH không tồn tại.' });
}
