import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Mail,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Unlink,
  AlertTriangle,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  buildDefaultGmailTemplates,
  normalizeGmailNotificationSettings,
  renderGmailTemplate,
  saveGmailNotificationSettings,
} from '../../services/gmailNotificationService';
import type {
  GmailNotificationEventId,
  GmailNotificationSettings,
  GmailRecipientMode,
} from '../../types';

const EVENT_ORDER: Array<{
  id: GmailNotificationEventId;
  shortTitle: string;
  badge: string;
}> = [
  { id: 'verify_success', shortTitle: 'Xác minh (Verified)', badge: 'Verify' },
  { id: 'register_success', shortTitle: 'Đăng ký mới', badge: 'Register' },
  { id: 'login_success', shortTitle: 'Đăng nhập', badge: 'Login' },
  { id: 'payment_success', shortTitle: 'Thanh toán SePay', badge: 'Payment' },
  { id: 'custom_order_created', shortTitle: 'Đơn Admin mới', badge: 'Order' },
];

const PLACEHOLDER_TOKENS: Array<{ token: string; label: string }> = [
  { token: '{{userName}}', label: 'Tên người dùng' },
  { token: '{{userEmail}}', label: 'Email người dùng' },
  { token: '{{uid}}', label: 'UID' },
  { token: '{{orderCode}}', label: 'Mã đơn hàng' },
  { token: '{{amount}}', label: 'Số tiền' },
  { token: '{{packageName}}', label: 'Tên gói / đơn' },
  { token: '{{voucherCode}}', label: 'Mã Voucher' },
  { token: '{{description}}', label: 'Mô tả / Ghi chú' },
  { token: '{{method}}', label: 'Phương thức' },
  { token: '{{time}}', label: 'Thời gian' },
  { token: '{{stationName}}', label: 'Tên đơn vị' },
  { token: '{{supportEmail}}', label: 'Email hỗ trợ' },
];

export const GmailTemplatesManager: React.FC = () => {
  const {
    currentUser,
    isGmailConnected,
    gmailConnectedEmail,
    gmailNotificationSettings,
    connectGmailForNotifications,
    disconnectGmail,
    sendNotificationEmailByEvent,
  } = useAuth();
  const { showToast } = useToast();

  const [draft, setDraft] = useState<GmailNotificationSettings>(() =>
    normalizeGmailNotificationSettings(gmailNotificationSettings)
  );
  const [selectedEvent, setSelectedEvent] = useState<GmailNotificationEventId>('verify_success');
  const [saving, setSaving] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [testRecipient, setTestRecipient] = useState<string>(
    gmailConnectedEmail || gmailNotificationSettings.supportEmail || 'sonlyhongduc@gmail.com'
  );
  const [confirmTestOpen, setConfirmTestOpen] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);

  useEffect(() => {
    setDraft(normalizeGmailNotificationSettings(gmailNotificationSettings));
  }, [gmailNotificationSettings]);

  useEffect(() => {
    if (gmailConnectedEmail && !testRecipient) {
      setTestRecipient(gmailConnectedEmail);
    }
  }, [gmailConnectedEmail, testRecipient]);

  const activeTemplate = draft.templates[selectedEvent];

  const sampleVariables = useMemo(
    () => ({
      userName: currentUser?.displayName || 'Nguyễn Văn An',
      userEmail: testRecipient || draft.supportEmail,
      uid: currentUser?.uid || 'uid_demo_001',
      orderCode: 'TYT889911',
      amount: '50.000 đ',
      packageName: 'Xác Minh Tài Khoản Chính Thức (Verified)',
      voucherCode: 'UUDAI20',
      description: 'Đơn hàng thanh toán mẫu qua SePay VietQR',
      method: 'Google OAuth / Email',
      time: new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
      stationName: draft.senderName,
      supportEmail: draft.supportEmail,
    }),
    [currentUser?.displayName, currentUser?.uid, draft.senderName, draft.supportEmail, testRecipient]
  );

  const previewRendered = useMemo(
    () => renderGmailTemplate(activeTemplate, sampleVariables),
    [activeTemplate, sampleVariables]
  );

  const handleConnectGmail = async () => {
    setConnecting(true);
    try {
      const res = await connectGmailForNotifications();
      if (res.email) setTestRecipient(res.email);
      showToast(
        'success',
        `Đã kết nối Gmail (${res.email || 'thành công'}). Access Token được giữ an toàn trong bộ nhớ phiên.`
      );
    } catch (err: any) {
      showToast('error', err?.message || 'Không thể kết nối Gmail OAuth.');
    } finally {
      setConnecting(false);
    }
  };

  const handleSaveSettings = async () => {
    setSaving(true);
    try {
      const saved = await saveGmailNotificationSettings(draft, currentUser?.email || undefined);
      setDraft(saved);
      showToast('success', 'Đã lưu cấu hình & Templates thông báo Gmail lên hệ thống.');
    } catch (err: any) {
      showToast('error', err?.message || 'Không thể lưu cấu hình Gmail.');
    } finally {
      setSaving(false);
    }
  };

  const updateActiveTemplate = (patch: Partial<typeof activeTemplate>) => {
    setDraft((prev) => ({
      ...prev,
      templates: {
        ...prev.templates,
        [selectedEvent]: {
          ...prev.templates[selectedEvent],
          ...patch,
        },
      },
    }));
  };

  const handleResetTemplateDefault = () => {
    const defaults = buildDefaultGmailTemplates();
    updateActiveTemplate(defaults[selectedEvent]);
    showToast('info', 'Đã khôi phục nội dung mặc định cho template hiện tại (nhấn Lưu để áp dụng).');
  };

  const handleAppendToken = (token: string) => {
    updateActiveTemplate({
      htmlBody: `${activeTemplate.htmlBody}\n${token}`,
    });
  };

  const handleConfirmSendTest = async () => {
    const recipient = testRecipient.trim();
    if (!recipient) {
      showToast('error', 'Vui lòng nhập email người nhận thử nghiệm.');
      return;
    }
    setSendingTest(true);
    try {
      const res = await sendNotificationEmailByEvent(selectedEvent, sampleVariables, {
        overrideRecipientEmail: recipient,
        ignoreGlobalToggle: true,
      });
      if (!res.sent) {
        throw new Error(res.reason || 'Không thể gửi email thử nghiệm.');
      }
      setConfirmTestOpen(false);
      showToast('success', `Đã gửi Gmail thử thành công tới ${res.recipients.join(', ')}!`);
    } catch (err: any) {
      showToast('error', err?.message || 'Lỗi gửi Gmail thử nghiệm.');
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & OAuth Status */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                Thông Báo Gmail &amp; Templates Tự Động
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Google Workspace OAuth
                </span>
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                Quản lý mẫu email (Templates) gửi về Gmail khi xác minh tài khoản, đăng ký, đăng nhập, thanh toán SePay hoặc tạo đơn hàng mới.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isGmailConnected ? (
              <>
                <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Đang kết nối: {gmailConnectedEmail || 'Google OAuth'}</span>
                </div>
                <button
                  type="button"
                  onClick={disconnectGmail}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  Ngắt phiên
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleConnectGmail}
                disabled={connecting}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-sm transition-colors"
              >
                {connecting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                Kết nối Gmail OAuth để gửi thông báo
              </button>
            )}

            <button
              type="button"
              onClick={handleSaveSettings}
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-sm transition-colors"
            >
              {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Lưu cấu hình &amp; Templates
            </button>
          </div>
        </div>

        <div className="mt-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/60 p-3.5 text-xs text-slate-600 dark:text-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>
            Token OAuth Gmail chỉ lưu trong bộ nhớ tạm của phiên hiện tại và tự xóa khi đăng xuất. Tài khoản hỗ trợ mặc định: <strong>{draft.supportEmail}</strong>.
          </span>
        </div>

        {/* Global Settings */}
        <div className="mt-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 cursor-pointer">
            <div>
              <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Kích hoạt gửi Gmail</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Công tắc tổng của module</p>
            </div>
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(e) => setDraft((prev) => ({ ...prev, enabled: e.target.checked }))}
              className="w-4 h-4 accent-sky-600"
            />
          </label>

          <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 cursor-pointer">
            <div>
              <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Tự động khi sự kiện chạy</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Đăng ký, đăng nhập, Verify</p>
            </div>
            <input
              type="checkbox"
              checked={draft.autoSendOnUserEvents}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, autoSendOnUserEvents: e.target.checked }))
              }
              className="w-4 h-4 accent-emerald-600"
            />
          </label>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Email hỗ trợ / Quản trị nhận bản sao
            </label>
            <input
              type="email"
              value={draft.supportEmail}
              onChange={(e) => setDraft((prev) => ({ ...prev, supportEmail: e.target.value }))}
              placeholder="sonlyhongduc@gmail.com"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Tên hiển thị người gửi
            </label>
            <input
              type="text"
              value={draft.senderName}
              onChange={(e) => setDraft((prev) => ({ ...prev, senderName: e.target.value }))}
              placeholder="Trạm Y Tế Cơ Sở SLHD"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white"
            />
          </div>
        </div>
      </div>

      {/* Event Selector Tabs */}
      <div className="flex flex-wrap gap-2">
        {EVENT_ORDER.map((item) => {
          const tpl = draft.templates[item.id];
          const isActive = selectedEvent === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedEvent(item.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold border transition-all ${
                isActive
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-sky-600 dark:border-sky-500 shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-sky-400'
              }`}
            >
              <span>{item.shortTitle}</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold ${
                  tpl?.enabled
                    ? isActive
                      ? 'bg-emerald-400/20 text-emerald-200'
                      : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-500'
                }`}
              >
                {tpl?.enabled ? 'Bật' : 'Tắt'}
              </span>
            </button>
          );
        })}
      </div>

      {/* Template Editor & Sandboxed Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Left: Editor */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {activeTemplate.label}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Mã sự kiện: <code>{activeTemplate.eventId}</code>
              </p>
            </div>
            <button
              type="button"
              onClick={handleResetTemplateDefault}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Mặc định
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                Bật gửi template này
              </span>
              <input
                type="checkbox"
                checked={activeTemplate.enabled}
                onChange={(e) => updateActiveTemplate({ enabled: e.target.checked })}
                className="w-4 h-4 accent-emerald-600"
              />
            </label>

            <div>
              <select
                value={activeTemplate.recipientMode}
                onChange={(e) =>
                  updateActiveTemplate({
                    recipientMode: e.target.value as GmailRecipientMode,
                  })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
              >
                <option value="user_and_support">Gửi cho Người dùng &amp; Email hỗ trợ</option>
                <option value="user_only">Chỉ gửi cho Email Người dùng</option>
                <option value="support_only">Chỉ gửi cho Email Hỗ trợ / Admin</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
              Tiêu đề Email (Subject)
            </label>
            <input
              type="text"
              value={activeTemplate.subject}
              onChange={(e) => updateActiveTemplate({ subject: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                Chèn biến dữ liệu tự động (được thoát HTML an toàn)
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PLACEHOLDER_TOKENS.map((item) => (
                <button
                  key={item.token}
                  type="button"
                  onClick={() => handleAppendToken(item.token)}
                  title={`Chèn ${item.label}`}
                  className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-sky-100 dark:hover:bg-sky-900/40 text-[11px] font-mono text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors"
                >
                  {item.token}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
              Nội dung HTML Template
            </label>
            <textarea
              rows={12}
              value={activeTemplate.htmlBody}
              onChange={(e) => updateActiveTemplate({ htmlBody: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs text-slate-800 dark:text-slate-200"
            />
          </div>
        </div>

        {/* Right: Sandboxed Preview + Test Send */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Eye className="w-4 h-4 text-sky-600" />
              Xem trước Email thực tế
            </h3>
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Iframe Sandbox an toàn
            </span>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-1">
            <p className="text-slate-500 dark:text-slate-400">
              Từ: <strong className="text-slate-800 dark:text-slate-100">{draft.senderName}</strong>
            </p>
            <p className="text-slate-500 dark:text-slate-400">
              Tiêu đề: <strong className="text-slate-900 dark:text-white">{previewRendered.subject}</strong>
            </p>
          </div>

          <iframe
            sandbox=""
            title="Gmail Template Preview"
            srcDoc={previewRendered.htmlBody}
            className="w-full h-[360px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white"
          />

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
              Gửi thử nghiệm Template qua Gmail API
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="email"
                value={testRecipient}
                onChange={(e) => setTestRecipient(e.target.value)}
                placeholder="sonlyhongduc@gmail.com"
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={() => {
                  if (!isGmailConnected) {
                    showToast('error', 'Vui lòng bấm "Kết nối Gmail OAuth" ở phía trên trước khi gửi thử.');
                    return;
                  }
                  setConfirmTestOpen(true);
                }}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-sm transition-colors"
              >
                <Send className="w-4 h-4" />
                Gửi thử Template
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Explicit Confirmation Modal Before Sending Test Email */}
      {confirmTestOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-base font-bold text-slate-900 dark:text-white">
                    Xác nhận gửi email thử nghiệm
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Email thật sẽ được gửi qua Gmail API
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmTestOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 text-xs space-y-1.5 border border-slate-200 dark:border-slate-700">
              <p>
                <span className="text-slate-500">Sự kiện:</span>{' '}
                <strong className="text-slate-900 dark:text-white">{activeTemplate.label}</strong>
              </p>
              <p>
                <span className="text-slate-500">Người nhận:</span>{' '}
                <strong className="text-emerald-700 dark:text-emerald-300">{testRecipient}</strong>
              </p>
              <p>
                <span className="text-slate-500">Tiêu đề:</span>{' '}
                <strong className="text-slate-900 dark:text-white">{previewRendered.subject}</strong>
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmTestOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleConfirmSendTest}
                disabled={sendingTest}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold"
              >
                {sendingTest ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Xác nhận gửi Gmail
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
