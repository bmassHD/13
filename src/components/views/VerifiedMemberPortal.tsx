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
  Receipt,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
  Trash2,
  UserCheck,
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
  deleteMyPaymentOrder,
  fetchMyPaymentOrders,
  fetchPublicSepayConfig,
  formatVnd,
} from '../../services/sepayService';
import { StationLogo } from '../common/StationLogo';
import { UserAvatar } from '../common/UserAvatar';
import { VerifiedBlueTick } from '../common/VerifiedBlueTick';

type VerifiedPortalTab = 'overview' | 'benefits' | 'orders' | 'shortcuts';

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
  const { currentUser, userProfile } = useAuth();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<VerifiedPortalTab>('overview');
  const [config, setConfig] = useState<SepayPublicConfig | null>(
    initialConfig || settings.sepayConfig || null
  );
  const [orders, setOrders] = useState<PaymentOrder[]>(() =>
    currentUser?.uid && initialOrders ? initialOrders.filter(o => o.uid === currentUser.uid) : []
  );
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
  const activeUidRef = useRef<string>(currentUser?.uid || '');
  activeUidRef.current = currentUser?.uid || '';

  const loadVerifiedData = async () => {
    const requestUid = currentUser?.uid || '';
    setLoading(true);
    try {
      const pubCfg = await fetchPublicSepayConfig();
      if (activeUidRef.current !== requestUid) return;
      setConfig(pubCfg);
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
    setConfirmDeleteOrder(null);
    void loadVerifiedData();
  }, [currentUser?.uid]);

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

  const handleConfirmDeleteOrder = async () => {
    if (!confirmDeleteOrder) return;
    const code = confirmDeleteOrder.orderCode;
    setDeletingOrderCode(code);
    try {
      await deleteMyPaymentOrder(code);
      setOrders(prev => prev.filter(o => o.orderCode !== code));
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
      'Huy hiệu Tick Xanh Verified hiển thị công khai cạnh tên tài khoản trên hồ sơ cá nhân, danh bạ và toàn hệ thống, giúp mọi người dễ dàng nhận biết người thật đã xác minh danh tính.',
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
    { id: 'orders', label: 'Đối soát SePay', icon: Receipt, count: orders.length },
    { id: 'shortcuts', label: 'Cổng kết nối', icon: LayoutGrid },
  ];

  const portalShortcuts = [
    {
      id: 'account',
      title: 'Hồ sơ & Bảo mật Tài khoản',
      description: 'Quản lý định danh, thiết bị tin cậy và hiển thị huy hiệu Tick Xanh.',
      icon: UserCheck,
      view: 'account',
    },
    {
      id: 'bhyt_lookup',
      title: 'Tra cứu Thẻ BHYT',
      description: 'Kiểm tra giá trị sử dụng thẻ bảo hiểm y tế và nơi khám chữa bệnh ban đầu.',
      icon: HeartPulse,
      view: 'bhyt_lookup',
    },
    {
      id: 'telehealth',
      title: 'Bác sĩ cho mọi nhà',
      description: 'Đặt lịch tư vấn sức khỏe trực tuyến và hồ sơ theo dõi từ xa.',
      icon: Stethoscope,
      view: 'telehealth',
    },
    {
      id: 'feedback_tracking',
      title: 'Phản ánh & Kiến nghị',
      description: 'Gửi góp ý trực tiếp đến Ban quản trị Trạm Y tế và theo dõi tiến độ.',
      icon: MessageSquare,
      view: 'feedback_tracking',
    },
    {
      id: 'apps',
      title: 'Kho Ứng dụng Y tế Số',
      description: 'Truy cập tập trung các công cụ và nền tảng liên kết của đơn vị.',
      icon: LayoutGrid,
      view: 'apps',
    },
    {
      id: 'portal',
      title: 'Cổng Thông tin Chính',
      description: 'Quay về trang chủ công khai để xem lịch trực, tiêm chủng và tin tức.',
      icon: Building2,
      view: 'portal',
    },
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
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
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
                {stationTitle} · Khu vực đặc quyền riêng cho tài khoản đã xác minh
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadVerifiedData()}
              disabled={loading}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Đồng bộ</span>
            </button>
            <button
              type="button"
              onClick={() => handleNavigateTarget('account')}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <UserCheck className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span className="hidden md:inline">Hồ sơ</span>
            </button>
            <button
              type="button"
              onClick={onExitToPortal}
              className="h-9 px-3.5 rounded-xl bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition"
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
                    Verified đang hoạt động
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Thời hạn</span>
                  <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                    {remainingDaysText}
                  </span>
                </div>
              </div>

              <button
                type="button"
                disabled
                aria-disabled="true"
                className="w-full py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-not-allowed opacity-85"
                title="Tài khoản đã sở hữu trạng thái Verify nên tính năng mua gói Verify đã được vô hiệu hóa"
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Đã mua Verify · Khóa mua lại</span>
              </button>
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
                {/* Official Credential Card */}
                <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <div className="p-6 bg-gradient-to-r from-sky-700 via-blue-800 to-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="text-xs font-semibold text-sky-200 flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 shrink-0" />
                        <span>Chứng thư Định danh Điện tử Chính thức</span>
                      </div>
                      <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight flex items-center gap-2 flex-wrap">
                        <span>{displayName}</span>
                        <VerifiedBlueTick size="md" />
                      </h1>
                      <p className="text-xs text-sky-100/90">
                        {vipStatus.vipPackageName ||
                          matchedPackage?.name ||
                          'Xác Minh Tài Khoản Chính Thức (Verified)'}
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
                          ? 'SePay VietQR Tự động'
                          : 'Phê duyệt Quản trị viên'}
                      </div>
                    </div>
                  </div>

                  {/* Explicit Repurchase Disabled Notice */}
                  <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="flex items-start sm:items-center gap-2.5 text-slate-600 dark:text-slate-300">
                      <Lock className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5 sm:mt-0" />
                      <span>
                        Tài khoản đã hoàn tất xác minh nên chức năng mua lại gói Verify đã được vô hiệu hóa để tránh phát sinh giao dịch trùng lặp.
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="h-9 px-3.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-bold inline-flex items-center justify-center gap-1.5 cursor-not-allowed whitespace-nowrap shrink-0"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Đã sở hữu Verify</span>
                    </button>
                  </div>
                </section>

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
                      Gói Verify chỉ có 1 quyền lợi duy nhất: xác nhận bạn là người thật đã được xác minh trên toàn hệ thống.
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

            {activeTab === 'orders' && (
              <section className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                      Lịch Sử Giao Dịch & Đối Soát SePay ({orders.length})
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Ghi nhận biên lai thanh toán tự động qua cổng webhook {config?.webhookUrl || 'SePay'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <Webhook className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    <span>Đã khóa tạo thêm đơn mua Verify</span>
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
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                    {orders.map(order => (
                      <div
                        key={order.orderCode}
                        className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-sm text-slate-900 dark:text-white tabular-nums">
                              {order.orderCode}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span
                              className={`font-bold ${
                                order.status === 'paid'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : order.status === 'underpaid'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {order.status === 'paid'
                                ? 'Đã thanh toán'
                                : order.status === 'underpaid'
                                ? 'Chuyển thiếu tiền'
                                : 'Đơn cũ (Không cần thanh toán lại)'}
                            </span>
                            {order.sepayGateway && (
                              <>
                                <span className="text-slate-400">·</span>
                                <span className="text-slate-600 dark:text-slate-300">
                                  {order.sepayGateway}
                                </span>
                              </>
                            )}
                          </div>
                          <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                            {order.packageName}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400 tabular-nums">
                            {order.paidAt
                              ? `Xác nhận lúc ${new Date(order.paidAt).toLocaleString('vi-VN')}`
                              : `Tạo lúc ${new Date(order.createdAt).toLocaleString('vi-VN')}`}
                            {order.sepayReferenceCode
                              ? ` · Mã GD: ${order.sepayReferenceCode}`
                              : ''}
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                          <span className="font-mono font-extrabold text-sm text-emerald-700 dark:text-emerald-300 tabular-nums">
                            {formatVnd(order.amountVnd)}
                          </span>
                          <button
                            type="button"
                            disabled={deletingOrderCode === order.orderCode}
                            onClick={() => setConfirmDeleteOrder(order)}
                            className="h-8 px-2.5 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Xóa</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {activeTab === 'shortcuts' && (
              <section className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
                  <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                    Cổng Kết Nối Nhanh Dành Cho Thành Viên Verified
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Chuyển thẳng tới các dịch vụ y tế số và khu vực quản lý hồ sơ của bạn.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {portalShortcuts.map(item => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() =>
                          item.view === 'portal'
                            ? onExitToPortal()
                            : handleNavigateTarget(item.view)
                        }
                        className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 hover:border-sky-400 dark:hover:border-sky-600 text-left flex items-start justify-between gap-3 transition cursor-pointer group"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0">
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-sky-700 dark:group-hover:text-sky-300 transition">
                              {item.title}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                              {item.description}
                            </p>
                          </div>
                        </div>
                        <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-sky-600 shrink-0 mt-0.5" />
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </main>
        </div>
      </div>

      {/* Delete User Order Confirmation Modal */}
      {confirmDeleteOrder && (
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
    </div>
  );
};
