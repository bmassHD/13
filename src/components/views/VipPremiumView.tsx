import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  CheckCircle2,
  Lock,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Tag,
  Ticket,
  Trash2,
  Webhook,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import type {
  PaymentOrder,
  SepayPublicConfig,
  SepayVoucherConfig,
  SystemSettings,
  UserClaimedVoucher,
  VipPackageConfig,
  VipStatusInfo,
} from '../../types';
import {
  createVipPaymentOrder,
  deleteAdminPaymentOrder,
  fetchMyPaymentOrders,
  fetchMyVouchers,
  fetchPublicSepayConfig,
  formatVnd,
  pollPaymentOrderStatus,
  runAdminSepaySandboxSuccess,
} from '../../services/sepayService';
import { notifyPaymentSuccessAllChannels } from '../../services/systemNotificationService';
import { VerifiedBlueTick } from '../common/VerifiedBlueTick';
import { VipBankCard } from '../common/VipBankCard';
import { VoucherHubPanel } from '../portal/VoucherHubPanel';
import { SepayCheckoutModal } from '../portal/SepayCheckoutModal';
import { VerifiedMemberPortal } from './VerifiedMemberPortal';

function computeClientVoucherDiscount(
  originalAmountVnd: number,
  voucher: Pick<SepayVoucherConfig, 'discountType' | 'discountValue' | 'maxDiscountVnd' | 'minOrderAmountVnd'>
): { discountVnd: number; finalAmountVnd: number; eligible: boolean } {
  const base = Math.max(0, Math.round(Number(originalAmountVnd) || 0));
  if (voucher.minOrderAmountVnd && base < voucher.minOrderAmountVnd) {
    return { discountVnd: 0, finalAmountVnd: base, eligible: false };
  }
  let rawDiscount = 0;
  if (voucher.discountType === 'percent') {
    rawDiscount = Math.round((base * Math.max(0, Math.min(100, voucher.discountValue))) / 100);
    if (voucher.maxDiscountVnd && voucher.maxDiscountVnd > 0) {
      rawDiscount = Math.min(rawDiscount, voucher.maxDiscountVnd);
    }
  } else {
    rawDiscount = Math.round(Math.max(0, voucher.discountValue));
  }
  const maxAllowedDiscount = Math.max(0, base - 1000);
  const discountVnd = Math.min(rawDiscount, maxAllowedDiscount);
  const finalAmountVnd = Math.max(1000, base - discountVnd);
  return { discountVnd, finalAmountVnd, eligible: true };
}

function isVoucherOpenNowClient(v: SepayVoucherConfig): boolean {
  if (!v.isActive) return false;
  if (v.usageLimit && v.usageLimit > 0 && (v.claimedCount || 0) >= v.usageLimit) return false;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const pick = (t: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === t)?.value || '00';
  const dateVn = `${pick('year')}-${pick('month')}-${pick('day')}`;
  const h = pick('hour') === '24' ? '00' : pick('hour');
  const hhmmVn = `${h}:${pick('minute')}`;
  if (v.validFrom && dateVn < v.validFrom) return false;
  if (v.validTo && dateVn > v.validTo) return false;
  const toMin = (s: string) => {
    const m = s.match(/^(\d{1,2}):(\d{2})$/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
  };
  const nowMin = toMin(hhmmVn);
  const startMin = toMin(v.claimStartTime || '00:00');
  const endMin = toMin(v.claimEndTime || '23:59');
  if (nowMin < 0 || startMin < 0 || endMin < 0) return true;
  if (startMin <= endMin) return nowMin >= startMin && nowMin <= endMin;
  return nowMin >= startMin || nowMin <= endMin;
}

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
  const { currentUser, userProfile, isActualAdmin, sendNotificationEmailByEvent } = useAuth();
  const { showToast } = useToast();

  const [activeSubTab, setActiveSubTab] = useState<'verify' | 'vouchers'>('verify');
  const [config, setConfig] = useState<SepayPublicConfig | null>(settings.sepayConfig || null);
  const [orders, setOrders] = useState<PaymentOrder[]>([]);
  const [availableVouchers, setAvailableVouchers] = useState<SepayVoucherConfig[]>([]);
  const [claimedVouchers, setClaimedVouchers] = useState<UserClaimedVoucher[]>([]);
  const [selectedVoucherCode, setSelectedVoucherCode] = useState<string>('');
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
  const [confirmDeleteOrder, setConfirmDeleteOrder] = useState<PaymentOrder | null>(null);
  const [deletingOrderCode, setDeletingOrderCode] = useState<string | null>(null);

  const activeUidRef = useRef<string>(currentUser?.uid || '');
  activeUidRef.current = currentUser?.uid || '';
  const sentPaymentEmailCodesRef = useRef<Set<string>>(new Set());

  const syncAuthVerifiedState = (nextStatus: VipStatusInfo, ownerUid?: string) => {
    window.dispatchEvent(
      new CustomEvent('tyt-sepay-verified-updated', {
        detail: { ...nextStatus, ...(ownerUid ? { uid: ownerUid } : {}) },
      })
    );
  };

  const notifyPaymentSuccessEmail = (order: PaymentOrder) => {
    if (!order || order.status !== 'paid') return;
    if (sentPaymentEmailCodesRef.current.has(order.orderCode)) return;
    sentPaymentEmailCodesRef.current.add(order.orderCode);
    const fallbackEmail = order.userEmail || currentUser?.email || '';
    const fallbackName =
      order.userName || userProfile?.organizationName || userProfile?.displayName || fallbackEmail || 'Thành viên';
    void sendNotificationEmailByEvent(
      'payment_success',
      {
        uid: order.uid || currentUser?.uid || '',
        userName: fallbackName,
        userEmail: fallbackEmail,
        orderCode: order.orderCode,
        packageName: order.packageName,
        amount: formatVnd(order.amountVnd),
        voucherCode: order.appliedVoucherCode || 'Không áp dụng',
      },
      {
        userEmail: fallbackEmail || undefined,
      }
    ).catch(() => {});
  };

  const notifyPaymentSuccessMultiChannel = (order: PaymentOrder, nextVipStatus?: VipStatusInfo) => {
    notifyPaymentSuccessEmail(order);
    void notifyPaymentSuccessAllChannels({
      orderCode: order.orderCode,
      packageName: order.packageName,
      amountVnd: order.amountVnd,
      uid: order.uid || currentUser?.uid || '',
      userName:
        order.userName ||
        userProfile?.organizationName ||
        userProfile?.displayName ||
        currentUser?.email ||
        'Thành viên',
      referenceCode: order.sepayReferenceCode,
      isVipActivation: Boolean(nextVipStatus?.isVip || order.orderType === 'vip_package'),
    });
  };

  const refreshVouchers = async () => {
    const requestUid = currentUser?.uid || '';
    try {
      const vRes = await fetchMyVouchers();
      if (activeUidRef.current !== requestUid) return;
      setAvailableVouchers(Array.isArray(vRes.vouchers) ? vRes.vouchers : []);
      setClaimedVouchers(Array.isArray(vRes.claimed) ? vRes.claimed : []);
    } catch {
      // non-blocking
    }
  };

  const loadData = async () => {
    const requestUid = currentUser?.uid || '';
    setLoading(true);
    try {
      const [pubCfg, voucherRes] = await Promise.all([
        fetchPublicSepayConfig(),
        fetchMyVouchers().catch(() => null),
      ]);
      if (activeUidRef.current !== requestUid) return;
      setConfig(pubCfg);
      if (voucherRes) {
        setAvailableVouchers(Array.isArray(voucherRes.vouchers) ? voucherRes.vouchers : []);
        setClaimedVouchers(Array.isArray(voucherRes.claimed) ? voucherRes.claimed : []);
      }
      if (requestUid) {
        const res = await fetchMyPaymentOrders(requestUid);
        if (activeUidRef.current !== requestUid) return;
        const ownedOrders = (res.orders || []).filter(o => o.uid === requestUid);
        setOrders(ownedOrders);
        setVipStatus(res.vipStatus);
        syncAuthVerifiedState(res.vipStatus, requestUid);
      } else {
        setOrders([]);
        setClaimedVouchers([]);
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
    setClaimedVouchers([]);
    setSelectedVoucherCode('');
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
          notifyPaymentSuccessMultiChannel(res.order, res.vipStatus);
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
        ...(selectedVoucherCode ? { voucherCode: selectedVoucherCode } : {}),
      });
      if (activeUidRef.current !== requestUid) return;
      setConfig(res.config);
      setSelectedVoucherCode('');
      setLastCheckedAt(null);
      setPollCountdown(3);
      setActiveOrder(res.order);
      setOrders(prev => [res.order, ...prev.filter(o => o.orderCode !== res.order.orderCode)]);
      void refreshVouchers();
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
        notifyPaymentSuccessMultiChannel(res.order, res.vipStatus);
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
      notifyPaymentSuccessMultiChannel(res.order, res.vipStatus);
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

  const handleConfirmDeleteMyOrder = async () => {
    if (!confirmDeleteOrder || !isActualAdmin) return;
    const code = confirmDeleteOrder.orderCode;
    setDeletingOrderCode(code);
    try {
      await deleteAdminPaymentOrder(code);
      setOrders(prev => prev.filter(o => o.orderCode !== code));
      if (activeOrder?.orderCode === code) {
        setActiveOrder(null);
      }
      void refreshVouchers();
      showToast('success', `Đã xóa đơn hàng ${code}`);
      setConfirmDeleteOrder(null);
    } catch (err: any) {
      showToast('error', `Không thể xóa đơn hàng ${code}`, err?.message);
    } finally {
      setDeletingOrderCode(null);
    }
  };

  const unusedClaimedCount = useMemo(
    () => claimedVouchers.filter(c => !c.usedOrderCode).length,
    [claimedVouchers]
  );

  const openClaimableVoucherCount = useMemo(() => {
    const claimedIds = new Set(claimedVouchers.map(c => c.voucherId));
    return availableVouchers.filter(v => !claimedIds.has(v.id) && isVoucherOpenNowClient(v)).length;
  }, [availableVouchers, claimedVouchers]);

  const voucherBadgeCount = unusedClaimedCount + openClaimableVoucherCount;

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
              ? `Mã đối soát: ${vipStatus.vipOrderCode || 'Quản trị viên cấp'} · Hiệu lực ${
                  vipStatus.vipExpiresAt ? new Date(vipStatus.vipExpiresAt).toLocaleDateString('vi-VN') : 'Dài hạn'
                }.`
              : 'Quét VietQR qua SePay để tự động kích hoạt Tick Xanh Verified.'}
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

      {/* Sub-Tab Bar: Gói Xác Minh & Ưu Đãi (Voucher) */}
      <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
        <button
          type="button"
          onClick={() => setActiveSubTab('verify')}
          className={`flex-1 sm:flex-none px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer ${
            activeSubTab === 'verify'
              ? 'bg-sky-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <BadgeCheck className="w-4 h-4" />
          <span>Gói Xác Minh (Verify)</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab('vouchers')}
          className={`flex-1 sm:flex-none px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer ${
            activeSubTab === 'vouchers'
              ? 'bg-amber-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Ticket className="w-4 h-4" />
          <span>Ưu đãi (Voucher)</span>
          {voucherBadgeCount > 0 && (
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${
                activeSubTab === 'vouchers'
                  ? 'bg-white/20 text-white'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
              }`}
            >
              {voucherBadgeCount}
            </span>
          )}
        </button>
      </div>

      {activeSubTab === 'vouchers' ? (
        <VoucherHubPanel
          isLoggedIn={Boolean(currentUser)}
          onOpenAuthModal={onOpenAuthModal}
          appliesFilter="vip_package"
          onClaimSuccess={() => void refreshVouchers()}
          onSelectVoucherForUse={(claim) => {
            setSelectedVoucherCode(claim.code);
            setActiveSubTab('verify');
            showToast('info', `Đã chọn sẵn Voucher ${claim.code}`, 'Nhấn mua gói Verify bên dưới để áp dụng giảm giá ngay.');
          }}
        />
      ) : (
      <>
      {/* Main Verification Purchase & Badge Status Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Verification Tier Card(s) */}
        <div className="lg:col-span-5 space-y-4">
          {activePackages.length === 0 ? (
            <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 text-center">
              Hiện chưa mở đăng ký mua trạng thái Verify trực tuyến. Vui lòng liên hệ Quản trị viên để được tạo đơn hàng thanh toán riêng.
            </div>
          ) : (
            activePackages.map(pkg => {
              const claimedUnused = claimedVouchers.filter(
                c =>
                  !c.usedOrderCode &&
                  (c.appliesTo === 'all' || c.appliesTo === 'vip_package') &&
                  (!c.minOrderAmountVnd || pkg.priceVnd >= c.minOrderAmountVnd)
              );
              const claimedVoucherIds = new Set(claimedVouchers.map(c => c.voucherId));
              const openAutoClaimable = availableVouchers.filter(
                v =>
                  !claimedVoucherIds.has(v.id) &&
                  isVoucherOpenNowClient(v) &&
                  (v.appliesTo === 'all' || v.appliesTo === 'vip_package') &&
                  (!v.minOrderAmountVnd || pkg.priceVnd >= v.minOrderAmountVnd)
              );
              const selectableOptions: Array<{
                code: string;
                label: string;
                discountType: SepayVoucherConfig['discountType'];
                discountValue: number;
                maxDiscountVnd?: number;
                minOrderAmountVnd?: number;
              }> = [
                ...claimedUnused.map(c => ({
                  code: c.code,
                  label: `${c.code} · ${c.name} (${
                    c.discountType === 'percent' ? `-${c.discountValue}%` : `-${formatVnd(c.discountValue)}`
                  }) [Trong kho]`,
                  discountType: c.discountType,
                  discountValue: c.discountValue,
                  maxDiscountVnd: c.maxDiscountVnd,
                  minOrderAmountVnd: c.minOrderAmountVnd,
                })),
                ...openAutoClaimable.map(v => ({
                  code: v.code,
                  label: `${v.code} · ${v.name} (${
                    v.discountType === 'percent' ? `-${v.discountValue}%` : `-${formatVnd(v.discountValue)}`
                  }) [Đang mở nhận]`,
                  discountType: v.discountType,
                  discountValue: v.discountValue,
                  maxDiscountVnd: v.maxDiscountVnd,
                  minOrderAmountVnd: v.minOrderAmountVnd,
                })),
              ];
              const matchedSelected = selectableOptions.find(opt => opt.code === selectedVoucherCode);
              const priceCalc = matchedSelected
                ? computeClientVoucherDiscount(pkg.priceVnd, matchedSelected)
                : { discountVnd: 0, finalAmountVnd: pkg.priceVnd, eligible: true };

              return (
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

                  <div className="flex items-baseline gap-2 pt-1 flex-wrap">
                    {priceCalc.discountVnd > 0 ? (
                      <>
                        <span className="text-3xl font-extrabold text-emerald-700 dark:text-emerald-300 font-mono">
                          {formatVnd(priceCalc.finalAmountVnd)}
                        </span>
                        <span className="text-sm text-slate-400 line-through font-mono">
                          {formatVnd(pkg.priceVnd)}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[11px] font-bold">
                          Giảm {formatVnd(priceCalc.discountVnd)}
                        </span>
                      </>
                    ) : (
                      <span className="text-3xl font-extrabold text-emerald-700 dark:text-emerald-300 font-mono">
                        {formatVnd(pkg.priceVnd)}
                      </span>
                    )}
                    <span className="text-xs text-slate-500">/ {pkg.durationDays} ngày</span>
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs text-slate-700 dark:text-slate-300">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-400">
                      Quyền lợi duy nhất (1)
                    </div>
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                      <span>
                        <strong>Người thật đã xác minh</strong> — Hiển thị Tick Xanh Verified trên toàn hệ thống.
                      </span>
                    </div>
                  </div>

                  {/* Voucher selector for checkout */}
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1">
                        <Ticket className="w-3.5 h-3.5 text-amber-500" />
                        <span>Áp dụng Voucher ưu đãi</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveSubTab('vouchers')}
                        className="text-amber-700 dark:text-amber-400 font-bold hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Săn Voucher</span>
                      </button>
                    </div>
                    <select
                      value={selectedVoucherCode}
                      onChange={e => setSelectedVoucherCode(e.target.value)}
                      disabled={selectableOptions.length === 0 || isAlreadyVerified}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100"
                    >
                      <option value="">
                        {selectableOptions.length > 0
                          ? '-- Không áp dụng Voucher --'
                          : 'Chưa có Voucher khả dụng cho gói này'}
                      </option>
                      {selectableOptions.map(opt => (
                        <option key={opt.code} value={opt.code}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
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
                      ? 'Đã xác minh'
                      : creatingPkgId === pkg.id
                      ? 'Đang tạo đơn SePay...'
                      : matchedSelected
                      ? `Mua Verify qua SePay (${formatVnd(priceCalc.finalAmountVnd)})`
                      : 'Mua trạng thái Verify qua SePay'}
                  </span>
                </button>
              </div>
              );
            })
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

            {/* Simple Digital VIP Membership Card */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-700 dark:text-slate-200">
                  Đã xác minh tài khoản
                </span>
                <span className="text-[11px] text-sky-600 dark:text-sky-400 font-semibold">
                  {vipStatus.isVip ? 'Thẻ chính thức' : 'Bản xem trước'}
                </span>
              </div>
              <VipBankCard
                userDisplayName={displayName}
                orderCode={vipStatus.vipOrderCode}
                uid={currentUser?.uid}
                isVip={Boolean(vipStatus.isVip)}
                vipTier={vipStatus.vipTier || 'Platinum VIP'}
                packageName={vipStatus.vipPackageName || 'Gói Xác Minh Chính Thức'}
                activatedAt={vipStatus.vipActivatedAt}
                expiresAt={vipStatus.vipExpiresAt}
                remainingDaysText={vipStatus.isVip ? 'Dài hạn' : 'Kích hoạt sau thanh toán'}
                previewMode={!vipStatus.isVip}
                showControls={true}
                email={userProfile?.email || currentUser?.email || ''}
                phoneNumber={userProfile?.verifiedPhone || userProfile?.phoneNumber || ''}
                citizenId={userProfile?.citizenId || ''}
                avatarUrl={userProfile?.avatarUrl || currentUser?.photoURL || ''}
                accountLabel={userProfile?.position || userProfile?.department || ''}
                verificationSource={
                  vipStatus.source === 'sepay'
                    ? 'Thanh toán SePay'
                    : vipStatus.isVip
                    ? 'Quản trị viên cấp'
                    : 'Chưa kích hoạt'
                }
                className="max-w-xl mx-auto"
              />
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
                    Chọn Mua Verify qua SePay để tạo đơn thanh toán.
                  </p>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="font-extrabold text-sky-700 dark:text-sky-400">Bước 2 · Quét VietQR</div>
                  <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                    Quét mã QR ngân hàng, giữ nguyên số tiền &amp; nội dung.
                  </p>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="font-extrabold text-emerald-700 dark:text-emerald-400">Bước 3 · Kích hoạt ngay</div>
                  <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                    SePay tự động xác nhận và bật Tick Xanh sau vài giây.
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
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white whitespace-nowrap">
              Đơn Hàng Thanh Toán Của Bạn ({visibleOrders.length})
            </h3>
            <span className="text-[11px] text-slate-500 inline-flex items-center gap-1 whitespace-nowrap truncate">
              <Lock className="w-3 h-3 shrink-0" />
              <span className="truncate">Lịch sử giao dịch được bảo vệ (chỉ Admin xóa)</span>
            </span>
          </div>

          {visibleOrders.length === 0 ? (
            <div className="p-5 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 text-center text-xs text-slate-500 dark:text-slate-400">
              {loading
                ? 'Đang đồng bộ danh sách đơn hàng của tài khoản...'
                : 'Tài khoản này chưa có đơn hàng thanh toán SePay nào.'}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left border-collapse text-xs whitespace-nowrap">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider whitespace-nowrap">
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Mã đơn</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Gói / Dịch vụ</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Số tiền</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Trạng thái</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Thời gian &amp; Mã GD</th>
                    <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleOrders.map(order => (
                    <tr
                      key={order.orderCode}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition whitespace-nowrap"
                    >
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                            {order.orderCode}
                          </span>
                          {order.customAmountConfiguredByAdmin && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 text-[10px] font-bold whitespace-nowrap">
                              Giá cấu hình riêng
                            </span>
                          )}
                          {order.appliedVoucherCode && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold inline-flex items-center gap-1 whitespace-nowrap">
                              <Tag className="w-3 h-3 shrink-0" />
                              <span>{order.appliedVoucherCode}</span>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3.5 font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {order.packageName}
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <div className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
                          <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                            {formatVnd(order.amountVnd)}
                          </span>
                          {order.originalAmountVnd && order.originalAmountVnd > order.amountVnd && (
                            <span className="font-mono text-[11px] text-slate-400 line-through tabular-nums">
                              {formatVnd(order.originalAmountVnd)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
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
                      </td>
                      <td className="py-3 px-3.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {order.status === 'paid' && order.paidAt
                          ? `Xác nhận lúc ${new Date(order.paidAt).toLocaleString('vi-VN')}${
                              order.sepayReferenceCode ? ` · Mã GD: ${order.sepayReferenceCode}` : ''
                            }`
                          : order.status === 'underpaid'
                          ? `Đã nhận ${formatVnd(order.paidAmountVnd || 0)} / ${formatVnd(order.amountVnd)}`
                          : `Tạo lúc ${new Date(order.createdAt).toLocaleString('vi-VN')}`}
                      </td>
                      <td className="py-3 px-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
                          {order.status !== 'paid' && order.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => openOrderQrModal(order)}
                              className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold cursor-pointer whitespace-nowrap"
                            >
                              Mở mã QR thanh toán
                            </button>
                          )}
                          {isActualAdmin && (
                            <button
                              type="button"
                              disabled={deletingOrderCode === order.orderCode}
                              onClick={() => setConfirmDeleteOrder(order)}
                              className="px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800/80 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                              title="Xóa đơn hàng này (Chỉ Quản trị viên)"
                            >
                              <Trash2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Xóa</span>
                            </button>
                          )}
                          {(order.status === 'paid' || order.status === 'cancelled') && !isActualAdmin && (
                            <span className="text-slate-400">—</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      </>
      )}

      {/* SePay Checkout Modal (VietQR + Pre-filled Bank Redirect) */}
      <SepayCheckoutModal
        order={activeOrder}
        config={config}
        isAdmin={isActualAdmin}
        isVerifiedActivation={true}
        checkingPayment={checkingPayment}
        sandboxProcessing={sandboxProcessing}
        pollCountdown={pollCountdown}
        lastCheckedAt={lastCheckedAt}
        onManualCheck={() => void handleManualVerifyCheck()}
        onAdminSandboxSuccess={() => void handleAdminSandboxSuccess()}
        onClose={() => setActiveOrder(null)}
      />

      {/* Delete Order Confirmation Modal (Admin Only) */}
      {isActualAdmin && confirmDeleteOrder && (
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
