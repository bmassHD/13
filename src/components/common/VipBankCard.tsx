import React, { useState } from 'react';
import { Check, Copy, ShieldCheck } from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import { StationLogo } from './StationLogo';
import { UserAvatar } from './UserAvatar';
import { VerifiedBlueTick } from './VerifiedBlueTick';

export interface VipBankCardProps {
  userDisplayName?: string;
  orderCode?: string;
  uid?: string;
  isVip?: boolean;
  vipTier?: string;
  packageName?: string;
  activatedAt?: string;
  expiresAt?: string;
  remainingDaysText?: string;
  previewMode?: boolean;
  showControls?: boolean;
  className?: string;
  email?: string;
  phoneNumber?: string;
  citizenId?: string;
  avatarUrl?: string;
  accountLabel?: string;
  verificationSource?: string;
}

const formatDateShortVi = (dateStr?: string): string => {
  if (!dateStr) return '—';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('vi-VN');
  } catch {
    return dateStr;
  }
};

export const VipBankCard: React.FC<VipBankCardProps> = ({
  userDisplayName = 'Thành Viên Verified',
  orderCode,
  uid = '',
  isVip = true,
  vipTier = 'Platinum VIP',
  packageName = 'Gói Xác Minh Chính Thức',
  activatedAt,
  expiresAt,
  remainingDaysText = 'Dài hạn',
  previewMode = false,
  showControls = true,
  className = '',
  email,
  phoneNumber,
  citizenId,
  avatarUrl,
  accountLabel,
  verificationSource,
}) => {
  const { showToast } = useToast();
  const [copiedId, setCopiedId] = useState(false);

  const memberId = orderCode
    ? orderCode.trim()
    : uid
    ? `TYT-${uid.slice(0, 8).toUpperCase()}`
    : 'TYT-VERIFIED';

  const activatedDisplay = activatedAt
    ? formatDateShortVi(activatedAt)
    : isVip
    ? 'Đã kích hoạt'
    : 'Chờ kích hoạt';

  const expiresDisplay = expiresAt
    ? formatDateShortVi(expiresAt)
    : isVip
    ? remainingDaysText || 'Dài hạn'
    : 'Sau khi kích hoạt';

  const sourceDisplay =
    verificationSource || (orderCode ? 'Thanh toán SePay' : isVip ? 'Quản trị viên cấp' : 'Chưa kích hoạt');

  const handleCopyMemberId = () => {
    try {
      void navigator.clipboard.writeText(memberId);
      setCopiedId(true);
      showToast('success', 'Đã sao chép mã hội viên', memberId);
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      showToast('info', 'Mã hội viên', memberId);
    }
  };

  return (
    <div className={`w-full max-w-xl mx-auto ${className}`}>
      <div className="rounded-2xl bg-slate-900 text-white border border-slate-700/80 shadow-lg p-5 sm:p-6 space-y-5">
        {/* Header Row */}
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <StationLogo size={30} />
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">
                Thẻ Hội Viên VIP Điện Tử
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                Trạm Y tế phường Hiệp Thành
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-semibold shrink-0 whitespace-nowrap">
            <ShieldCheck
              className={`w-4 h-4 shrink-0 ${
                isVip && !previewMode ? 'text-sky-400' : 'text-amber-400'
              }`}
            />
            <span className={isVip && !previewMode ? 'text-sky-300' : 'text-amber-300'}>
              {previewMode || !isVip ? 'Bản xem trước' : 'Đã xác thực'}
            </span>
          </div>
        </div>

        {/* Verified Person Identity */}
        <div className="flex items-center gap-3.5 min-w-0">
          <UserAvatar
            src={avatarUrl}
            name={userDisplayName}
            size={48}
            rounded="2xl"
          />
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-white truncate">
                {userDisplayName}
              </h3>
              {(isVip || previewMode) && <VerifiedBlueTick size="sm" />}
            </div>
            <div className="text-xs text-slate-300 flex items-center gap-1.5 truncate whitespace-nowrap">
              <span className="font-semibold text-sky-300">{vipTier || 'Platinum VIP'}</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="truncate">{packageName}</span>
              {accountLabel && (
                <>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className="text-slate-400 truncate">{accountLabel}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Verified Person Info Grid */}
        <div className="pt-4 border-t border-slate-800 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3 text-xs">
          <div className="min-w-0">
            <div className="text-[11px] text-slate-400 whitespace-nowrap">Mã hội viên</div>
            <div
              className="font-mono font-bold text-white tabular-nums truncate mt-0.5"
              title={memberId}
            >
              {memberId}
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-slate-400 whitespace-nowrap">Email</div>
            <div
              className="font-medium text-slate-200 truncate mt-0.5"
              title={email || '—'}
            >
              {email || '—'}
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-slate-400 whitespace-nowrap">Số điện thoại</div>
            <div className="font-mono font-medium text-slate-200 tabular-nums truncate mt-0.5">
              {phoneNumber || '—'}
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-slate-400 whitespace-nowrap">Số CCCD</div>
            <div className="font-mono font-medium text-slate-200 tabular-nums truncate mt-0.5">
              {citizenId || '—'}
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-slate-400 whitespace-nowrap">Ngày kích hoạt</div>
            <div className="font-medium text-slate-200 tabular-nums truncate mt-0.5">
              {activatedDisplay}
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-slate-400 whitespace-nowrap">Hiệu lực</div>
            <div className="font-medium text-emerald-300 tabular-nums truncate mt-0.5">
              {expiresDisplay}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="pt-3 border-t border-slate-800 flex items-center justify-between gap-3 text-[11px]">
          <span className="text-slate-400 truncate">
            Nguồn xác thực: <span className="text-slate-200 font-medium">{sourceDisplay}</span>
          </span>

          {showControls && (
            <button
              type="button"
              onClick={handleCopyMemberId}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition"
            >
              {copiedId ? (
                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              )}
              <span>{copiedId ? 'Đã sao chép' : 'Sao chép mã'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
