import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  FileCheck2,
  HeartPulse,
  LayoutGrid,
  Lock,
  MessageSquare,
  QrCode,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
  Tag,
  Ticket,
  Trash2,
  UserCheck,
  Webhook,
  X,
} from 'lucide-react';
import { onSnapshot, doc, collection, query, where } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import type {
  PaymentOrder,
  SepayPublicConfig,
  SystemSettings,
  UserClaimedVoucher,
  VipPackageConfig,
  VipStatusInfo,
} from '../../types';
import {
  applyVoucherToOrder,
  deleteAdminPaymentOrder,
  fetchMyPaymentOrders,
  fetchMyVouchers,
  fetchPublicSepayConfig,
  formatVnd,
  pollPaymentOrderStatus,
  runAdminSepaySandboxSuccess,
} from '../../services/sepayService';
import { notifyPaymentSuccessAllChannels } from '../../services/systemNotificationService';
import { StationLogo } from '../common/StationLogo';
import { UserAvatar } from '../common/UserAvatar';
import { VerifiedBlueTick } from '../common/VerifiedBlueTick';
import { VipBankCard } from '../common/VipBankCard';
import { VoucherHubPanel } from '../portal/VoucherHubPanel';
import { SepayCheckoutModal } from '../portal/SepayCheckoutModal';

type VerifiedPortalTab =
  | 'overview'
  | 'benefits'
  | 'custom_orders'
  | 'vouchers'
  | 'orders';

interface VerifiedMemberPortalProps {
  settings: SystemSettings;
  onExitToPortal: () => void;
  onNavigate?: (view: string, extraQuery?: string) => void;
  initialConfig?: SepayPublicConfig | null;
  initialOrders?: PaymentOrder[];
  initialVipStatus?: VipStatusInfo;
  standalone?: boolean;
}

export const VerifiedMemberPortal: React.FC<VerifiedMemberPortalProps> = ({
  settings,
  onExitToPortal,
  onNavigate,
  initialConfig = null,
  initialOrders,
  initialVipStatus,
  standalone = true,
}) => {
  const { currentUser, userProfile, isActualAdmin, sendNotificationEmailByEvent } = useAuth();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<VerifiedPortalTab>('overview');
  const [config, setConfig] = useState<SepayPublicConfig | null>(
    initialConfig || settings.sepayConfig || null
  );
  const [orders, setOrders] = useState<PaymentOrder[]>(() =>
    currentUser?.uid && initialOrders ? initialOrders.filter(o => o.uid === currentUser.uid) : []
  );
  const [claimedVouchers, setClaimedVouchers] = useState<UserClaimedVoucher[]>([]);
  const [vipStatus, setVipStatus] = useState<VipStatusInfo>(() => ({
    isVip: Boolean(initialVipStatus?.isVip ?? userProfile?.isVip),
    vipTier: initialVipStatus?.vipTier || userProfile?.vipTier,
    vipPackageName: initialVipStatus?.vipPackageName || userProfile?.vipPackageName,
    vipActivatedAt: initialVipStatus?.vipActivatedAt || userProfile?.vipActivatedAt,
    vipExpiresAt: initialVipStatus?.vipExpiresAt || userProfile?.vipExpiresAt,
    vipOrderCode: initialVipStatus?.vipOrderCode || userProfile?.vipOrderCode,
    source: initialVipStatus?.source || (userProfile?.isVip ? 'admin' : 'none'),
  }));
  const [loading, setLoading] = useState(!initialOrders);
  const [copiedCredential, setCopiedCredential] = useState(false);
  const [confirmDeleteOrder, setConfirmDeleteOrder] = useState<PaymentOrder | null>(null);
  const [deletingOrderCode, setDeletingOrderCode] = useState<string | null>(null);
  const [activeOrder, setActiveOrder] = useState<PaymentOrder | null>(null);
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [sandboxProcessing, setSandboxProcessing] = useState(false);
  const [pollCountdown, setPollCountdown] = useState(3);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [selectedVoucherByOrder, setSelectedVoucherByOrder] = useState<Record<string, string>>({});
  const [applyingVoucherOrderCode, setApplyingVoucherOrderCode] = useState<string | null>(null);

  const activeUidRef = useRef<string>(currentUser?.uid || '');
  activeUidRef.current = currentUser?.uid || '';
  const sentPaymentEmailCodesRef = useRef<Set<string>>(new Set());

  const notifyPaymentSuccessEmail = (order: PaymentOrder) => {
    if (!order || order.status !== 'paid') return;
    if (sentPaymentEmailCodesRef.current.has(order.orderCode)) return;
    sentPaymentEmailCodesRef.current.add(order.orderCode);
    const fallbackEmail = order.userEmail || currentUser?.email || '';
    const fallbackName =
      order.userName ||
      userProfile?.organizationName ||
      userProfile?.displayName ||
      currentUser?.displayName ||
      fallbackEmail ||
      'Thành viên Verified';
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
        currentUser?.displayName ||
        currentUser?.email ||
        'Thành viên Verified',
      referenceCode: order.sepayReferenceCode,
      isVipActivation: Boolean(nextVipStatus?.isVip || order.orderType === 'vip_package'),
    });
  };

  const loadVouchers = async () => {
    const requestUid = currentUser?.uid || '';
    if (!requestUid) {
      setClaimedVouchers([]);
      return;
    }
    try {
      const vRes = await fetchMyVouchers();
      if (activeUidRef.current !== requestUid) return;
      setClaimedVouchers(Array.isArray(vRes.claimed) ? vRes.claimed : []);
    } catch {
      // non-blocking
    }
  };

  const loadVerifiedData = async () => {
    const requestUid = currentUser?.uid || '';
    setLoading(true);
    try {
      const [pubCfg, vRes] = await Promise.all([
        fetchPublicSepayConfig(),
        requestUid ? fetchMyVouchers().catch(() => null) : Promise.resolve(null),
      ]);
      if (activeUidRef.current !== requestUid) return;
      setConfig(pubCfg);
      if (vRes) {
        setClaimedVouchers(Array.isArray(vRes.claimed) ? vRes.claimed : []);
      }
      if (requestUid) {
        const res = await fetchMyPaymentOrders(requestUid);
        if (activeUidRef.current !== requestUid) return;
        setOrders((res.orders || []).filter(o => o.uid === requestUid));
        if (res.vipStatus) {
          setVipStatus(res.vipStatus);
          window.dispatchEvent(
            new CustomEvent('tyt-sepay-verified-updated', {
              detail: { ...res.vipStatus, uid: requestUid },
            })
          );
        }
      } else {
        setOrders([]);
        setClaimedVouchers([]);
      }
    } catch (err: any) {
      if (activeUidRef.current === requestUid) {
        showToast('error', 'Không thể đồng bộ dữ liệu Verified', err?.message);
      }
    } finally {
      if (activeUidRef.current === requestUid) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    setOrders(
      currentUser?.uid && initialOrders ? initialOrders.filter(o => o.uid === currentUser.uid) : []
    );
    setClaimedVouchers([]);
    setConfirmDeleteOrder(null);
    setActiveOrder(null);
    setLastCheckedAt(null);
    setPollCountdown(3);
    setCheckingPayment(false);
    setSandboxProcessing(false);
    setSelectedVoucherByOrder({});
    void loadVerifiedData();
  }, [currentUser?.uid]);

  // Real-time synchronization from Firebase for user profile & payment orders
  useEffect(() => {
    const requestUid = currentUser?.uid || '';
    if (!requestUid) return;

    const userDocRef = doc(db, 'users', requestUid);
    const unsubUser = onSnapshot(userDocRef, (docSnap) => {
      if (!docSnap.exists()) return;
      const data = docSnap.data();
      const nextVip = Boolean(data.isVip);
      if (
        nextVip !== vipStatus.isVip ||
        data.vipOrderCode !== vipStatus.vipOrderCode ||
        data.vipExpiresAt !== vipStatus.vipExpiresAt
      ) {
        const updatedStatus: VipStatusInfo = {
          isVip: nextVip,
          vipTier: data.vipTier,
          vipPackageName: data.vipPackageName,
          vipActivatedAt: data.vipActivatedAt,
          vipExpiresAt: data.vipExpiresAt,
          vipOrderCode: data.vipOrderCode,
          source: nextVip ? 'admin' : 'none',
        };
        setVipStatus(updatedStatus);
        window.dispatchEvent(
          new CustomEvent('tyt-sepay-verified-updated', {
            detail: { ...updatedStatus, uid: requestUid },
          })
        );
      }
    }, () => {});

    const ordersQuery = query(collection(db, 'paymentOrders'), where('uid', '==', requestUid));
    const unsubOrders = onSnapshot(ordersQuery, (snapshot) => {
      const fetchedOrders = snapshot.docs.map(d => d.data() as PaymentOrder);
      fetchedOrders.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      setOrders(fetchedOrders);
    }, () => {});

    return () => {
      unsubUser();
      unsubOrders();
    };
  }, [currentUser?.uid]);

  // Live 3-second polling + 1-second countdown while SePay VietQR modal is open on an unpaid order
  useEffect(() => {
    if (!activeOrder || activeOrder.status === 'paid' || activeOrder.status === 'cancelled' || !currentUser?.uid) {
      return;
    }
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
        setLastCheckedAt(new Date().toLocaleTimeString('vi-VN'));
        setPollCountdown(3);
        setOrders(prev => {
          const exists = prev.some(o => o.orderCode === res.order.orderCode);
          return exists
            ? prev.map(o => (o.orderCode === res.order.orderCode ? res.order : o))
            : [res.order, ...prev];
        });
        if (res.vipStatus) {
          setVipStatus(res.vipStatus);
          window.dispatchEvent(
            new CustomEvent('tyt-sepay-verified-updated', {
              detail: { ...res.vipStatus, uid: pollUid },
            })
          );
        }
        if (res.order.status === 'paid') {
          notifyPaymentSuccessMultiChannel(res.order, res.vipStatus);
          showToast(
            'success',
            'Thanh toán SePay thành công!',
            `Đơn ${res.order.orderCode} đã được xác nhận thanh toán.`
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

  useEffect(() => {
    if (userProfile?.isVip) {
      setVipStatus(prev => ({
        ...prev,
        isVip: true,
        vipTier: prev.vipTier || userProfile.vipTier,
        vipPackageName: prev.vipPackageName || userProfile.vipPackageName,
        vipActivatedAt: prev.vipActivatedAt || userProfile.vipActivatedAt,
        vipExpiresAt: prev.vipExpiresAt || userProfile.vipExpiresAt,
        vipOrderCode: prev.vipOrderCode || userProfile.vipOrderCode,
      }));
    }
  }, [
    userProfile?.isVip,
    userProfile?.vipTier,
    userProfile?.vipPackageName,
    userProfile?.vipActivatedAt,
    userProfile?.vipExpiresAt,
    userProfile?.vipOrderCode,
  ]);

  const matchedPackage = useMemo<VipPackageConfig | null>(() => {
    const packages = config?.packages || [];
    if (packages.length === 0) return null;
    if (vipStatus.vipTier) {
      const byTier = packages.find(p => p.id === vipStatus.vipTier);
      if (byTier) return byTier;
    }
    if (vipStatus.vipPackageName) {
      const targetName = vipStatus.vipPackageName.trim().toLowerCase();
      const byName = packages.find(p => p.name.trim().toLowerCase() === targetName);
      if (byName) return byName;
    }
    const paidOrder = orders.find(o => o.status === 'paid' && o.orderType === 'vip_package');
    if (paidOrder) {
      const byOrderPkg = packages.find(p => p.id === paidOrder.packageId);
      if (byOrderPkg) return byOrderPkg;
    }
    return packages.find(p => p.isActive) || packages[0] || null;
  }, [config?.packages, vipStatus.vipTier, vipStatus.vipPackageName, orders]);

  const paidOrders = useMemo(
    () => orders.filter(o => o.status === 'paid'),
    [orders]
  );

  const latestPaidOrder = paidOrders[0] || null;

  const displayName =
    userProfile?.organizationName ||
    userProfile?.displayName ||
    currentUser?.displayName ||
    currentUser?.email ||
    'Thành viên Verified';

  const stationTitle =
    settings.stationName && !settings.stationName.includes('Chưa cấu hình')
      ? settings.stationName
      : 'Trạm Y Tế Số';

  const remainingDaysText = useMemo(() => {
    if (!vipStatus.vipExpiresAt) return 'Không giới hạn';
    const diffMs = new Date(vipStatus.vipExpiresAt).getTime() - Date.now();
    if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Đang hiệu lực';
    const days = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
    return `Còn ${days} ngày`;
  }, [vipStatus.vipExpiresAt]);

  const handleNavigateTarget = (view: string, extraQuery?: string) => {
    if (onNavigate) {
      onNavigate(view, extraQuery);
    } else {
      onExitToPortal();
    }
  };

  const handleCopyCredential = async () => {
    const lines = [
      `CHỨNG NHẬN TÀI KHOẢN VERIFIED - ${stationTitle}`,
      `Chủ sở hữu: ${displayName}`,
      `Email/ID: ${currentUser?.email || currentUser?.uid || '—'}`,
      `Gói xác minh: ${vipStatus.vipPackageName || matchedPackage?.name || 'Xác Minh Chính Thức (Verified)'}`,
      `Mã đối soát: ${vipStatus.vipOrderCode || latestPaidOrder?.orderCode || 'Quản trị viên cấp'}`,
      `Ngày kích hoạt: ${
        vipStatus.vipActivatedAt
          ? new Date(vipStatus.vipActivatedAt).toLocaleString('vi-VN')
          : '—'
      }`,
      `Hiệu lực đến: ${
        vipStatus.vipExpiresAt
          ? new Date(vipStatus.vipExpiresAt).toLocaleDateString('vi-VN')
          : 'Dài hạn'
      }`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedCredential(true);
      window.setTimeout(() => setCopiedCredential(false), 2000);
      showToast('success', 'Đã sao chép thông tin chứng nhận Verified');
    } catch {
      showToast('error', 'Không thể sao chép vào khay nhớ tạm');
    }
  };

  const isAdminCustomOrder = (order: PaymentOrder) =>
    Boolean(order.customAmountConfiguredByAdmin || order.orderType === 'custom_order');

  const adminCustomOrders = useMemo(
    () => orders.filter(isAdminCustomOrder),
    [orders]
  );

  const unpaidCustomOrders = useMemo(
    () => adminCustomOrders.filter(o => o.status !== 'paid' && o.status !== 'cancelled'),
    [adminCustomOrders]
  );

  const unusedClaimedVouchers = useMemo(
    () => claimedVouchers.filter(c => !c.usedOrderCode),
    [claimedVouchers]
  );

  const getEligibleVouchersForOrder = (order: PaymentOrder): UserClaimedVoucher[] => {
    const isCustom = isAdminCustomOrder(order);
    const baseAmount = order.originalAmountVnd || order.amountVnd;
    return unusedClaimedVouchers.filter(c => {
      const scopeOk =
        c.appliesTo === 'all' || (isCustom ? c.appliesTo === 'custom_order' : c.appliesTo === 'vip_package');
      if (!scopeOk) return false;
      if (c.minOrderAmountVnd && baseAmount < c.minOrderAmountVnd) return false;
      return true;
    });
  };

  const openOrderQrModal = (order: PaymentOrder) => {
    setLastCheckedAt(null);
    setPollCountdown(3);
    setActiveOrder(order);
  };

  const handleApplyVoucherToOrder = async (orderCode: string, voucherCode: string) => {
    const codeToApply = String(voucherCode || '').trim().toUpperCase();
    if (!codeToApply) {
      showToast('warning', 'Vui lòng chọn một Voucher để áp dụng');
      return;
    }
    setApplyingVoucherOrderCode(orderCode);
    try {
      const res = await applyVoucherToOrder({ orderCode, voucherCode: codeToApply });
      setOrders(prev => prev.map(o => (o.orderCode === res.order.orderCode ? res.order : o)));
      if (activeOrder?.orderCode === res.order.orderCode) {
        setActiveOrder(res.order);
      }
      setClaimedVouchers(Array.isArray(res.claimed) ? res.claimed : claimedVouchers);
      setSelectedVoucherByOrder(prev => {
        const next = { ...prev };
        delete next[orderCode];
        return next;
      });
      showToast(
        'success',
        `Đã áp dụng Voucher ${codeToApply}`,
        `Số tiền mới cần thanh toán: ${formatVnd(res.order.amountVnd)}`
      );
    } catch (err: any) {
      showToast('error', `Không thể áp dụng Voucher ${codeToApply}`, err?.message);
    } finally {
      setApplyingVoucherOrderCode(null);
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
      setLastCheckedAt(new Date().toLocaleTimeString('vi-VN'));
      setPollCountdown(3);
      setOrders(prev => {
        const exists = prev.some(o => o.orderCode === res.order.orderCode);
        return exists
          ? prev.map(o => (o.orderCode === res.order.orderCode ? res.order : o))
          : [res.order, ...prev];
      });
      if (res.vipStatus) {
        setVipStatus(res.vipStatus);
        window.dispatchEvent(
          new CustomEvent('tyt-sepay-verified-updated', {
            detail: { ...res.vipStatus, uid: requestUid },
          })
        );
      }
      if (res.order.status === 'paid') {
        notifyPaymentSuccessMultiChannel(res.order, res.vipStatus);
        showToast(
          'success',
          'Đã nhận thanh toán qua SePay!',
          `Đơn hàng ${res.order.orderCode} đã được xác nhận hoàn tất.`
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
      setOrders(prev => prev.map(o => (o.orderCode === res.order.orderCode ? res.order : o)));
      if (res.vipStatus) {
        setVipStatus(res.vipStatus);
        window.dispatchEvent(
          new CustomEvent('tyt-sepay-verified-updated', {
            detail: { ...res.vipStatus, uid: requestUid },
          })
        );
      }
      notifyPaymentSuccessMultiChannel(res.order, res.vipStatus);
      showToast(
        'success',
        'Sandbox thành công (Admin) lấy lại trạng thái!',
        `Đơn ${res.order.orderCode} đã chuyển sang Hoàn tất.`
      );
    } catch (err: any) {
      showToast('error', 'Chạy Sandbox thành công thất bại', err?.message);
    } finally {
      setSandboxProcessing(false);
    }
  };

  const handleConfirmDeleteOrder = async () => {
    if (!confirmDeleteOrder || !isActualAdmin) return;
    const code = confirmDeleteOrder.orderCode;
    setDeletingOrderCode(code);
    try {
      await deleteAdminPaymentOrder(code);
      setOrders(prev => prev.filter(o => o.orderCode !== code));
      if (activeOrder?.orderCode === code) {
        setActiveOrder(null);
      }
      void loadVouchers();
      showToast('success', `Đã xóa lịch sử đơn ${code}`);
      setConfirmDeleteOrder(null);
    } catch (err: any) {
      showToast('error', `Không thể xóa đơn ${code}`, err?.message);
    } finally {
      setDeletingOrderCode(null);
    }
  };

  const singlePrivilege = {
    id: 'real_person_verified',
    title: 'Chứng minh là người thật đã được xác minh',
    description:
      'Hiển thị huy hiệu Tick Xanh Verified công khai cạnh tên tài khoản trên toàn hệ thống.',
    metric: vipStatus.vipOrderCode ? `Mã ${vipStatus.vipOrderCode}` : 'Quyền lợi duy nhất',
    icon: BadgeCheck,
    actionLabel: 'Xem trên Hồ sơ',
    onAction: () => handleNavigateTarget('account'),
  };

  const totalBenefitsCount = 1;

  const navItems: Array<{
    id: VerifiedPortalTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'overview', label: 'Chứng thư Verified', icon: FileCheck2 },
    { id: 'benefits', label: 'Quyền lợi (1)', icon: BadgeCheck, count: totalBenefitsCount },
    {
      id: 'custom_orders',
      label: 'Đơn hàng Admin',
      icon: Tag,
      count: unpaidCustomOrders.length > 0 ? unpaidCustomOrders.length : adminCustomOrders.length,
    },
    {
      id: 'vouchers',
      label: 'Ưu đãi (Voucher)',
      icon: Ticket,
      count: unusedClaimedVouchers.length,
    },
    { id: 'orders', label: 'Đối soát SePay', icon: Receipt, count: orders.length },
  ];

  return (
    <div
      className={
        standalone
          ? 'min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col'
          : 'max-w-6xl mx-auto space-y-6 animate-in fade-in'
      }
    >
      {/* Dedicated Top Bar */}
      <header
        className={
          standalone
            ? 'sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800'
            : 'rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
        }
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 sm:py-0 sm:h-16 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
          {/* Header Row 1: Brand & Verified Title */}
          <div className="flex items-center gap-3 min-w-0">
            <StationLogo size={36} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm sm:text-base font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                  Không Gian Thành Viên Verified
                </span>
                <VerifiedBlueTick size="sm" />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {stationTitle} · Tài khoản đã xác minh
              </p>
            </div>
          </div>

          {/* Header Row 2 on mobile (dời xuống dưới): Action buttons */}
          <div className="flex items-center justify-between sm:justify-end gap-2 pt-2 sm:pt-0 border-t border-slate-100 dark:border-slate-800/80 sm:border-t-0 shrink-0 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => void loadVerifiedData()}
              disabled={loading}
              className="flex-1 sm:flex-none h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 transition"
              title="Đồng bộ trạng thái từ máy chủ"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Đồng bộ</span>
            </button>
            <button
              type="button"
              onClick={() => handleNavigateTarget('account')}
              className="flex-1 sm:flex-none h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition"
              title="Xem hồ sơ định danh"
            >
              <UserCheck className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>Hồ sơ</span>
            </button>
            <button
              type="button"
              onClick={onExitToPortal}
              className="flex-1 sm:flex-none h-9 px-3.5 rounded-xl bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition"
              title="Quay lại Cổng thông tin Trạm Y Tế Số"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Về Cổng thông tin</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Dedicated Workspace */}
      <div className={standalone ? 'flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6' : 'w-full'}>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Workspace Sidebar */}
          <aside className="lg:col-span-4 xl:col-span-3 space-y-4">
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center gap-3">
                <UserAvatar
                  name={displayName}
                  src={userProfile?.avatarUrl || userProfile?.zaloAvatarUrl || currentUser?.photoURL}
                  size={44}
                  rounded="2xl"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                      {displayName}
                    </span>
                    <VerifiedBlueTick size="sm" />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {currentUser?.email || 'Thành viên đã xác minh'}
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Trạng thái</span>
                  <span className="font-bold text-sky-700 dark:text-sky-400">
                    {vipStatus.isVip || userProfile?.isVip ? 'Đã xác minh' : 'Bản xem trước'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Thời hạn</span>
                  <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                    {remainingDaysText}
                  </span>
                </div>
              </div>

              {vipStatus.isVip || userProfile?.isVip ? (
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  className="w-full py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-not-allowed opacity-85"
                  title="Tài khoản đã sở hữu trạng thái Verify"
                >
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Đã xác minh</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate?.('vip_premium')}
                  className="w-full py-2.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
                >
                  <BadgeCheck className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Kích hoạt Verify ngay</span>
                </button>
              )}
            </div>

            {/* Navigation Menu */}
            <nav
              aria-label="Điều hướng Không gian Verified"
              className="p-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-2 lg:grid-cols-1 gap-1"
            >
              {navItems.map(item => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between gap-2 transition cursor-pointer ${
                      active
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {typeof item.count === 'number' && (
                      <span
                        className={`text-[11px] font-mono tabular-nums shrink-0 ${
                          active ? 'text-sky-100' : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Right Main Content Viewport */}
          <main className="lg:col-span-8 xl:col-span-9 space-y-5">
            {activeTab === 'overview' && (
              <>
                {/* Digital VIP Membership Card */}
                <VipBankCard
                  userDisplayName={displayName}
                  orderCode={vipStatus.vipOrderCode || latestPaidOrder?.orderCode}
                  uid={currentUser?.uid}
                  isVip={Boolean(vipStatus.isVip || userProfile?.isVip)}
                  vipTier={vipStatus.vipTier || 'Platinum VIP'}
                  packageName={vipStatus.vipPackageName || matchedPackage?.name || 'Gói Xác Minh Chính Thức'}
                  activatedAt={vipStatus.vipActivatedAt || latestPaidOrder?.paidAt}
                  expiresAt={vipStatus.vipExpiresAt}
                  remainingDaysText={remainingDaysText}
                  previewMode={!vipStatus.isVip && !userProfile?.isVip}
                  showControls={true}
                  email={userProfile?.email || currentUser?.email || ''}
                  phoneNumber={userProfile?.verifiedPhone || userProfile?.phoneNumber || ''}
                  citizenId={userProfile?.citizenId || ''}
                  avatarUrl={userProfile?.avatarUrl || currentUser?.photoURL || ''}
                  accountLabel={userProfile?.position || userProfile?.department || ''}
                  verificationSource={
                    vipStatus.source === 'sepay' || latestPaidOrder ? 'Thanh toán SePay' : 'Phê duyệt Quản trị viên'
                  }
                  className="mb-2"
                />

                {/* Official Credential Card */}
                <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <div className="p-6 bg-gradient-to-r from-sky-700 via-blue-800 to-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="text-xs font-semibold text-sky-200 flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 shrink-0" />
                        <span>Chứng thư Định danh Điện tử</span>
                      </div>
                      <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight flex items-center gap-2 flex-wrap">
                        <span>{displayName}</span>
                        <VerifiedBlueTick size="md" />
                      </h1>
                      <p className="text-xs text-sky-100/90">
                        {vipStatus.vipPackageName ||
                          matchedPackage?.name ||
                          'Đã xác minh'}
                        {vipStatus.vipOrderCode ? ` · Mã đối soát ${vipStatus.vipOrderCode}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleCopyCredential()}
                        className="h-9 px-3.5 rounded-xl bg-white text-slate-900 hover:bg-sky-50 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition"
                      >
                        {copiedCredential ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {copiedCredential ? 'Đã sao chép' : 'Sao chép chứng thực'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('benefits')}
                        className="h-9 px-3.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition"
                      >
                        <span>Xem quyền lợi ({totalBenefitsCount})</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Structured Credential Data Grid */}
                  <div className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 border-b border-slate-200 dark:border-slate-800 text-xs">
                    <div className="space-y-1">
                      <div className="text-slate-500 dark:text-slate-400">Mã đối soát SePay</div>
                      <div className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                        {vipStatus.vipOrderCode || latestPaidOrder?.orderCode || 'Quản trị viên cấp'}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="text-slate-500 dark:text-slate-400">Ngày kích hoạt</div>
                      <div className="font-semibold text-slate-900 dark:text-white tabular-nums">
                        {vipStatus.vipActivatedAt
                          ? new Date(vipStatus.vipActivatedAt).toLocaleString('vi-VN')
                          : latestPaidOrder?.paidAt
                          ? new Date(latestPaidOrder.paidAt).toLocaleString('vi-VN')
                          : 'Đã kích hoạt'}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="text-slate-500 dark:text-slate-400">Hiệu lực đến</div>
                      <div className="font-semibold text-slate-900 dark:text-white tabular-nums flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                        <span>
                          {vipStatus.vipExpiresAt
                            ? new Date(vipStatus.vipExpiresAt).toLocaleDateString('vi-VN')
                            : 'Dài hạn'}
                        </span>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="text-slate-500 dark:text-slate-400">Nguồn xác thực</div>
                      <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {vipStatus.source === 'sepay' || latestPaidOrder
                          ? 'SePay'
                          : 'Phê duyệt Quản trị viên'}
                      </div>
                    </div>
                  </div>

                  {/* Explicit Repurchase Disabled Notice */}
                  <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="flex items-start sm:items-center gap-2.5 text-slate-600 dark:text-slate-300">
                      <Lock className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5 sm:mt-0" />
                      <span>
                        Tài khoản đã hoàn tất xác minh.
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="h-9 px-3.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-bold inline-flex items-center justify-center gap-1.5 cursor-not-allowed whitespace-nowrap shrink-0"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Đã xác minh</span>
                    </button>
                  </div>
                </section>

                {/* Admin Custom-Amount Orders Highlight Card on Overview */}
                {adminCustomOrders.length > 0 && (
                  <section
                    className={`p-6 rounded-2xl border space-y-4 ${
                      unpaidCustomOrders.length > 0
                        ? 'bg-gradient-to-br from-amber-50/90 via-white to-sky-50/70 dark:from-amber-950/25 dark:via-slate-900 dark:to-sky-950/20 border-amber-300 dark:border-amber-700/80'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <Tag className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                            Đơn hàng thanh toán riêng từ Quản trị viên ({adminCustomOrders.length})
                          </h2>
                          {unpaidCustomOrders.length > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-extrabold tabular-nums">
                              {unpaidCustomOrders.length} chờ thanh toán
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Đơn hàng do Admin tạo riêng cho bạn. Áp dụng Voucher và quét VietQR để thanh toán.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('custom_orders')}
                        className="text-xs font-bold text-sky-700 dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <span>Xem tất cả đơn Admin</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90">
                      <table className="w-full text-left border-collapse text-xs whitespace-nowrap">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider whitespace-nowrap">
                            <th className="py-2.5 px-3.5">Mã đơn</th>
                            <th className="py-2.5 px-3.5">Gói / Dịch vụ</th>
                            <th className="py-2.5 px-3.5">Ghi chú</th>
                            <th className="py-2.5 px-3.5">Số tiền</th>
                            <th className="py-2.5 px-3.5">Trạng thái</th>
                            <th className="py-2.5 px-3.5 text-right">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {[...unpaidCustomOrders, ...adminCustomOrders.filter(o => o.status === 'paid' || o.status === 'cancelled')]
                            .slice(0, 3)
                            .map(ord => (
                              <tr key={ord.orderCode} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 whitespace-nowrap">
                                <td className="py-3 px-3.5 whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                    <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                                      {ord.orderCode}
                                    </span>
                                    {ord.appliedVoucherCode && (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold whitespace-nowrap">
                                        {ord.appliedVoucherCode}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-3 px-3.5 font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                                  {ord.packageName}
                                </td>
                                <td className="py-3 px-3.5 text-[11px] text-slate-500 dark:text-slate-400 max-w-[220px] truncate whitespace-nowrap">
                                  {ord.adminNote || ord.description || '—'}
                                </td>
                                <td className="py-3 px-3.5 whitespace-nowrap">
                                  <div className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
                                    <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                                      {formatVnd(ord.amountVnd)}
                                    </span>
                                    {ord.originalAmountVnd && ord.originalAmountVnd > ord.amountVnd && (
                                      <span className="text-[11px] text-slate-400 line-through font-mono tabular-nums">
                                        {formatVnd(ord.originalAmountVnd)}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-3 px-3.5 whitespace-nowrap">
                                  <span
                                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
                                      ord.status === 'paid'
                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                        : ord.status === 'underpaid'
                                        ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                        : ord.status === 'cancelled'
                                        ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                    }`}
                                  >
                                    {ord.status === 'paid'
                                      ? 'Đã thanh toán'
                                      : ord.status === 'underpaid'
                                      ? 'Chuyển thiếu tiền'
                                      : ord.status === 'cancelled'
                                      ? 'Đã hủy'
                                      : 'Chờ thanh toán'}
                                  </span>
                                </td>
                                <td className="py-3 px-3.5 text-right whitespace-nowrap">
                                  {ord.status !== 'paid' && ord.status !== 'cancelled' ? (
                                    <button
                                      type="button"
                                      onClick={() => openOrderQrModal(ord)}
                                      className="h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                                    >
                                      <QrCode className="w-3.5 h-3.5 shrink-0" />
                                      <span>Mở thanh toán VietQR</span>
                                    </button>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}

                {/* Preview of Single Verified Benefit */}
                <section className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                        Quyền lợi Verified duy nhất (1 quyền lợi)
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Quyền lợi chính thức áp dụng cho tài khoản đã xác minh trên {stationTitle}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('benefits')}
                      className="text-xs font-bold text-sky-700 dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <span>Chi tiết quyền lợi</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="p-4 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-sky-600 text-white flex items-center justify-center shrink-0">
                        <BadgeCheck className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                          <span>{singlePrivilege.title}</span>
                          <VerifiedBlueTick size="sm" />
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                          {singlePrivilege.description}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={singlePrivilege.onAction}
                      className="h-9 px-3.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center transition"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>{singlePrivilege.actionLabel}</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </section>
              </>
            )}

            {activeTab === 'benefits' && (
              <section className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                      <span>Quyền Lợi Thành Viên Verified</span>
                      <VerifiedBlueTick size="sm" />
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Xác nhận bạn là người thật đã xác minh trên toàn hệ thống.
                    </p>
                  </div>
                  <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0">
                    Đang áp dụng 1 quyền lợi duy nhất
                  </div>
                </div>

                <div className="p-5 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-xl bg-sky-600 text-white flex items-center justify-center shrink-0">
                        <BadgeCheck className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-extrabold text-slate-900 dark:text-white">
                            1. {singlePrivilege.title}
                          </span>
                          <VerifiedBlueTick size="sm" />
                          <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-400 tabular-nums">
                            · {singlePrivilege.metric}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {singlePrivilege.description}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-sky-200/80 dark:border-sky-800/80 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={singlePrivilege.onAction}
                      className="h-9 px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>{singlePrivilege.actionLabel}</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyCredential()}
                      className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Sao chép chứng thực</span>
                    </button>
                  </div>
                </div>
              </section>
            )}

            {activeTab === 'custom_orders' && (
              <section className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                      <Tag className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                      <span>Đơn Hàng Cấu Hình Số Tiền Riêng ({adminCustomOrders.length})</span>
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Đơn hàng do Quản trị viên tạo riêng cho tài khoản của bạn.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('vouchers')}
                    className="h-9 px-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Ticket className="w-3.5 h-3.5" />
                    <span>Kho Voucher ({unusedClaimedVouchers.length})</span>
                  </button>
                </div>

                {adminCustomOrders.length === 0 ? (
                  <div className="p-8 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-2">
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                      Chưa có đơn hàng riêng từ Quản trị viên
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                      Đơn thanh toán riêng do Admin tạo sẽ hiển thị tại đây.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left border-collapse text-xs whitespace-nowrap">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider whitespace-nowrap">
                          <th className="py-2.5 px-3.5">Mã đơn</th>
                          <th className="py-2.5 px-3.5">Gói / Dịch vụ</th>
                          <th className="py-2.5 px-3.5">Ghi chú</th>
                          <th className="py-2.5 px-3.5">Số tiền</th>
                          <th className="py-2.5 px-3.5">Trạng thái</th>
                          <th className="py-2.5 px-3.5">Voucher</th>
                          <th className="py-2.5 px-3.5">Thời gian &amp; Mã GD</th>
                          <th className="py-2.5 px-3.5 text-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {adminCustomOrders.map(order => {
                          const eligibleVouchers = getEligibleVouchersForOrder(order);
                          const chosenCode = selectedVoucherByOrder[order.orderCode] || '';
                          return (
                            <tr
                              key={order.orderCode}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 whitespace-nowrap"
                            >
                              <td className="py-3 px-3.5 whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                  <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                                    {order.orderCode}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 text-[10px] font-bold whitespace-nowrap">
                                    Giá cấu hình riêng
                                  </span>
                                </div>
                              </td>
                              <td className="py-3 px-3.5 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                {order.packageName}
                              </td>
                              <td className="py-3 px-3.5 text-[11px] text-slate-600 dark:text-slate-300 max-w-[220px] truncate whitespace-nowrap">
                                {order.adminNote || order.description || '—'}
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
                              <td className="py-3 px-3.5 whitespace-nowrap">
                                {order.appliedVoucherCode ? (
                                  <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold whitespace-nowrap">
                                    {order.appliedVoucherCode} (-{formatVnd(order.discountVnd || 0)})
                                  </span>
                                ) : order.status === 'pending' && eligibleVouchers.length > 0 ? (
                                  <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                    <select
                                      value={chosenCode}
                                      onChange={e =>
                                        setSelectedVoucherByOrder(prev => ({
                                          ...prev,
                                          [order.orderCode]: e.target.value,
                                        }))
                                      }
                                      className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] text-slate-800 dark:text-slate-100 max-w-[180px]"
                                    >
                                      <option value="">-- Chọn Voucher --</option>
                                      {eligibleVouchers.map(v => (
                                        <option key={v.id} value={v.code}>
                                          {v.code} ({v.discountType === 'percent' ? `-${v.discountValue}%` : `-${formatVnd(v.discountValue)}`})
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      disabled={!chosenCode || applyingVoucherOrderCode === order.orderCode}
                                      onClick={() => void handleApplyVoucherToOrder(order.orderCode, chosenCode)}
                                      className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                    >
                                      {applyingVoucherOrderCode === order.orderCode ? 'Đang áp...' : 'Áp dụng'}
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="py-3 px-3.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                                {order.paidAt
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
                                      className="h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                                    >
                                      <QrCode className="w-3.5 h-3.5 shrink-0" />
                                      <span>Mở mã QR thanh toán</span>
                                    </button>
                                  )}
                                  {isActualAdmin && (
                                    <button
                                      type="button"
                                      disabled={deletingOrderCode === order.orderCode}
                                      onClick={() => setConfirmDeleteOrder(order)}
                                      className="h-8 px-2.5 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                                      title="Xóa đơn hàng (Chỉ Quản trị viên)"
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
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {activeTab === 'vouchers' && (
              <VoucherHubPanel
                isLoggedIn={Boolean(currentUser)}
                appliesFilter="custom_order"
                onClaimSuccess={() => void loadVouchers()}
                onSelectVoucherForUse={(claim) => {
                  const firstEligible = adminCustomOrders.find(
                    o => o.status === 'pending' && !o.appliedVoucherCode
                  );
                  if (firstEligible) {
                    setSelectedVoucherByOrder(prev => ({
                      ...prev,
                      [firstEligible.orderCode]: claim.code,
                    }));
                  }
                  setActiveTab('custom_orders');
                  showToast('info', `Đã chuyển sang tab Đơn hàng Admin với mã ${claim.code}`);
                }}
              />
            )}

            {activeTab === 'orders' && (
              <section className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                      Lịch Sử Giao Dịch &amp; Đối Soát SePay ({orders.length})
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Ghi nhận biên lai thanh toán tự động qua cổng webhook {config?.webhookUrl || 'SePay'}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1 text-xs text-slate-500 dark:text-slate-400">
                    <div className="flex items-center gap-2">
                      <Webhook className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                      <span>Đã khóa tạo thêm đơn mua Verify</span>
                    </div>
                    <span className="text-[11px] inline-flex items-center gap-1">
                      <Lock className="w-3 h-3 shrink-0" />
                      <span>Lịch sử giao dịch được bảo vệ (chỉ Admin có quyền xóa)</span>
                    </span>
                  </div>
                </div>

                {orders.length === 0 ? (
                  <div className="p-8 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 text-center space-y-2">
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                      Chưa có đơn hàng SePay nào trên tài khoản này
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                      Trạng thái Verified của bạn được kích hoạt trực tiếp bởi Quản trị viên hệ thống và không cần thực hiện giao dịch thanh toán thêm.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                    <table className="w-full text-left border-collapse text-xs whitespace-nowrap">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider whitespace-nowrap">
                          <th className="py-2.5 px-3.5">Mã đơn</th>
                          <th className="py-2.5 px-3.5">Gói / Dịch vụ</th>
                          <th className="py-2.5 px-3.5">Số tiền</th>
                          <th className="py-2.5 px-3.5">Trạng thái</th>
                          <th className="py-2.5 px-3.5">Cổng TT / Mã GD</th>
                          <th className="py-2.5 px-3.5">Thời gian</th>
                          <th className="py-2.5 px-3.5 text-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {orders.map(order => (
                          <tr
                            key={order.orderCode}
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 whitespace-nowrap"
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
                                  <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold whitespace-nowrap">
                                    {order.appliedVoucherCode}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-3.5 font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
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
                                className={`font-bold whitespace-nowrap ${
                                  order.status === 'paid'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : order.status === 'underpaid'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : order.status === 'cancelled'
                                    ? 'text-slate-500 dark:text-slate-400'
                                    : 'text-amber-600 dark:text-amber-400'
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
                            <td className="py-3 px-3.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {[order.sepayGateway, order.sepayReferenceCode ? `Mã GD: ${order.sepayReferenceCode}` : '']
                                .filter(Boolean)
                                .join(' · ') || '—'}
                            </td>
                            <td className="py-3 px-3.5 text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                              {order.paidAt
                                ? `Xác nhận lúc ${new Date(order.paidAt).toLocaleString('vi-VN')}`
                                : `Tạo lúc ${new Date(order.createdAt).toLocaleString('vi-VN')}`}
                            </td>
                            <td className="py-3 px-3.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
                                {order.status !== 'paid' && order.status !== 'cancelled' && (
                                  <button
                                    type="button"
                                    onClick={() => openOrderQrModal(order)}
                                    className="h-8 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  >
                                    <QrCode className="w-3.5 h-3.5 shrink-0" />
                                    <span>Mở mã QR</span>
                                  </button>
                                )}
                                {isActualAdmin && (
                                  <button
                                    type="button"
                                    disabled={deletingOrderCode === order.orderCode}
                                    onClick={() => setConfirmDeleteOrder(order)}
                                    className="h-8 px-2.5 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                                    title="Xóa đơn hàng (Chỉ Quản trị viên)"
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
              </section>
            )}

          </main>
        </div>
      </div>

      {/* Delete User Order Confirmation Modal (Admin Only) */}
      {isActualAdmin && confirmDeleteOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-md p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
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
              <strong className="font-mono text-slate-900 dark:text-white">
                {confirmDeleteOrder.orderCode}
              </strong>{' '}
              ({confirmDeleteOrder.packageName} ·{' '}
              <strong className="text-emerald-600 font-mono tabular-nums">
                {formatVnd(confirmDeleteOrder.amountVnd)}
              </strong>
              ) khỏi lịch sử?
            </p>
            {confirmDeleteOrder.status === 'paid' && (
              <p className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300">
                Xóa bản ghi lịch sử không làm mất trạng thái Verify hiện tại của tài khoản.
              </p>
            )}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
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
                  onClick={() => void handleConfirmDeleteOrder()}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-60"
                >
                  {deletingOrderCode === confirmDeleteOrder.orderCode ? 'Đang xóa...' : 'Xác nhận xóa'}
                </button>
              </div>
            </div>
          </div>
        )}

      {/* SePay Checkout Modal (VietQR + Pre-filled Bank Redirect) */}
      <SepayCheckoutModal
        order={activeOrder}
        config={config}
        isAdmin={isActualAdmin}
        isVerifiedActivation={false}
        checkingPayment={checkingPayment}
        sandboxProcessing={sandboxProcessing}
        pollCountdown={pollCountdown}
        lastCheckedAt={lastCheckedAt}
        eligibleVouchers={activeOrder ? getEligibleVouchersForOrder(activeOrder) : []}
        selectedVoucherCode={
          activeOrder ? selectedVoucherByOrder[activeOrder.orderCode] || '' : ''
        }
        applyingVoucher={
          Boolean(activeOrder && applyingVoucherOrderCode === activeOrder.orderCode)
        }
        onSelectVoucherCode={code => {
          if (!activeOrder) return;
          setSelectedVoucherByOrder(prev => ({
            ...prev,
            [activeOrder.orderCode]: code,
          }));
        }}
        onApplyVoucher={(code, vCode) => void handleApplyVoucherToOrder(code, vCode)}
        onManualCheck={() => void handleManualVerifyCheck()}
        onAdminSandboxSuccess={() => void handleAdminSandboxSuccess()}
        onClose={() => setActiveOrder(null)}
      />
    </div>
  );
};
