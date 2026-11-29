import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import type {
  GmailNotificationEventId,
  GmailNotificationSettings,
  GmailTemplateItem,
} from '../types';

export const GMAIL_SCOPES: string[] = [
  'https://mail.google.com/',
  'https://www.googleapis.com/auth/gmail.addons.current.action.compose',
  'https://www.googleapis.com/auth/gmail.addons.current.message.action',
  'https://www.googleapis.com/auth/gmail.addons.current.message.metadata',
  'https://www.googleapis.com/auth/gmail.addons.current.message.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.insert',
  'https://www.googleapis.com/auth/gmail.labels',
  'https://www.googleapis.com/auth/gmail.metadata',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.settings.basic',
  'https://www.googleapis.com/auth/gmail.settings.sharing',
];

export const DEFAULT_SUPPORT_EMAIL = 'sonlyhongduc@gmail.com';

export function buildDefaultGmailTemplates(): Record<GmailNotificationEventId, GmailTemplateItem> {
  return {
    verify_success: {
      eventId: 'verify_success',
      label: 'Xác minh tài khoản (Verified) thành công',
      enabled: true,
      recipientMode: 'user_and_support',
      subject: '[Verified] Chúc mừng {{userName}} đã xác minh tài khoản thành công',
      htmlBody: `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:640px;margin:0 auto;background:#f8fafc;padding:24px;border-radius:16px;border:1px solid #e2e8f0">
  <div style="background:linear-gradient(135deg,#0284c7,#10b981);color:#ffffff;padding:20px 24px;border-radius:12px">
    <h2 style="margin:0;font-size:20px">Xác Minh Tài Khoản Chính Thức (Verified)</h2>
    <p style="margin:6px 0 0;font-size:13px;opacity:.9">{{stationName}}</p>
  </div>
  <div style="background:#ffffff;padding:20px 24px;border-radius:12px;margin-top:16px;border:1px solid #e2e8f0;color:#1e293b;font-size:14px;line-height:1.6">
    <p>Xin chào <strong>{{userName}}</strong>,</p>
    <p>Tài khoản <strong>{{userEmail}}</strong> đã hoàn tất xác minh chính thức và được cấp huy hiệu <strong>Tick Xanh Verified</strong>.</p>
    <table style="width:100%;border-collapse:collapse;margin:12px 0;font-size:13px">
      <tr><td style="padding:6px 0;color:#64748b">Gói dịch vụ:</td><td style="padding:6px 0;font-weight:700">{{packageName}}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b">Mã đơn hàng:</td><td style="padding:6px 0;font-weight:700">{{orderCode}}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b">Số tiền thanh toán:</td><td style="padding:6px 0;font-weight:700;color:#059669">{{amount}}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b">Thời gian ghi nhận:</td><td style="padding:6px 0">{{time}}</td></tr>
    </table>
    <p style="margin-top:16px;color:#475569;font-size:12px">Email hỗ trợ: {{supportEmail}}</p>
  </div>
</div>`,
    },
    register_success: {
      eventId: 'register_success',
      label: 'Đăng ký tài khoản mới thành công',
      enabled: true,
      recipientMode: 'user_and_support',
      subject: '[Chào mừng] Đăng ký tài khoản thành công - {{userName}}',
      htmlBody: `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:640px;margin:0 auto;background:#f8fafc;padding:24px;border-radius:16px;border:1px solid #e2e8f0">
  <div style="background:linear-gradient(135deg,#059669,#0d9488);color:#ffffff;padding:20px 24px;border-radius:12px">
    <h2 style="margin:0;font-size:20px">Chào Mừng Thành Viên Mới</h2>
    <p style="margin:6px 0 0;font-size:13px;opacity:.9">{{stationName}}</p>
  </div>
  <div style="background:#ffffff;padding:20px 24px;border-radius:12px;margin-top:16px;border:1px solid #e2e8f0;color:#1e293b;font-size:14px;line-height:1.6">
    <p>Xin chào <strong>{{userName}}</strong>,</p>
    <p>Tài khoản của bạn đã được khởi tạo thành công trên cổng thông tin điện tử <strong>{{stationName}}</strong>.</p>
    <ul style="padding-left:18px;font-size:13px;color:#334155">
      <li>Email đăng ký: <strong>{{userEmail}}</strong></li>
      <li>Mã người dùng (UID): <strong>{{uid}}</strong></li>
      <li>Thời gian đăng ký: <strong>{{time}}</strong></li>
    </ul>
    <p style="margin-top:14px;font-size:12px;color:#475569">Mọi thắc mắc vui lòng phản hồi về {{supportEmail}}.</p>
  </div>
</div>`,
    },
    login_success: {
      eventId: 'login_success',
      label: 'Đăng nhập tài khoản thành công',
      enabled: true,
      recipientMode: 'user_only',
      subject: '[Bảo mật] Thông báo đăng nhập thành công lúc {{time}}',
      htmlBody: `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:640px;margin:0 auto;background:#f8fafc;padding:24px;border-radius:16px;border:1px solid #e2e8f0">
  <div style="background:#0f172a;color:#ffffff;padding:18px 24px;border-radius:12px">
    <h2 style="margin:0;font-size:18px">Cảnh Báo &amp; Xác Nhận Đăng Nhập</h2>
    <p style="margin:6px 0 0;font-size:13px;color:#cbd5e1">{{stationName}}</p>
  </div>
  <div style="background:#ffffff;padding:20px 24px;border-radius:12px;margin-top:16px;border:1px solid #e2e8f0;color:#1e293b;font-size:14px;line-height:1.6">
    <p>Xin chào <strong>{{userName}}</strong>,</p>
    <p>Hệ thống ghi nhận phiên đăng nhập thành công vào tài khoản <strong>{{userEmail}}</strong>.</p>
    <table style="width:100%;border-collapse:collapse;margin:10px 0;font-size:13px">
      <tr><td style="padding:5px 0;color:#64748b">Phương thức:</td><td style="padding:5px 0;font-weight:700">{{method}}</td></tr>
      <tr><td style="padding:5px 0;color:#64748b">Thời gian:</td><td style="padding:5px 0">{{time}}</td></tr>
    </table>
    <p style="font-size:12px;color:#64748b">Nếu không phải bạn thực hiện, vui lòng đổi mật khẩu hoặc liên hệ {{supportEmail}}.</p>
  </div>
</div>`,
    },
    payment_success: {
      eventId: 'payment_success',
      label: 'Thanh toán đơn hàng SePay thành công',
      enabled: true,
      recipientMode: 'user_and_support',
      subject: '[SePay] Biên nhận thanh toán đơn {{orderCode}} ({{amount}})',
      htmlBody: `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:640px;margin:0 auto;background:#f8fafc;padding:24px;border-radius:16px;border:1px solid #e2e8f0">
  <div style="background:linear-gradient(135deg,#059669,#0284c7);color:#ffffff;padding:20px 24px;border-radius:12px">
    <h2 style="margin:0;font-size:20px">Thanh Toán Đơn Hàng Thành Công</h2>
    <p style="margin:6px 0 0;font-size:13px;opacity:.9">{{stationName}} • Cổng SePay VietQR</p>
  </div>
  <div style="background:#ffffff;padding:20px 24px;border-radius:12px;margin-top:16px;border:1px solid #e2e8f0;color:#1e293b;font-size:14px;line-height:1.6">
    <p>Xin chào <strong>{{userName}}</strong>,</p>
    <p>Giao dịch cho đơn hàng <strong>{{orderCode}}</strong> đã được đối soát thành công.</p>
    <table style="width:100%;border-collapse:collapse;margin:12px 0;font-size:13px">
      <tr><td style="padding:6px 0;color:#64748b">Nội dung / Gói:</td><td style="padding:6px 0;font-weight:700">{{packageName}}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b">Số tiền đã thanh toán:</td><td style="padding:6px 0;font-weight:700;color:#059669">{{amount}}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b">Mã ưu đãi áp dụng:</td><td style="padding:6px 0">{{voucherCode}}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b">Thời gian hoàn tất:</td><td style="padding:6px 0">{{time}}</td></tr>
    </table>
    <p style="font-size:12px;color:#475569">Hỗ trợ giao dịch: {{supportEmail}}</p>
  </div>
</div>`,
    },
    custom_order_created: {
      eventId: 'custom_order_created',
      label: 'Admin tạo đơn hàng cấu hình riêng',
      enabled: true,
      recipientMode: 'user_and_support',
      subject: '[Đơn hàng mới] Bạn có đơn hàng {{orderCode}} cần thanh toán ({{amount}})',
      htmlBody: `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:640px;margin:0 auto;background:#f8fafc;padding:24px;border-radius:16px;border:1px solid #e2e8f0">
  <div style="background:linear-gradient(135deg,#d97706,#ea580c);color:#ffffff;padding:20px 24px;border-radius:12px">
    <h2 style="margin:0;font-size:20px">Thông Báo Đơn Hàng Thanh Toán Mới</h2>
    <p style="margin:6px 0 0;font-size:13px;opacity:.9">{{stationName}}</p>
  </div>
  <div style="background:#ffffff;padding:20px 24px;border-radius:12px;margin-top:16px;border:1px solid #e2e8f0;color:#1e293b;font-size:14px;line-height:1.6">
    <p>Xin chào <strong>{{userName}}</strong>,</p>
    <p>Quản trị viên vừa tạo một đơn hàng thanh toán mới cho tài khoản <strong>{{userEmail}}</strong>.</p>
    <table style="width:100%;border-collapse:collapse;margin:12px 0;font-size:13px">
      <tr><td style="padding:6px 0;color:#64748b">Mã đơn hàng:</td><td style="padding:6px 0;font-weight:700">{{orderCode}}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b">Tên đơn hàng:</td><td style="padding:6px 0;font-weight:700">{{packageName}}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b">Số tiền thanh toán:</td><td style="padding:6px 0;font-weight:700;color:#d97706">{{amount}}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b">Ghi chú:</td><td style="padding:6px 0">{{description}}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b">Thời gian tạo:</td><td style="padding:6px 0">{{time}}</td></tr>
    </table>
    <p>Vui lòng đăng nhập vào mục <strong>Xác minh tài khoản &rarr; Đơn hàng Admin</strong> để xem mã VietQR hoặc áp dụng Voucher ưu đãi (nếu có).</p>
    <p style="font-size:12px;color:#475569">Hỗ trợ: {{supportEmail}}</p>
  </div>
</div>`,
    },
  };
}

export const DEFAULT_GMAIL_NOTIFICATION_SETTINGS: GmailNotificationSettings = {
  enabled: true,
  autoSendOnUserEvents: true,
  supportEmail: DEFAULT_SUPPORT_EMAIL,
  senderName: 'Trạm Y Tế Cơ Sở SLHD',
  templates: buildDefaultGmailTemplates(),
};

export function normalizeGmailNotificationSettings(
  raw?: Partial<GmailNotificationSettings> | null
): GmailNotificationSettings {
  const defaults = DEFAULT_GMAIL_NOTIFICATION_SETTINGS;
  const defaultTemplates = buildDefaultGmailTemplates();
  const nextTemplates: Record<GmailNotificationEventId, GmailTemplateItem> = {
    verify_success: {
      ...defaultTemplates.verify_success,
      ...(raw?.templates?.verify_success || {}),
      eventId: 'verify_success',
    },
    register_success: {
      ...defaultTemplates.register_success,
      ...(raw?.templates?.register_success || {}),
      eventId: 'register_success',
    },
    login_success: {
      ...defaultTemplates.login_success,
      ...(raw?.templates?.login_success || {}),
      eventId: 'login_success',
    },
    payment_success: {
      ...defaultTemplates.payment_success,
      ...(raw?.templates?.payment_success || {}),
      eventId: 'payment_success',
    },
    custom_order_created: {
      ...defaultTemplates.custom_order_created,
      ...(raw?.templates?.custom_order_created || {}),
      eventId: 'custom_order_created',
    },
  };

  return {
    enabled: raw?.enabled !== undefined ? Boolean(raw.enabled) : defaults.enabled,
    autoSendOnUserEvents:
      raw?.autoSendOnUserEvents !== undefined
        ? Boolean(raw.autoSendOnUserEvents)
        : defaults.autoSendOnUserEvents,
    supportEmail: String(raw?.supportEmail || defaults.supportEmail).trim() || DEFAULT_SUPPORT_EMAIL,
    senderName: String(raw?.senderName || defaults.senderName).trim() || defaults.senderName,
    templates: nextTemplates,
    updatedAt: raw?.updatedAt,
    updatedBy: raw?.updatedBy,
  };
}

export function escapeHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderGmailTemplate(
  template: Pick<GmailTemplateItem, 'subject' | 'htmlBody'>,
  variables: Record<string, string | number | undefined | null>
): { subject: string; htmlBody: string } {
  const replaceTokens = (src: string, escapeValues: boolean): string =>
    String(src || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key) => {
      const val = variables[key];
      const str = val !== undefined && val !== null && String(val).trim() !== '' ? String(val) : '—';
      return escapeValues ? escapeHtml(str) : str;
    });

  return {
    subject: replaceTokens(template.subject, false).replace(/[\r\n]+/g, ' ').trim(),
    htmlBody: replaceTokens(template.htmlBody, true),
  };
}

function encodeUtf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function encodeGmailBase64Url(text: string): string {
  return encodeUtf8ToBase64(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeRfc2047Subject(subject: string): string {
  return `=?UTF-8?B?${encodeUtf8ToBase64(subject)}?=`;
}

function sanitizeHeaderAddr(value: string): string {
  return String(value || '').replace(/[\r\n<>]/g, '').trim();
}

export function buildRawMimeEmail(params: {
  to: string[];
  subject: string;
  htmlBody: string;
  fromName?: string;
  replyTo?: string;
}): string {
  const cleanTo = params.to
    .map(sanitizeHeaderAddr)
    .filter(e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
  if (cleanTo.length === 0) {
    throw new Error('Không có địa chỉ email người nhận hợp lệ.');
  }

  const lines: string[] = [];
  if (params.fromName) {
    const cleanName = encodeRfc2047Subject(params.fromName.replace(/[\r\n]/g, '').trim());
    lines.push(`From: ${cleanName}`);
  }
  lines.push(`To: ${cleanTo.join(', ')}`);
  if (params.replyTo && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sanitizeHeaderAddr(params.replyTo))) {
    lines.push(`Reply-To: ${sanitizeHeaderAddr(params.replyTo)}`);
  }
  lines.push(`Subject: ${encodeRfc2047Subject(params.subject)}`);
  lines.push('MIME-Version: 1.0');
  lines.push('Content-Type: text/html; charset=UTF-8');
  lines.push('Content-Transfer-Encoding: base64');
  lines.push('');
  lines.push(encodeUtf8ToBase64(params.htmlBody));

  return encodeGmailBase64Url(lines.join('\r\n'));
}

export async function sendGmailRawEmail(params: {
  accessToken: string;
  to: string[];
  subject: string;
  htmlBody: string;
  fromName?: string;
  replyTo?: string;
}): Promise<{ id: string; threadId?: string }> {
  const raw = buildRawMimeEmail({
    to: params.to,
    subject: params.subject,
    htmlBody: params.htmlBody,
    fromName: params.fromName,
    replyTo: params.replyTo,
  });

  const resp = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  const json = (await resp.json().catch(() => ({}))) as any;
  if (!resp.ok) {
    const msg =
      json?.error?.message ||
      (resp.status === 401 || resp.status === 403
        ? 'Phiên quyền Gmail đã hết hạn hoặc thiếu quyền gmail.send. Vui lòng kết nối lại Gmail.'
        : `Lỗi Gmail API (HTTP ${resp.status}).`);
    throw new Error(msg);
  }
  return {
    id: String(json.id || ''),
    threadId: json.threadId ? String(json.threadId) : undefined,
  };
}

export function resolveEventRecipients(params: {
  recipientMode: GmailTemplateItem['recipientMode'];
  userEmail?: string;
  supportEmail?: string;
  overrideRecipientEmail?: string;
}): string[] {
  const set = new Set<string>();
  const addIfEmail = (val?: string) => {
    const clean = String(val || '').trim();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      set.add(clean);
    }
  };

  if (params.overrideRecipientEmail) {
    addIfEmail(params.overrideRecipientEmail);
    return Array.from(set);
  }

  if (params.recipientMode === 'user_only') {
    addIfEmail(params.userEmail);
  } else if (params.recipientMode === 'support_only') {
    addIfEmail(params.supportEmail || DEFAULT_SUPPORT_EMAIL);
  } else {
    addIfEmail(params.userEmail);
    addIfEmail(params.supportEmail || DEFAULT_SUPPORT_EMAIL);
  }
  return Array.from(set);
}

export async function dispatchConfiguredGmailNotification(params: {
  accessToken: string;
  settings: GmailNotificationSettings;
  eventId: GmailNotificationEventId;
  variables: Record<string, string | number | undefined | null>;
  userEmail?: string;
  overrideRecipientEmail?: string;
  ignoreGlobalToggle?: boolean;
}): Promise<{ sent: boolean; messageId?: string; recipients: string[]; reason?: string }> {
  const norm = normalizeGmailNotificationSettings(params.settings);
  if (!params.ignoreGlobalToggle && (!norm.enabled || !norm.autoSendOnUserEvents)) {
    return { sent: false, recipients: [], reason: 'Thông báo Gmail tự động đang tắt.' };
  }
  const tpl = norm.templates[params.eventId];
  if (!tpl || (!params.ignoreGlobalToggle && !tpl.enabled)) {
    return { sent: false, recipients: [], reason: 'Template sự kiện đang tắt.' };
  }

  const recipients = resolveEventRecipients({
    recipientMode: tpl.recipientMode,
    userEmail: params.userEmail,
    supportEmail: norm.supportEmail,
    overrideRecipientEmail: params.overrideRecipientEmail,
  });

  if (recipients.length === 0) {
    return { sent: false, recipients: [], reason: 'Không tìm thấy email người nhận hợp lệ.' };
  }

  const mergedVars: Record<string, string | number | undefined | null> = {
    stationName: norm.senderName,
    supportEmail: norm.supportEmail,
    time: new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
    ...params.variables,
  };

  const rendered = renderGmailTemplate(tpl, mergedVars);
  const res = await sendGmailRawEmail({
    accessToken: params.accessToken,
    to: recipients,
    subject: rendered.subject,
    htmlBody: rendered.htmlBody,
    fromName: norm.senderName,
    replyTo: norm.supportEmail,
  });

  return {
    sent: true,
    messageId: res.id,
    recipients,
  };
}

export async function loadGmailNotificationSettings(): Promise<GmailNotificationSettings> {
  try {
    const snap = await getDoc(doc(db, 'systemSettings', 'portal'));
    if (snap.exists()) {
      const data = snap.data() as any;
      return normalizeGmailNotificationSettings(data?.gmailNotificationSettings);
    }
  } catch (err) {
    console.warn('loadGmailNotificationSettings warning:', err);
  }
  return DEFAULT_GMAIL_NOTIFICATION_SETTINGS;
}

export async function saveGmailNotificationSettings(
  next: GmailNotificationSettings,
  updatedBy?: string
): Promise<GmailNotificationSettings> {
  const clean = normalizeGmailNotificationSettings({
    ...next,
    updatedAt: new Date().toISOString(),
    ...(updatedBy ? { updatedBy } : {}),
  });
  await setDoc(
    doc(db, 'systemSettings', 'portal'),
    { gmailNotificationSettings: clean },
    { merge: true }
  );
  return clean;
}
