import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  CheckCircle2,
  Copy,
  FlaskConical,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Webhook,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import type {
  PaymentOrder,
  SepayPublicConfig,
  SystemSettings,
  VipPackageConfig,
  VipStatusInfo,
} from '../../types';
import {
  buildClientSepayQrUrl,
  createVipPaymentOrder,
  deleteMyPaymentOrder,
  fetchMyPaymentOrders,
  fetchPublicSepayConfig,
  formatVnd,
  pollPaymentOrderStatus,
  runAdminSepaySandboxSuccess,
} from '../../services/sepayService';
import { VerifiedBlueTick } from '../common/VerifiedBlueTick';
import { VerifiedMemberPortal } from './VerifiedMemberPortal';

interface VipPremiumViewProps {
  settings: SystemSettings;
  onOpenAuthModal: () => void;
  onNavigate?: (view: string, extraQuery?: string) => void;
  onExitToPortal?: () => void;
}

export const VipPremiumView: React.FC<VipPremiumViewProps> = ({
  settings,
  onOpenAuthModal,
  onNavigate,
  onExitToPortal,
}) => {
  const { currentUser, userProfile, isActualAdmin } = useAuth();
  const { showToast } = useToast();

  const [config, setConfig] = useState<SepayPublicConfig | null>(settings.sepayConfig || null);
  const [orders, setOrders] = useState<PaymentOrder[]>([]);
  const [vipStatus, setVipStatus] = useState<VipStatusInfo>({
    isVip: Boolean(userProfile?.isVip),
    vipTier: userProfile?.vipTier,
    vipPackageName: userProfile?.vipPackageName,
    vipActivatedAt: userProfile?.vipActivatedAt,
    vipExpiresAt: userProfile?.vipExpiresAt,
    vipOrderCode: userProfile?.vipOrderCode,
    source: userProfile?.isVip ? 'admin' : 'none',
  });
  const [loading, setLoading] = useState(true);
  const [creatingPkgId, setCreatingPkgId] = useState<string | null>(null);
  const [activeOrder, setActiveOrder] = useState<PaymentOrder | null>(null);
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [sandboxProcessing, setSandboxProcessing] = useState(false);
  const [pollCountdown, setPollCountdown] = useState(3);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [confirmDeleteOrder, setConfirmDeleteOrder] = useState<PaymentOrder | null>(null);
  const [deletingOrderCode, setDeletingOrderCode] = useState<string | null>(null);

  const activeUidRef = useRef<string>(currentUser?.uid || '');
  activeUidRef.current = currentUser?.uid || '';

  const syncAuthVerifiedState = (nextStatus: VipStatusInfo, ownerUid?: string) => {
    window.dispatchEvent(
      new CustomEvent('tyt-sepay-verified-updated', {
        detail: { ...nextStatus, ...(ownerUid ? { uid: ownerUid } : {}) },
      })
    );
  };

  const loadData = async () => {
    const requestUid = currentUser?.uid || '';
    setLoading(true);
    try {
      const pubCfg = await fetchPublicSepayConfig();
      if (activeUidRef.current !== requestUid) return;
      setConfig(pubCfg);
      if (requestUid) {
        const res = await fetchMyPaymentOrders(requestUid);
        if (activeUidRef.current !== requestUid) return;
        const ownedOrders = (res.orders || []).filter(o => o.uid === requestUid);
        setOrders(ownedOrders);
        setVipStatus(res.vipStatus);
        syncAuthVerifiedState(res.vipStatus, requestUid);
      } else {
        setOrders([]);
        setVipStatus({ isVip: false, source: 'none' });
      }
    } catch (err: any) {
      if (activeUidRef.current === requestUid) {
        showToast('error', 'Không thể tải thông tin xác minh tài khoản', err?.message);
      }
    } finally {
      if (activeUidRef.current === requestUid) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    setOrders([]);
    setActiveOrder(null);
    setConfirmDeleteOrder(null);
    setLastCheckedAt(null);
    setPollCountdown(3);
    setCreatingPkgId(null);
    setCheckingPayment(false);
    setSandboxProcessing(false);
    setVipStatus({
      isVip: Boolean(userProfile?.isVip),
      vipTier: userProfile?.vipTier,
      vipPackageName: userProfile?.vipPackageName,
      vipActivatedAt: userProfile?.vipActivatedAt,
      vipExpiresAt: userProfile?.vipExpiresAt,
      vipOrderCode: userProfile?.vipOrderCode,
      source: userProfile?.isVip ? 'admin' : 'none',
    });
    void loadData();
  }, [currentUser?.uid]);

  // Live 3-second polling + 1-second step countdown while SePay VietQR payment modal is open on an unpaid order
  useEffect(() => {
    if (!activeOrder || activeOrder.status === 'paid' || !currentUser?.uid) return;
    if (activeOrder.uid && activeOrder.uid !== currentUser.uid) return;
    const pollUid = currentUser.uid;
    const targetOrderCode = activeOrder.orderCode;
    setPollCountdown(3);

    const countdownTimer = window.setInterval(() => {
      setPollCountdown(prev => (prev <= 1 ? 3 : prev - 1));
    }, 1000);

    const timer = window.setInterval(async () => {
      try {
        const res = await pollPaymentOrderStatus(targetOrderCode);
        if (activeUidRef.current !== pollUid) return;
        setActiveOrder(res.order);
        setVipStatus(res.vipStatus);
        setLastCheckedAt(new Date().toLocaleTimeString('vi-VN'));
        setPollCountdown(3);
        setOrders(prev => {
          const exists = prev.some(o => o.orderCode === res.order.orderCode);
          return exists
            ? prev.map(o => (o.orderCode === res.order.orderCode ? res.order : o))
            : [res.order, ...prev];
        });
        if (res.order.status === 'paid') {
          syncAuthVerifiedState(res.vipStatus, pollUid);
          showToast(
            'success',
            'Thanh toán SePay thành công!',
            'Trạng thái Verify (Tick Xanh) đã được kích hoạt tự động cho tài khoản của bạn.'
          );
        }
      } catch {
        // non-blocking poll
      }
    }, 3000);
    return () => {
      window.clearInterval(countdownTimer);
      window.clearInterval(timer);
    };
  }, [activeOrder?.orderCode, activeOrder?.status, currentUser?.uid]);

  const isAlreadyVerified = Boolean(vipStatus.isVip || userProfile?.isVip);

  const visibleOrders = useMemo(() => {
    if (!currentUser?.uid) return [];
    return orders.filter(o => o && o.orderCode && o.uid === currentUser.uid);
  }, [orders, currentUser?.uid]);

  const openOrderQrModal = (order: PaymentOrder) => {
    setLastCheckedAt(null);
    setPollCountdown(3);
    setActiveOrder(order);
  };

  const handleSelectPackage = async (pkg: VipPackageConfig) => {
    if (!currentUser) {
      onOpenAuthModal();
      return;
    }
    if (isAlreadyVerified) {
      showToast(
        'info',
        'Tài khoản đã được xác minh (Verified)',
        'Tính năng mua lại gói Verify đã được vô hiệu hóa vì tài khoản của bạn đang có hiệu lực.'
      );
      return;
    }
    const requestUid = currentUser.uid;
    setCreatingPkgId(pkg.id);
    try {
      const res = await createVipPaymentOrder({
        packageId: pkg.id,
        userName: userProfile?.organizationName || userProfile?.displayName || currentUser.email || 'Người dùng',
      });
      if (activeUidRef.current !== requestUid) return;
      setConfig(res.config);
      setLastCheckedAt(null);
      setPollCountdown(3);
      setActiveOrder(res.order);
      setOrders(prev => [res.order, ...prev.filter(o => o.orderCode !== res.order.orderCode)]);
    } catch (err: any) {
      showToast('error', 'Không thể tạo đơn thanh toán SePay', err?.message);
    } finally {
      setCreatingPkgId(null);
    }
  };

  const handleManualVerifyCheck = async () => {
    if (!activeOrder || !currentUser?.uid) return;
    const requestUid = currentUser.uid;
    setCheckingPayment(true);
    try {
      const res = await pollPaymentOrderStatus(activeOrder.orderCode);
      if (activeUidRef.current !== requestUid) return;
      setActiveOrder(res.order);
      setVipStatus(res.vipStatus);
      setLastCheckedAt(new Date().toLocaleTimeString('vi-VN'));
      setPollCountdown(3);
      setOrders(prev => {
        const exists = prev.some(o => o.orderCode === res.order.orderCode);
        return exists
          ? prev.map(o => (o.orderCode === res.order.orderCode ? res.order : o))
          : [res.order, ...prev];
      });
      if (res.order.status === 'paid') {
        syncAuthVerifiedState(res.vipStatus, requestUid);
        showToast(
          'success',
          'Đã nhận thanh toán qua SePay!',
          'Tài khoản của bạn đã được kích hoạt trạng thái Verify (Tick Xanh).'
        );
      } else {
        showToast(
          'info',
          'Chưa ghi nhận giao dịch khớp mã đơn',
          'Vui lòng chuyển khoản đúng số tiền và nội dung chuyển khoản rồi đợi vài giây.'
        );
      }
    } catch (err: any) {
      showToast('error', 'Không thể kiểm tra trạng thái đơn hàng', err?.message);
    } finally {
      setCheckingPayment(false);
    }
  };

  const handleAdminSandboxSuccess = async () => {
    if (!activeOrder || !isActualAdmin || !currentUser?.uid) return;
    const requestUid = currentUser.uid;
    setSandboxProcessing(true);
    try {
      const res = await runAdminSepaySandboxSuccess(activeOrder.orderCode);
      if (activeUidRef.current !== requestUid) return;
      setActiveOrder(res.order);
      setVipStatus(res.vipStatus);
      setOrders(prev => prev.map(o => (o.orderCode === res.order.orderCode ? res.order : o)));
      syncAuthVerifiedState(res.vipStatus, requestUid);
      showToast(
        'success',
        'Sandbox thành công (Admin)!',
        `Đơn ${res.order.orderCode} đã chuyển sang Hoàn tất và kích hoạt Tick Xanh Verified.`
      );
    } catch (err: any) {
      showToast('error', 'Chạy Sandbox thành công thất bại', err?.message);
    } finally {
      setSandboxProcessing(false);
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
      showToast('success', 'Đã sao chép nội dung chuyển khoản');
    } catch {
      // ignore
    }
  };

  const handleConfirmDeleteMyOrder = async () => {
    if (!confirmDeleteOrder) return;
    const code = confirmDeleteOrder.orderCode;
    setDeletingOrderCode(code);
    try {
      await deleteMyPaymentOrder(code);
      setOrders(prev => prev.filter(o => o.orderCode !== code));
      if (activeOrder?.orderCode === code) {
        setActiveOrder(null);
      }
      showToast('success', `Đã xóa đơn hàng ${code}`);
      setConfirmDeleteOrder(null);
    } catch (err: any) {
      showToast('error', `Không thể xóa đơn hàng ${code}`, err?.message);
    } finally {
      setDeletingOrderCode(null);
    }
  };

  const activePackages = (config?.packages || []).filter(p => p.isActive);
  const displayName =
    userProfile?.organizationName || userProfile?.displayName || currentUser?.email || 'Tài khoản của bạn';

  if (isAlreadyVerified) {
    return (
      <VerifiedMemberPortal
        settings={settings}
        onExitToPortal={onExitToPortal || (() => onNavigate?.('portal'))}
        onNavigate={onNavigate}
        initialConfig={config}
        initialOrders={visibleOrders}
        initialVipStatus={vipStatus}
        standalone={false}
      />
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6 animate-in fade-in">
      {/* Hero Status Banner */}
      <div className="p-6 rounded-3xl bg-gradient-to-r from-sky-700 via-blue-800 to-emerald-800 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-sky-100 text-xs font-bold">
            <BadgeCheck className="w-4 h-4 text-sky-200" />
            <span>Thanh Toán Chính Thức qua SePay VietQR</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight flex items-center gap-2 flex-wrap">
            <span>
              {vipStatus.isVip
                ? 'Tài Khoản Đã Được Xác Minh Chính Thức (Verified)'
                : 'Mua Trạng Thái Verify Tài Khoản (Tick Xanh)'}
            </span>
            {vipStatus.isVip && <VerifiedBlueTick size="md" />}
          </h1>
          <p className="text-xs sm:text-sm text-sky-50/90 max-w-2xl">
            {vipStatus.isVip
              ? `Mã đối soát: ${vipStatus.vipOrderCode || 'Quản trị viên cấp'} · Hiệu lực đến ${
                  vipStatus.vipExpiresAt ? new Date(vipStatus.vipExpiresAt).toLocaleDateString('vi-VN') : 'Dài hạn'
                }. Huy hiệu Tick Xanh đã hiển thị trên toàn hệ thống.`
              : 'Quét mã VietQR ngân hàng qua cổng thanh toán SePay chính thức. Ngay khi giao dịch hoàn tất, hệ thống tự động kích hoạt huy hiệu Tick Xanh Verified cho tài khoản của bạn.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!currentUser ? (
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="px-5 py-2.5 rounded-xl bg-white text-sky-900 font-bold text-xs shadow-md hover:bg-sky-50 cursor-pointer"
            >
              Đăng nhập để xác minh tài khoản
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Cập nhật trạng thái</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Verification Purchase & Badge Status Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Verification Tier Card(s) */}
        <div className="lg:col-span-5 space-y-4">
          {activePackages.length === 0 ? (
            <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 text-center">
              Hiện chưa mở đăng ký mua trạng thái Verify trực tuyến. Vui lòng liên hệ Quản trị viên để được tạo đơn hàng thanh toán riêng.
            </div>
          ) : (
            activePackages.map(pkg => (
              <div
                key={pkg.id}
                className="p-6 rounded-3xl bg-white dark:bg-slate-900 border-2 border-sky-400/70 dark:border-sky-600/70 flex flex-col justify-between space-y-5 shadow-sm h-full"
              >
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 text-[11px] font-extrabold">
                      <VerifiedBlueTick size="xs" />
                      <span>{pkg.badgeText || 'Tick Xanh Verified'}</span>
                    </span>
                    <span className="text-xs font-semibold text-slate-500">
                      Hiệu lực {pkg.durationDays} ngày
                    </span>
                  </div>

                  <div>
                    <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">{pkg.name}</h2>
                    {pkg.subtitle && <p className="text-xs text-slate-500 mt-1 leading-relaxed">{pkg.subtitle}</p>}
                  </div>

                  <div className="flex items-baseline gap-2 pt-1">
                    <span className="text-3xl font-extrabold text-emerald-700 dark:text-emerald-300 font-mono">
                      {formatVnd(pkg.priceVnd)}
                    </span>
                    <span className="text-xs text-slate-500">/ {pkg.durationDays} ngày</span>
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs text-slate-700 dark:text-slate-300">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-400">
                      Quyền lợi duy nhất (1)
                    </div>
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                      <span>
                        <strong>Chứng minh là người thật đã được xác minh</strong> — Hiển thị huy hiệu Tick Xanh Verified chính thức trên hồ sơ và toàn hệ thống.
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isAlreadyVerified || creatingPkgId === pkg.id || config?.enabled === false}
                  onClick={() => void handleSelectPackage(pkg)}
                  className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-sky-600 to-blue-700 hover:from-sky-700 hover:to-blue-800 text-white text-xs font-bold inline-flex items-center justify-center gap-2 shadow-md cursor-pointer transition disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <QrCode className="w-4 h-4" />
                  <span>
                    {isAlreadyVerified
                      ? 'Đã sở hữu Verify (Không thể mua lại)'
                      : creatingPkgId === pkg.id
                      ? 'Đang tạo đơn SePay...'
                      : 'Mua trạng thái Verify qua SePay'}
                  </span>
                </button>
              </div>
            ))
          )}
        </div>

        {/* Account Verification Status & Live Badge Preview */}
        <div className="lg:col-span-7 p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-sky-600" />
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Trạng Thái Xác Minh &amp; Hiển Thị Huy Hiệu
                </h2>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                  vipStatus.isVip
                    ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                {vipStatus.isVip ? 'Đã Verify' : 'Chưa Verify'}
              </span>
            </div>

            {/* Live Badge Preview Card */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-sky-500 to-blue-700 text-white flex items-center justify-center font-extrabold text-lg shrink-0">
                  {displayName.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                      {displayName}
                    </span>
                    <VerifiedBlueTick
                      size="md"
                      className={vipStatus.isVip ? '' : 'opacity-30 grayscale'}
                      title={
                        vipStatus.isVip
                          ? 'Tài khoản đã xác minh chính thức (Verified)'
                          : 'Minh họa huy hiệu Tick Xanh sau khi Verify'
                      }
                    />
                  </div>
                  <div className="text-xs text-slate-500 truncate">
                    {currentUser ? currentUser.email || 'Tài khoản đã đăng nhập' : 'Đăng nhập để xem trạng thái tài khoản'}
                  </div>
                </div>
              </div>
              <span className="text-[11px] font-semibold text-slate-500 shrink-0 hidden sm:inline">
                {vipStatus.isVip ? 'Đang hiển thị công khai' : 'Xem trước huy hiệu'}
              </span>
            </div>

            {vipStatus.isVip ? (
              <div className="p-4 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Trạng thái:</span>
                  <div className="font-bold text-emerald-700 dark:text-emerald-300 mt-0.5">
                    {vipStatus.vipPackageName || 'Tài khoản Verified chính thức'}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Mã đơn SePay đối soát:</span>
                  <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                    {vipStatus.vipOrderCode || 'Cấp bởi Quản trị viên'}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Ngày kích hoạt:</span>
                  <div className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                    {vipStatus.vipActivatedAt
                      ? new Date(vipStatus.vipActivatedAt).toLocaleString('vi-VN')
                      : '—'}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Hiệu lực đến:</span>
                  <div className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                    {vipStatus.vipExpiresAt
                      ? new Date(vipStatus.vipExpiresAt).toLocaleDateString('vi-VN')
                      : 'Dài hạn'}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="font-extrabold text-sky-700 dark:text-sky-400">Bước 1 · Tạo đơn</div>
                  <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                    Nhấn &ldquo;Mua trạng thái Verify qua SePay&rdquo; hoặc mở đơn hàng được Admin cấu hình số tiền riêng.
                  </p>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="font-extrabold text-sky-700 dark:text-sky-400">Bước 2 · Quét VietQR</div>
                  <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                    Dùng app ngân hàng quét mã QR, giữ nguyên số tiền và nội dung chuyển khoản bắt buộc.
                  </p>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="font-extrabold text-emerald-700 dark:text-emerald-400">Bước 3 · Kích hoạt ngay</div>
                  <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                    Webhook SePay tự động xác nhận giao dịch và bật Tick Xanh Verified trong vài giây.
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/25 border border-sky-200/80 dark:border-sky-900 text-[11px] text-sky-800 dark:text-sky-300 flex items-center gap-2">
            <Webhook className="w-4 h-4 shrink-0" />
            <span className="break-all">
              Cổng tiếp nhận giao dịch thời gian thực:{' '}
              <strong className="font-mono">
                {config?.webhookUrl || 'https://tyt.slhd.id.vn/hooks/sepay-payment'}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* User Orders (Strictly Scoped to Current Account, Includes Admin Custom Amount Orders) */}
      {currentUser && (
        <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Đơn Hàng Thanh Toán Của Bạn ({visibleOrders.length})
            </h3>
            <span className="text-[11px] text-slate-500">
              Hiển thị riêng lịch sử giao dịch thuộc tài khoản đang đăng nhập
            </span>
          </div>

          {visibleOrders.length === 0 ? (
            <div className="p-5 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 text-center text-xs text-slate-500 dark:text-slate-400">
              {loading
                ? 'Đang đồng bộ danh sách đơn hàng của tài khoản...'
                : 'Tài khoản này chưa có đơn hàng thanh toán SePay nào.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {visibleOrders.map(order => (
                <div
                  key={order.orderCode}
                  className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-slate-900 dark:text-white">{order.orderCode}</span>
                      {order.customAmountConfiguredByAdmin && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 text-[10px] font-bold">
                          Giá cấu hình riêng
                        </span>
                      )}
                    </div>
                    <div className="font-semibold text-slate-700 dark:text-slate-200 truncate">{order.packageName}</div>
                    <div className="font-mono font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                      {formatVnd(order.amountVnd)}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {order.status === 'paid' && order.paidAt
                        ? `Xác nhận lúc ${new Date(order.paidAt).toLocaleString('vi-VN')}${
                            order.sepayReferenceCode ? ` · Mã GD: ${order.sepayReferenceCode}` : ''
                          }`
                        : order.status === 'underpaid'
                        ? `Đã nhận ${formatVnd(order.paidAmountVnd || 0)} / ${formatVnd(order.amountVnd)}`
                        : `Tạo lúc ${new Date(order.createdAt).toLocaleString('vi-VN')}`}
                    </div>
                  </div>

                  <div className="shrink-0 flex flex-col items-end gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        order.status === 'paid'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : order.status === 'underpaid'
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                          : order.status === 'cancelled'
                          ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      }`}
                    >
                      {order.status === 'paid'
                        ? 'Đã thanh toán'
                        : order.status === 'underpaid'
                        ? 'Chuyển thiếu tiền'
                        : order.status === 'cancelled'
                        ? 'Đã hủy'
                        : 'Chờ thanh toán'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {order.status !== 'paid' && order.status !== 'cancelled' && (
                        <button
                          type="button"
                          onClick={() => openOrderQrModal(order)}
                          className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold cursor-pointer"
                        >
                          Mở mã QR thanh toán
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={deletingOrderCode === order.orderCode}
                        onClick={() => setConfirmDeleteOrder(order)}
                        className="px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800/80 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                        title="Xóa đơn hàng này"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Xóa</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SePay VietQR Checkout Modal (Horizontal PC Design) */}
      {activeOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-lg md:max-w-3xl overflow-hidden max-h-[92vh] overflow-y-auto">
            <div className="px-6 py-4 bg-gradient-to-r from-sky-700 to-emerald-800 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <QrCode className="w-5 h-5" />
                <div>
                  <h3 className="font-bold text-base">Thanh Toán SePay VietQR · {activeOrder.orderCode}</h3>
                  <p className="text-xs text-sky-100">{activeOrder.packageName}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveOrder(null)}
                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6 items-start text-xs">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col items-center gap-3">
                {activeOrder.qrUrl || config?.accountNumber ? (
                  <img
                    src={
                      activeOrder.qrUrl ||
                      buildClientSepayQrUrl({
                        bankCode: config?.bankCode || 'MBBank',
                        accountNumber: config?.accountNumber || '',
                        subAccount: config?.subAccount,
                        amountVnd: activeOrder.amountVnd,
                        orderCode: activeOrder.orderCode,
                        qrTemplate: config?.qrTemplate,
                      })
                    }
                    alt={`SePay VietQR ${activeOrder.orderCode}`}
                    referrerPolicy="no-referrer"
                    className="w-60 max-h-[340px] object-contain rounded-2xl shadow-sm bg-white p-2"
                  />
                ) : (
                  <div className="w-56 h-56 rounded-2xl bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-300">
                    Đang tạo mã QR...
                  </div>
                )}
                <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
                  Mở ứng dụng ngân hàng để quét mã VietQR. Trạng thái Verify sẽ tự động kích hoạt ngay khi chuyển khoản thành công.
                </p>
              </div>

              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-2.5">
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Ngân hàng:</span>
                    <span className="font-bold text-slate-900 dark:text-white">{config?.bankName || 'MB Bank'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Số tài khoản:</span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                      {config?.subAccount || config?.accountNumber}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Chủ tài khoản:</span>
                    <span className="font-bold text-slate-900 dark:text-white">{config?.accountHolder}</span>
                  </div>
                  <div className="flex justify-between items-center pt-1 border-t border-slate-200 dark:border-slate-700">
                    <span className="text-slate-500 dark:text-slate-400">Số tiền chính xác:</span>
                    <span className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                      {formatVnd(activeOrder.amountVnd)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500 dark:text-slate-400">Nội dung CK (bắt buộc):</span>
                    <button
                      type="button"
                      onClick={() => void handleCopyCode(activeOrder.orderCode)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-mono font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>{activeOrder.orderCode}</span>
                      {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {/* Single Active Step SePay Transaction Progress */}
                {(() => {
                  const activeStage =
                    activeOrder.status === 'paid'
                      ? {
                          step: 4,
                          badge: 'Bước 4/4 · Hoàn tất',
                          title: 'Kích hoạt Tick Xanh Verified thành công',
                          detail: `Đã xác nhận thanh toán${
                            activeOrder.sepayReferenceCode ? ` · Mã GD ${activeOrder.sepayReferenceCode}` : ''
                          }. Trạng thái Verify đã được mở khóa cho tài khoản.`,
                          tone: 'done' as const,
                        }
                      : activeOrder.status === 'underpaid'
                      ? {
                          step: 2,
                          badge: 'Bước 2/4 · Cần bổ sung',
                          title: 'Chuyển khoản chưa đủ số tiền',
                          detail: `Đã nhận ${formatVnd(activeOrder.paidAmountVnd || 0)}, vui lòng chuyển đủ ${formatVnd(
                            activeOrder.amountVnd
                          )} · Kiểm tra lại sau ${pollCountdown}s`,
                          tone: 'warning' as const,
                        }
                      : checkingPayment || Boolean(lastCheckedAt)
                      ? {
                          step: 3,
                          badge: `Bước 3/4 · Đếm ngược ${pollCountdown}s`,
                          title: checkingPayment
                            ? 'Đang đối soát giao dịch từ SePay...'
                            : 'Đang lắng nghe giao dịch từ SePay',
                          detail: `Tự động kiểm tra mỗi 3 giây${lastCheckedAt ? ` · Lần cuối ${lastCheckedAt}` : ''}`,
                          tone: 'listening' as const,
                        }
                      : {
                          step: 2,
                          badge: `Bước 2/4 · Chờ ${pollCountdown}s`,
                          title: 'Chuyển khoản / Quét mã VietQR',
                          detail: `Quét mã QR hoặc chuyển đúng ${formatVnd(
                            activeOrder.amountVnd
                          )} với nội dung ${activeOrder.orderCode}`,
                          tone: 'active' as const,
                        };

                  return (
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
                  );
                })()}

                {activeOrder.status !== 'paid' && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={checkingPayment || sandboxProcessing}
                      onClick={() => void handleManualVerifyCheck()}
                      className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw className={`w-4 h-4 ${checkingPayment ? 'animate-spin' : ''}`} />
                      <span>
                        {checkingPayment ? 'Đang kiểm tra giao dịch...' : 'Tôi đã chuyển khoản · Kiểm tra ngay'}
                      </span>
                    </button>

                    {isActualAdmin && (
                      <button
                        type="button"
                        disabled={sandboxProcessing || checkingPayment}
                        onClick={() => void handleAdminSandboxSuccess()}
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
      )}
      {/* Delete User Order Confirmation Modal */}
      {confirmDeleteOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-md p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-600" />
                <span>Xóa đơn hàng {confirmDeleteOrder.orderCode}?</span>
              </h3>
              <button
                type="button"
                onClick={() => setConfirmDeleteOrder(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              Bạn có chắc muốn xóa đơn hàng{' '}
              <strong className="font-mono text-slate-900 dark:text-white">{confirmDeleteOrder.orderCode}</strong> (
              {confirmDeleteOrder.packageName} ·{' '}
              <strong className="text-emerald-600">{formatVnd(confirmDeleteOrder.amountVnd)}</strong>) khỏi danh sách đơn hàng của bạn?
            </p>
            {confirmDeleteOrder.status === 'paid' && (
              <p className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300">
                Đơn hàng này đã thanh toán; xóa lịch sử đơn không làm mất trạng thái Verify hiện tại của bạn.
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setConfirmDeleteOrder(null)}
                className="px-4 py-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deletingOrderCode === confirmDeleteOrder.orderCode}
                onClick={() => void handleConfirmDeleteMyOrder()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-60"
              >
                {deletingOrderCode === confirmDeleteOrder.orderCode ? 'Đang xóa...' : 'Xác nhận xóa'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
