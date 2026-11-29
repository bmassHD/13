import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  Copy,
  ExternalLink,
  FlaskConical,
  QrCode,
  RefreshCw,
  Ticket,
  X,
} from 'lucide-react';
import type { PaymentOrder, SepayPublicConfig, UserClaimedVoucher } from '../../types';
import { buildClientSepayQrUrl, formatVnd } from '../../services/sepayService';
import { useToast } from '../../contexts/ToastContext';
import {
  BankBrandLogo,
  buildVietQrBankRedirectUrl,
  findVietnamBank,
  VIETNAM_BANKS,
  VietQrBrandLogo,
  type VietnamBankOption,
} from '../../constants/vietnamBanks';

interface SepayCheckoutModalProps {
  order: PaymentOrder | null;
  config: SepayPublicConfig | null;
  isAdmin: boolean;
  isVerifiedActivation?: boolean;
  checkingPayment: boolean;
  sandboxProcessing: boolean;
  pollCountdown: number;
  lastCheckedAt: string | null;
  eligibleVouchers?: UserClaimedVoucher[];
  selectedVoucherCode?: string;
  applyingVoucher?: boolean;
  onSelectVoucherCode?: (code: string) => void;
  onApplyVoucher?: (orderCode: string, voucherCode: string) => void;
  onManualCheck: () => void;
  onAdminSandboxSuccess: () => void;
  onClose: () => void;
}

export const SepayCheckoutModal: React.FC<SepayCheckoutModalProps> = ({
  order,
  config,
  isAdmin,
  isVerifiedActivation = false,
  checkingPayment,
  sandboxProcessing,
  pollCountdown,
  lastCheckedAt,
  eligibleVouchers = [],
  selectedVoucherCode = '',
  applyingVoucher = false,
  onSelectVoucherCode,
  onApplyVoucher,
  onManualCheck,
  onAdminSandboxSuccess,
  onClose,
}) => {
  const { showToast } = useToast();
  const [paymentMethod, setPaymentMethod] = useState<'qr' | 'bank'>('qr');
  const [selectedBankCode, setSelectedBankCode] = useState<string>(
    () => findVietnamBank(config?.bankCode)?.code || 'MBBank'
  );
  const [copiedField, setCopiedField] = useState<string | null>(null);

  useEffect(() => {
    if (order) {
      setPaymentMethod('qr');
      setSelectedBankCode(findVietnamBank(config?.bankCode)?.code || 'MBBank');
      setCopiedField(null);
    }
  }, [order?.orderCode, config?.bankCode]);

  const selectedBank: VietnamBankOption = useMemo(
    () => findVietnamBank(selectedBankCode) || VIETNAM_BANKS[0],
    [selectedBankCode]
  );

  const effectiveAccount = config?.subAccount || config?.accountNumber || '';
  const receivingBankDisplay = config?.bankName || findVietnamBank(config?.bankCode)?.shortName || 'MB Bank';

  const bankRedirectUrl = useMemo(() => {
    if (!order) return '#';
    return buildVietQrBankRedirectUrl({
      bank: selectedBank,
      receivingBankCode: config?.bankCode || 'MBBank',
      accountNumber: config?.accountNumber || '',
      subAccount: config?.subAccount,
      amountVnd: order.amountVnd,
      orderCode: order.orderCode,
      accountHolder: config?.accountHolder,
    });
  }, [order, selectedBank, config]);

  if (!order) return null;

  const handleCopyValue = async (fieldKey: string, value: string, label: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(fieldKey);
      window.setTimeout(() => setCopiedField(prev => (prev === fieldKey ? null : prev)), 1800);
      showToast('success', `Đã sao chép ${label}`);
    } catch {
      // ignore
    }
  };

  const activeStage =
    order.status === 'paid'
      ? {
          step: 4,
          badge: 'Bước 4/4 · Hoàn tất',
          title: isVerifiedActivation
            ? 'Kích hoạt Tick Xanh Verified thành công'
            : 'Thanh toán đơn hàng thành công',
          detail: `Đã xác nhận thanh toán${
            order.sepayReferenceCode ? ` · Mã GD ${order.sepayReferenceCode}` : ''
          }.${isVerifiedActivation ? ' Trạng thái Verify đã được mở khóa cho tài khoản.' : ''}`,
          tone: 'done' as const,
        }
      : order.status === 'underpaid'
      ? {
          step: 2,
          badge: 'Bước 2/4 · Cần bổ sung',
          title: 'Chuyển khoản chưa đủ số tiền',
          detail: `Đã nhận ${formatVnd(order.paidAmountVnd || 0)}, vui lòng chuyển đủ ${formatVnd(
            order.amountVnd
          )} · Kiểm tra lại sau ${pollCountdown}s`,
          tone: 'warning' as const,
        }
      : checkingPayment || Boolean(lastCheckedAt)
      ? {
          step: 3,
          badge: `Bước 3/4 · Đếm ngược ${pollCountdown}s`,
          title: checkingPayment ? 'Đang đối soát giao dịch từ SePay...' : 'Đang lắng nghe giao dịch từ SePay',
          detail: `Tự động kiểm tra mỗi 3 giây${lastCheckedAt ? ` · Lần cuối ${lastCheckedAt}` : ''}`,
          tone: 'listening' as const,
        }
      : {
          step: 2,
          badge: `Bước 2/4 · Chờ ${pollCountdown}s`,
          title:
            paymentMethod === 'qr'
              ? 'Quét mã VietQR bằng App Ngân hàng'
              : `Chuyển khoản nhanh qua ${selectedBank.shortName}`,
          detail: `Chuyển đúng ${formatVnd(order.amountVnd)} với nội dung ${order.orderCode}`,
          tone: 'active' as const,
        };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in">
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-lg md:max-w-4xl overflow-hidden max-h-[92vh] overflow-y-auto">
        {/* Top Modal Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-sky-700 to-emerald-800 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <VietQrBrandLogo />
            <div className="min-w-0">
              <h3 className="font-bold text-base truncate">
                Thanh Toán SePay · {order.orderCode}
              </h3>
              <p className="text-xs text-sky-100 truncate">{order.packageName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
            aria-label="Đóng cửa sổ thanh toán"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Method Switcher */}
        <div className="px-6 pt-5 pb-1">
          <div className="inline-flex w-full sm:w-auto p-1 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 gap-1">
            <button
              type="button"
              onClick={() => setPaymentMethod('qr')}
              className={`flex-1 sm:flex-none px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer ${
                paymentMethod === 'qr'
                  ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <QrCode className="w-4 h-4" />
              <span>Quét mã QR (VietQR)</span>
            </button>
            <button
              type="button"
              onClick={() => setPaymentMethod('bank')}
              className={`flex-1 sm:flex-none px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer ${
                paymentMethod === 'bank'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Building2 className="w-4 h-4" />
              <span>Chọn ngân hàng (Chuyển khoản nhanh)</span>
            </button>
          </div>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6 items-start text-xs">
          {/* Left Panel: VietQR Scan OR Bank Selector & Pre-filled Redirect */}
          {paymentMethod === 'qr' ? (
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col items-center gap-3">
              <div className="w-full flex items-center justify-between gap-2">
                <VietQrBrandLogo />
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  Napas 24/7 · SePay
                </span>
              </div>

              {order.qrUrl || config?.accountNumber ? (
                <img
                  src={
                    order.qrUrl ||
                    buildClientSepayQrUrl({
                      bankCode: config?.bankCode || 'MBBank',
                      accountNumber: config?.accountNumber || '',
                      subAccount: config?.subAccount,
                      amountVnd: order.amountVnd,
                      orderCode: order.orderCode,
                      qrTemplate: config?.qrTemplate,
                    })
                  }
                  alt={`SePay VietQR ${order.orderCode}`}
                  referrerPolicy="no-referrer"
                  className="w-60 max-h-[340px] object-contain rounded-2xl shadow-sm bg-white p-2 border border-slate-200"
                />
              ) : (
                <div className="w-56 h-56 rounded-2xl bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-300">
                  Đang tạo mã QR...
                </div>
              )}

              <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center leading-relaxed">
                Mở bất kỳ ứng dụng ngân hàng nào để quét mã <strong>VietQR</strong>. Số tiền và nội dung chuyển khoản sẽ được điền sẵn tự động.
              </p>

              <button
                type="button"
                onClick={() => setPaymentMethod('bank')}
                className="text-[11px] font-bold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
              >
                Không quét được mã? Chuyển sang Chọn ngân hàng →
              </button>
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-extrabold text-slate-900 dark:text-white text-xs">
                    Chọn ngân hàng bạn đang sử dụng
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Chuyển hướng sang ứng dụng/web ngân hàng với thông tin điền sẵn
                  </p>
                </div>
                <VietQrBrandLogo />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
                {VIETNAM_BANKS.map(bank => {
                  const selected = bank.code === selectedBank.code;
                  return (
                    <button
                      key={bank.code}
                      type="button"
                      onClick={() => setSelectedBankCode(bank.code)}
                      className={`p-2 rounded-xl border text-left flex items-center gap-2.5 transition cursor-pointer ${
                        selected
                          ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-500 ring-1 ring-sky-500/40'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <BankBrandLogo bank={bank} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-900 dark:text-white text-[11px] truncate">
                          {bank.shortName}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {bank.name}
                        </div>
                      </div>
                      {selected && <Check className="w-3.5 h-3.5 text-sky-600 shrink-0" />}
                    </button>
                  );
                })}
              </div>

              {/* Pre-filled Auto Redirect Action */}
              <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/80 space-y-2.5">
                <div className="flex items-center gap-2.5">
                  <BankBrandLogo bank={selectedBank} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="font-extrabold text-slate-900 dark:text-white truncate">
                      {selectedBank.shortName} · Thông tin chuyển khoản tự động điền sẵn
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      Tự động thiết lập STK {effectiveAccount || '—'} · {formatVnd(order.amountVnd)} · ND: {order.orderCode}
                    </div>
                  </div>
                </div>

                {order.status !== 'paid' && order.status !== 'cancelled' && (
                  <div className="space-y-2 pt-1">
                    <a
                      href={bankRedirectUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-sky-600 to-emerald-600 hover:from-sky-700 hover:to-emerald-700 text-white font-bold inline-flex items-center justify-center gap-2 shadow-sm transition"
                    >
                      <span>Mở ứng dụng {selectedBank.shortName} để thanh toán ngay</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <a
                      href={selectedBank.webUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold inline-flex items-center justify-center gap-1.5 transition"
                    >
                      <span>Mở Internet Banking {selectedBank.shortName} trên web</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Right Panel: Pre-filled Transfer Summary, Inline Voucher, Live Polling & Actions */}
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-2.5">
              <div className="flex justify-between items-center gap-2">
                <span className="text-slate-500 dark:text-slate-400">Ngân hàng nhận:</span>
                <span className="font-bold text-slate-900 dark:text-white">{receivingBankDisplay}</span>
              </div>

              <div className="flex justify-between items-center gap-2">
                <span className="text-slate-500 dark:text-slate-400">Số tài khoản:</span>
                <button
                  type="button"
                  onClick={() => void handleCopyValue('account', effectiveAccount, 'số tài khoản')}
                  className="font-mono font-bold text-slate-900 dark:text-white tabular-nums inline-flex items-center gap-1.5 hover:text-sky-600 cursor-pointer"
                  title="Sao chép số tài khoản"
                >
                  <span>{effectiveAccount || '—'}</span>
                  {copiedField === 'account' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                  )}
                </button>
              </div>

              <div className="flex justify-between items-center gap-2">
                <span className="text-slate-500 dark:text-slate-400">Chủ tài khoản:</span>
                <span className="font-bold text-slate-900 dark:text-white text-right">
                  {config?.accountHolder || '—'}
                </span>
              </div>

              <div className="flex justify-between items-center pt-1.5 border-t border-slate-200 dark:border-slate-700">
                <span className="text-slate-500 dark:text-slate-400">Số tiền chính xác:</span>
                <div className="flex items-baseline gap-2 flex-wrap justify-end">
                  {order.originalAmountVnd && order.originalAmountVnd > order.amountVnd && (
                    <span className="text-xs text-slate-400 line-through font-mono tabular-nums">
                      {formatVnd(order.originalAmountVnd)}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyValue('amount', String(Math.round(order.amountVnd)), 'số tiền')
                    }
                    className="inline-flex items-center gap-1.5 cursor-pointer group"
                    title="Sao chép số tiền"
                  >
                    <span className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                      {formatVnd(order.amountVnd)}
                    </span>
                    {copiedField === 'amount' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-600" />
                    )}
                  </button>
                </div>
              </div>

              {order.appliedVoucherCode && (
                <div className="flex justify-between items-center text-[11px] text-amber-700 dark:text-amber-300">
                  <span>Voucher áp dụng:</span>
                  <span className="font-mono font-bold">
                    {order.appliedVoucherCode} (-{formatVnd(order.discountVnd || 0)})
                  </span>
                </div>
              )}

              <div className="flex justify-between items-center gap-2">
                <span className="text-slate-500 dark:text-slate-400">Nội dung CK (bắt buộc):</span>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyValue('orderCode', order.orderCode, 'nội dung chuyển khoản')
                  }
                  className="px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-mono font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>{order.orderCode}</span>
                  {copiedField === 'orderCode' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Inline Apply Voucher Inside Modal for Pending Orders */}
            {order.status === 'pending' &&
              !order.appliedVoucherCode &&
              eligibleVouchers.length > 0 &&
              onApplyVoucher &&
              onSelectVoucherCode && (
                <div className="p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800 space-y-2">
                  <div className="font-bold text-amber-800 dark:text-amber-300 inline-flex items-center gap-1.5">
                    <Ticket className="w-3.5 h-3.5" />
                    <span>Áp dụng Voucher từ kho trước khi chuyển khoản</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={selectedVoucherCode}
                      onChange={e => onSelectVoucherCode(e.target.value)}
                      className="flex-1 px-2.5 py-2 rounded-xl border border-amber-200 dark:border-amber-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100"
                    >
                      <option value="">-- Chọn Voucher --</option>
                      {eligibleVouchers.map(v => (
                        <option key={v.id} value={v.code}>
                          {v.code} (
                          {v.discountType === 'percent'
                            ? `-${v.discountValue}%`
                            : `-${formatVnd(v.discountValue)}`}
                          )
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!selectedVoucherCode || applyingVoucher}
                      onClick={() => onApplyVoucher(order.orderCode, selectedVoucherCode)}
                      className="px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer disabled:opacity-50"
                    >
                      {applyingVoucher ? 'Đang áp...' : 'Áp dụng'}
                    </button>
                  </div>
                </div>
              )}

            {/* Single Active Step SePay Transaction Progress */}
            <div
              className={`p-4 rounded-2xl border space-y-2.5 transition-all ${
                activeStage.tone === 'done'
                  ? 'bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800'
                  : activeStage.tone === 'warning'
                  ? 'bg-amber-50/90 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800'
                  : 'bg-sky-50/80 dark:bg-sky-950/25 border-sky-200 dark:border-sky-800'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Tiến trình SePay hiện tại
                </span>
                <span
                  className={`text-[11px] font-bold tabular-nums ${
                    activeStage.tone === 'done'
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : activeStage.tone === 'warning'
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-sky-700 dark:text-sky-300'
                  }`}
                >
                  {activeStage.badge}
                </span>
              </div>

              <div className="flex items-start gap-3">
                <span
                  className={`w-7 h-7 rounded-full text-xs font-extrabold tabular-nums flex items-center justify-center shrink-0 mt-0.5 ${
                    activeStage.tone === 'done'
                      ? 'bg-emerald-600 text-white'
                      : activeStage.tone === 'warning'
                      ? 'bg-amber-500 text-white'
                      : 'bg-sky-600 text-white'
                  }`}
                >
                  {activeStage.tone === 'done' ? (
                    <Check className="w-4 h-4" />
                  ) : activeStage.tone === 'warning' ? (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  ) : activeStage.tone === 'listening' ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    activeStage.step
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div
                    className={`text-xs font-extrabold leading-snug ${
                      activeStage.tone === 'done'
                        ? 'text-emerald-800 dark:text-emerald-200'
                        : activeStage.tone === 'warning'
                        ? 'text-amber-800 dark:text-amber-200'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {activeStage.title}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed tabular-nums mt-0.5">
                    {activeStage.detail}
                  </div>
                </div>
              </div>
            </div>

            {order.status !== 'paid' && order.status !== 'cancelled' && (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={checkingPayment || sandboxProcessing}
                  onClick={onManualCheck}
                  className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-4 h-4 ${checkingPayment ? 'animate-spin' : ''}`} />
                  <span>
                    {checkingPayment ? 'Đang kiểm tra giao dịch...' : 'Tôi đã chuyển khoản · Kiểm tra ngay'}
                  </span>
                </button>

                {isAdmin && (
                  <button
                    type="button"
                    disabled={sandboxProcessing || checkingPayment}
                    onClick={onAdminSandboxSuccess}
                    className="w-full py-2.5 px-4 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-bold inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-60 transition"
                  >
                    <FlaskConical className={`w-4 h-4 ${sandboxProcessing ? 'animate-pulse' : ''}`} />
                    <span>
                      {sandboxProcessing ? 'Đang xử lý Sandbox...' : 'Sandbox thành công (Admin)'}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
