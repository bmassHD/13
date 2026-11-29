import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  RefreshCw,
  Sparkles,
  Tag,
  Ticket,
} from 'lucide-react';
import type { SepayVoucherConfig, UserClaimedVoucher } from '../../types';
import {
  claimSepayVoucher,
  fetchMyVouchers,
  formatVnd,
} from '../../services/sepayService';
import { useToast } from '../../contexts/ToastContext';

interface VoucherHubPanelProps {
  isLoggedIn: boolean;
  onOpenAuthModal?: () => void;
  appliesFilter?: 'all' | 'vip_package' | 'custom_order';
  onClaimSuccess?: () => void;
  onSelectVoucherForUse?: (claim: UserClaimedVoucher) => void;
}

function getVietnamClockParts(nowMs: number): {
  dateVn: string;
  hhmmVn: string;
  fullTimeVn: string;
} {
  const d = new Date(nowMs);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(d);

  const pick = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find(p => p.type === type)?.value || '00';

  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  const hour = pick('hour') === '24' ? '00' : pick('hour');
  const minute = pick('minute');
  const second = pick('second');

  return {
    dateVn: `${year}-${month}-${day}`,
    hhmmVn: `${hour}:${minute}`,
    fullTimeVn: `${hour}:${minute}:${second}`,
  };
}

function toMinutes(hhmm: string): number {
  const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return -1;
  return Number(m[1]) * 60 + Number(m[2]);
}

function isInTimeWindow(hhmmNow: string, start: string, end: string): {
  inWindow: boolean;
  reason: 'open' | 'before_start' | 'after_end';
} {
  const nowMin = toMinutes(hhmmNow);
  const startMin = toMinutes(start || '00:00');
  const endMin = toMinutes(end || '23:59');
  if (nowMin < 0 || startMin < 0 || endMin < 0) {
    return { inWindow: true, reason: 'open' };
  }
  if (startMin <= endMin) {
    if (nowMin < startMin) return { inWindow: false, reason: 'before_start' };
    if (nowMin > endMin) return { inWindow: false, reason: 'after_end' };
    return { inWindow: true, reason: 'open' };
  }
  // Overnight window (e.g. 22:00 - 06:00)
  if (nowMin >= startMin || nowMin <= endMin) {
    return { inWindow: true, reason: 'open' };
  }
  return { inWindow: false, reason: 'before_start' };
}

function formatAppliesToLabel(appliesTo: SepayVoucherConfig['appliesTo']): string {
  if (appliesTo === 'vip_package') return 'Gói Verify (Tick Xanh)';
  if (appliesTo === 'custom_order') return 'Đơn cấu hình riêng';
  return 'Tất cả đơn SePay';
}

export const VoucherHubPanel: React.FC<VoucherHubPanelProps> = ({
  isLoggedIn,
  onOpenAuthModal,
  appliesFilter = 'all',
  onClaimSuccess,
  onSelectVoucherForUse,
}) => {
  const { showToast } = useToast();

  const [vouchers, setVouchers] = useState<SepayVoucherConfig[]>([]);
  const [claimed, setClaimed] = useState<UserClaimedVoucher[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);

  const loadVouchers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchMyVouchers();
      setVouchers(Array.isArray(res.vouchers) ? res.vouchers : []);
      setClaimed(Array.isArray(res.claimed) ? res.claimed : []);
      if (res.serverTimeVn) {
        // Compute lightweight display sync with server time
        const parsed = new Date(res.serverTimeVn).getTime();
        if (Number.isFinite(parsed)) {
          setServerOffsetMs(parsed - Date.now());
        }
      }
    } catch (err: any) {
      showToast('error', 'Không thể tải danh sách ưu đãi Voucher', err?.message);
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadVouchers();
  }, [isLoggedIn, loadVouchers]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  const vnClock = useMemo(() => getVietnamClockParts(nowMs + serverOffsetMs), [nowMs, serverOffsetMs]);

  const claimedByVoucherId = useMemo(() => {
    const map = new Map<string, UserClaimedVoucher>();
    for (const c of claimed) {
      if (c && c.voucherId) {
        map.set(c.voucherId, c);
      }
    }
    return map;
  }, [claimed]);

  const sortedVouchers = useMemo(() => {
    const list = [...vouchers];
    if (appliesFilter === 'all') return list;
    return list.sort((a, b) => {
      const aMatch = a.appliesTo === appliesFilter || a.appliesTo === 'all' ? 0 : 1;
      const bMatch = b.appliesTo === appliesFilter || b.appliesTo === 'all' ? 0 : 1;
      return aMatch - bMatch;
    });
  }, [vouchers, appliesFilter]);

  const unusedCount = useMemo(() => claimed.filter(c => !c.usedOrderCode).length, [claimed]);

  const handleClaimVoucher = async (voucher: SepayVoucherConfig) => {
    if (!isLoggedIn) {
      onOpenAuthModal?.();
      return;
    }
    setClaimingId(voucher.id);
    try {
      const res = await claimSepayVoucher({ voucherId: voucher.id });
      setClaimed(Array.isArray(res.claimed) ? res.claimed : []);
      setVouchers(Array.isArray(res.vouchers) ? res.vouchers : vouchers);
      showToast(
        'success',
        `Đã nhận Voucher ${voucher.code}!`,
        'Voucher đã được lưu vào Kho Voucher của bạn và sẵn sàng áp dụng khi thanh toán.'
      );
      onClaimSuccess?.();
    } catch (err: any) {
      showToast('error', `Không thể nhận Voucher ${voucher.code}`, err?.message);
    } finally {
      setClaimingId(null);
    }
  };

  const getVoucherAvailability = (v: SepayVoucherConfig) => {
    const existingClaim = claimedByVoucherId.get(v.id);
    if (existingClaim) {
      return {
        canClaim: false,
        badge: existingClaim.usedOrderCode ? 'Đã sử dụng' : 'Đã nhận vào kho',
        tone: 'claimed' as const,
      };
    }
    if (!v.isActive) {
      return { canClaim: false, badge: 'Tạm ngưng', tone: 'muted' as const };
    }
    if (v.usageLimit && v.usageLimit > 0 && (v.claimedCount || 0) >= v.usageLimit) {
      return { canClaim: false, badge: 'Đã hết lượt nhận', tone: 'muted' as const };
    }
    if (v.validFrom && vnClock.dateVn < v.validFrom) {
      return { canClaim: false, badge: `Mở từ ${v.validFrom}`, tone: 'waiting' as const };
    }
    if (v.validTo && vnClock.dateVn > v.validTo) {
      return { canClaim: false, badge: 'Đã hết hạn', tone: 'muted' as const };
    }
    const win = isInTimeWindow(vnClock.hhmmVn, v.claimStartTime, v.claimEndTime);
    if (!win.inWindow) {
      return {
        canClaim: false,
        badge:
          win.reason === 'before_start'
            ? `Chưa đến khung giờ ${v.claimStartTime}`
            : `Hết khung giờ hôm nay (${v.claimEndTime})`,
        tone: 'waiting' as const,
      };
    }
    return { canClaim: true, badge: 'Đang mở nhận', tone: 'open' as const };
  };

  return (
    <div className="space-y-6 animate-in fade-in">
      {/* Live Vietnam Time & Summary Header */}
      <div className="p-5 rounded-2xl bg-gradient-to-r from-amber-50 via-orange-50 to-rose-50 dark:from-amber-950/35 dark:via-slate-900 dark:to-slate-900 border border-amber-200/80 dark:border-amber-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-800 dark:text-amber-300">
            <Ticket className="w-4 h-4" />
            <span>Ưu Đãi &amp; Voucher Thanh Toán SePay</span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Nhận mã giảm giá trực tiếp trong khung giờ mở thưởng để giảm trừ ngay khi thanh toán đơn hàng SePay VietQR.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-amber-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 tabular-nums">
            <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            <span>Giờ VN: {vnClock.fullTimeVn}</span>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadVouchers()}
            className="h-9 px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {/* Section 1: Available Vouchers */}
      <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-500" />
              <span>Ưu đãi đang phát hành ({sortedVouchers.length})</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Các Voucher do Quản trị viên cấu hình theo khung giờ và đối tượng đơn hàng áp dụng
            </p>
          </div>
          {!isLoggedIn && onOpenAuthModal && (
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold cursor-pointer"
            >
              Đăng nhập để nhận Voucher
            </button>
          )}
        </div>

        {loading && sortedVouchers.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Đang tải danh sách Voucher ưu đãi...
          </div>
        ) : sortedVouchers.length === 0 ? (
          <div className="p-6 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 text-center text-xs text-slate-500 dark:text-slate-400">
            Hiện chưa có chương trình Voucher ưu đãi nào được mở. Vui lòng quay lại sau!
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {sortedVouchers.map(v => {
              const avail = getVoucherAvailability(v);
              const remainingQuota =
                v.usageLimit && v.usageLimit > 0
                  ? Math.max(0, v.usageLimit - (v.claimedCount || 0))
                  : null;
              const discountText =
                v.discountType === 'percent'
                  ? `-${v.discountValue}%`
                  : `-${formatVnd(v.discountValue)}`;

              return (
                <div
                  key={v.id}
                  className={`p-4 rounded-2xl border flex flex-col justify-between gap-4 transition ${
                    avail.canClaim
                      ? 'border-amber-300 dark:border-amber-700/80 bg-amber-50/40 dark:bg-amber-950/15'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/35'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-mono text-xs font-extrabold tabular-nums">
                          {discountText}
                        </span>
                        <span className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-700 text-white font-mono text-xs font-bold">
                          {v.code}
                        </span>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                          avail.tone === 'open'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : avail.tone === 'claimed'
                            ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                            : avail.tone === 'waiting'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {avail.badge}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                        {v.name}
                      </h3>
                      {v.description && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                          {v.description}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-700/80 text-[11px] text-slate-600 dark:text-slate-300">
                      <div>
                        <span className="text-slate-400">Khung giờ nhận:</span>{' '}
                        <strong className="font-mono text-slate-800 dark:text-slate-100 tabular-nums">
                          {v.claimStartTime} – {v.claimEndTime}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400">Áp dụng:</span>{' '}
                        <strong className="text-slate-800 dark:text-slate-100">
                          {formatAppliesToLabel(v.appliesTo)}
                        </strong>
                      </div>
                      {v.minOrderAmountVnd ? (
                        <div>
                          <span className="text-slate-400">Đơn tối thiểu:</span>{' '}
                          <strong className="font-mono tabular-nums">{formatVnd(v.minOrderAmountVnd)}</strong>
                        </div>
                      ) : null}
                      {v.discountType === 'percent' && v.maxDiscountVnd ? (
                        <div>
                          <span className="text-slate-400">Giảm tối đa:</span>{' '}
                          <strong className="font-mono tabular-nums">{formatVnd(v.maxDiscountVnd)}</strong>
                        </div>
                      ) : null}
                      {remainingQuota !== null && (
                        <div>
                          <span className="text-slate-400">Số lượng còn:</span>{' '}
                          <strong className="font-mono tabular-nums">{remainingQuota} lượt</strong>
                        </div>
                      )}
                      {(v.validFrom || v.validTo) && (
                        <div>
                          <span className="text-slate-400">Ngày hiệu lực:</span>{' '}
                          <strong className="font-mono tabular-nums">
                            {v.validFrom || '...'} → {v.validTo || '...'}
                          </strong>
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!avail.canClaim || claimingId === v.id}
                    onClick={() => void handleClaimVoucher(v)}
                    className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition ${
                      avail.canClaim
                        ? 'bg-amber-600 hover:bg-amber-700 text-white cursor-pointer shadow-sm'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                    } disabled:opacity-70`}
                  >
                    {avail.tone === 'claimed' ? (
                      <CheckCircle2 className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    ) : (
                      <Ticket className="w-4 h-4" />
                    )}
                    <span>
                      {claimingId === v.id
                        ? 'Đang lưu Voucher...'
                        : avail.canClaim
                        ? 'Nhận Voucher vào kho'
                        : avail.badge}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: My Claimed Vouchers */}
      <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Tag className="w-4 h-4 text-emerald-600" />
              <span>Kho Voucher của tôi ({claimed.length})</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isLoggedIn
                ? `Hiện có ${unusedCount} Voucher sẵn sàng áp dụng khi tạo hoặc thanh toán đơn SePay`
                : 'Đăng nhập để xem và sử dụng kho Voucher đã lưu của tài khoản'}
            </p>
          </div>
        </div>

        {!isLoggedIn ? (
          <div className="p-5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
            Vui lòng đăng nhập để quản lý Kho Voucher cá nhân.
          </div>
        ) : claimed.length === 0 ? (
          <div className="p-5 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 text-center text-xs text-slate-500 dark:text-slate-400">
            Bạn chưa nhận Voucher nào. Hãy nhấn &ldquo;Nhận Voucher vào kho&rdquo; ở mục bên trên trong khung giờ mở thưởng.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left border-collapse text-xs whitespace-nowrap">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider whitespace-nowrap">
                  <th className="py-2.5 px-3.5">Mã Voucher</th>
                  <th className="py-2.5 px-3.5">Tên ưu đãi</th>
                  <th className="py-2.5 px-3.5">Mức giảm</th>
                  <th className="py-2.5 px-3.5">Áp dụng</th>
                  <th className="py-2.5 px-3.5">Trạng thái</th>
                  <th className="py-2.5 px-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {claimed.map(c => {
                  const isUsed = Boolean(c.usedOrderCode);
                  const discountText =
                    c.discountType === 'percent'
                      ? `Giảm ${c.discountValue}%`
                      : `Giảm ${formatVnd(c.discountValue)}`;

                  return (
                    <tr
                      key={c.id}
                      className={`whitespace-nowrap ${
                        isUsed
                          ? 'bg-slate-50/60 dark:bg-slate-800/30 opacity-80'
                          : 'hover:bg-emerald-50/30 dark:hover:bg-emerald-950/15'
                      }`}
                    >
                      <td className="py-3 px-3.5 font-mono font-extrabold text-slate-900 dark:text-white whitespace-nowrap">
                        {c.code}
                      </td>
                      <td className="py-3 px-3.5 font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {c.name}
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold text-[11px] whitespace-nowrap">
                          {discountText}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatAppliesToLabel(c.appliesTo)}
                        {c.minOrderAmountVnd ? ` · Tối thiểu ${formatVnd(c.minOrderAmountVnd)}` : ''}
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
                            isUsed
                              ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                              : 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                          }`}
                        >
                          {isUsed ? `Đã dùng cho đơn ${c.usedOrderCode}` : 'Sẵn sàng dùng'}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 text-right whitespace-nowrap">
                        {!isUsed && onSelectVoucherForUse ? (
                          <button
                            type="button"
                            onClick={() => onSelectVoucherForUse(c)}
                            className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer whitespace-nowrap"
                          >
                            Dùng ngay
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
