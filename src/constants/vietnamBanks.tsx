import React from 'react';

export interface VietnamBankOption {
  code: string;
  shortName: string;
  name: string;
  bin: string;
  appId: string;
  primaryColor: string;
  secondaryColor: string;
  webUrl: string;
  monogram: string;
}

export const VIETNAM_BANKS: VietnamBankOption[] = [
  {
    code: 'MBBank',
    shortName: 'MB Bank',
    name: 'Ngân hàng TMCP Quân Đội',
    bin: '970422',
    appId: 'mb',
    primaryColor: '#141ED2',
    secondaryColor: '#0A1078',
    webUrl: 'https://online.mbbank.com.vn/',
    monogram: 'MB',
  },
  {
    code: 'Vietcombank',
    shortName: 'Vietcombank',
    name: 'Ngân hàng TMCP Ngoại thương VN',
    bin: '970436',
    appId: 'vcb',
    primaryColor: '#006E3A',
    secondaryColor: '#004825',
    webUrl: 'https://vcbdigibank.vietcombank.com.vn/',
    monogram: 'VCB',
  },
  {
    code: 'Techcombank',
    shortName: 'Techcombank',
    name: 'Ngân hàng TMCP Kỹ thương VN',
    bin: '970407',
    appId: 'tcb',
    primaryColor: '#E11D2E',
    secondaryColor: '#990F1B',
    webUrl: 'https://onlinebanking.techcombank.com.vn/',
    monogram: 'TCB',
  },
  {
    code: 'BIDV',
    shortName: 'BIDV',
    name: 'Ngân hàng Đầu tư và Phát triển VN',
    bin: '970418',
    appId: 'bidv',
    primaryColor: '#00568F',
    secondaryColor: '#00385E',
    webUrl: 'https://smartbanking.bidv.com.vn/',
    monogram: 'BIDV',
  },
  {
    code: 'VietinBank',
    shortName: 'VietinBank',
    name: 'Ngân hàng TMCP Công thương VN',
    bin: '970415',
    appId: 'icb',
    primaryColor: '#00599C',
    secondaryColor: '#D71920',
    webUrl: 'https://ipay.vietinbank.vn/',
    monogram: 'CTG',
  },
  {
    code: 'ACB',
    shortName: 'ACB',
    name: 'Ngân hàng TMCP Á Châu',
    bin: '970416',
    appId: 'acb',
    primaryColor: '#005BAA',
    secondaryColor: '#003D75',
    webUrl: 'https://online.acb.com.vn/',
    monogram: 'ACB',
  },
  {
    code: 'TPBank',
    shortName: 'TPBank',
    name: 'Ngân hàng TMCP Tiên Phong',
    bin: '970423',
    appId: 'tpb',
    primaryColor: '#6E2B91',
    secondaryColor: '#43155C',
    webUrl: 'https://ebank.tpb.vn/',
    monogram: 'TPB',
  },
  {
    code: 'VPBank',
    shortName: 'VPBank',
    name: 'Ngân hàng TMCP Việt Nam Thịnh Vượng',
    bin: '970432',
    appId: 'vpb',
    primaryColor: '#009E49',
    secondaryColor: '#006830',
    webUrl: 'https://neo.vpbank.com.vn/',
    monogram: 'VPB',
  },
  {
    code: 'Sacombank',
    shortName: 'Sacombank',
    name: 'Ngân hàng TMCP Sài Gòn Thương Tín',
    bin: '970403',
    appId: 'stb',
    primaryColor: '#0057A8',
    secondaryColor: '#003970',
    webUrl: 'https://www.isacombank.com.vn/',
    monogram: 'STB',
  },
  {
    code: 'Agribank',
    shortName: 'Agribank',
    name: 'Ngân hàng Nông nghiệp & PTNT VN',
    bin: '970405',
    appId: 'vba',
    primaryColor: '#9C1C23',
    secondaryColor: '#661015',
    webUrl: 'https://ibank.agribank.com.vn/',
    monogram: 'AGR',
  },
  {
    code: 'OCB',
    shortName: 'OCB',
    name: 'Ngân hàng TMCP Phương Đông',
    bin: '970448',
    appId: 'ocb',
    primaryColor: '#008A45',
    secondaryColor: '#005A2D',
    webUrl: 'https://omni.ocb.com.vn/',
    monogram: 'OCB',
  },
  {
    code: 'MSB',
    shortName: 'MSB',
    name: 'Ngân hàng TMCP Hàng Hải VN',
    bin: '970426',
    appId: 'msb',
    primaryColor: '#F36F21',
    secondaryColor: '#B84B0B',
    webUrl: 'https://ebank.msb.com.vn/',
    monogram: 'MSB',
  },
  {
    code: 'VIB',
    shortName: 'VIB',
    name: 'Ngân hàng TMCP Quốc Tế',
    bin: '970441',
    appId: 'vib',
    primaryColor: '#0057A6',
    secondaryColor: '#F47920',
    webUrl: 'https://ib.vib.com.vn/',
    monogram: 'VIB',
  },
  {
    code: 'HDBank',
    shortName: 'HDBank',
    name: 'Ngân hàng TMCP Phát triển TP.HCM',
    bin: '970437',
    appId: 'hdb',
    primaryColor: '#C8102E',
    secondaryColor: '#F59E0B',
    webUrl: 'https://ebanking.hdbank.com.vn/',
    monogram: 'HDB',
  },
  {
    code: 'SHB',
    shortName: 'SHB',
    name: 'Ngân hàng TMCP Sài Gòn - Hà Nội',
    bin: '970443',
    appId: 'shb',
    primaryColor: '#EA580C',
    secondaryColor: '#9A3412',
    webUrl: 'https://ibanking.shb.com.vn/',
    monogram: 'SHB',
  },
  {
    code: 'SeABank',
    shortName: 'SeABank',
    name: 'Ngân hàng TMCP Đông Nam Á',
    bin: '970440',
    appId: 'seab',
    primaryColor: '#BE123C',
    secondaryColor: '#881337',
    webUrl: 'https://seanet.vn/',
    monogram: 'SEA',
  },
];

export function findVietnamBank(bankCodeOrName?: string): VietnamBankOption | undefined {
  if (!bankCodeOrName) return undefined;
  const q = bankCodeOrName.trim().toLowerCase().replace(/\s+/g, '');
  if (!q) return undefined;
  return VIETNAM_BANKS.find(
    b =>
      b.code.toLowerCase() === q ||
      b.shortName.toLowerCase().replace(/\s+/g, '') === q ||
      b.appId.toLowerCase() === q ||
      b.bin === q ||
      q.includes(b.code.toLowerCase()) ||
      q.includes(b.shortName.toLowerCase().replace(/\s+/g, ''))
  );
}

export function buildVietQrBankRedirectUrl(params: {
  bank: VietnamBankOption;
  receivingBankCode?: string;
  accountNumber: string;
  subAccount?: string;
  amountVnd: number;
  orderCode: string;
  accountHolder?: string;
}): string {
  const receivingBank = findVietnamBank(params.receivingBankCode) || VIETNAM_BANKS[0];
  const effectiveAccount = (params.subAccount || params.accountNumber || '').trim();
  const amount = Math.max(0, Math.round(Number(params.amountVnd) || 0));
  const orderCode = (params.orderCode || '').trim();
  const accountHolder = (params.accountHolder || '').trim();

  const query = new URLSearchParams();
  query.set('app', params.bank.appId);
  if (effectiveAccount) {
    query.set('ba', `${effectiveAccount}@${receivingBank.bin}`);
  }
  if (amount > 0) {
    query.set('am', String(amount));
  }
  if (orderCode) {
    query.set('tn', orderCode);
  }
  if (accountHolder) {
    query.set('bn', accountHolder);
  }
  return `https://dl.vietqr.io/pay?${query.toString()}`;
}

export const VietQrBrandLogo: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span
    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 shadow-xs select-none ${className}`}
    aria-label="VietQR"
  >
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0"
    >
      <rect x="2" y="2" width="20" height="20" rx="5" fill="#0D47A1" />
      <rect x="5" y="5" width="5.5" height="5.5" rx="1.2" stroke="#FFFFFF" strokeWidth="1.6" />
      <rect x="13.5" y="5" width="5.5" height="5.5" rx="1.2" stroke="#FFFFFF" strokeWidth="1.6" />
      <rect x="5" y="13.5" width="5.5" height="5.5" rx="1.2" stroke="#FFFFFF" strokeWidth="1.6" />
      <path d="M13.5 14H15.5V16H13.5V14ZM17 14H19V19H14V17H17V14Z" fill="#E11D48" />
    </svg>
    <span className="font-extrabold text-xs tracking-tight leading-none">
      <span className="text-[#0D47A1]">Viet</span>
      <span className="text-[#E11D48]">QR</span>
    </span>
  </span>
);

export const BankBrandLogo: React.FC<{
  bank: VietnamBankOption;
  size?: 'sm' | 'md';
}> = ({ bank, size = 'md' }) => {
  const dim = size === 'sm' ? 28 : 36;
  const gradId = `bank-grad-${bank.appId}-${size}`;

  return (
    <svg
      width={dim}
      height={dim}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 rounded-xl shadow-xs"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={bank.primaryColor} />
          <stop offset="100%" stopColor={bank.secondaryColor} />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="10" fill={`url(#${gradId})`} />
      <circle cx="33" cy="7" r="9" fill="#FFFFFF" fillOpacity="0.14" />
      <path d="M8 31H32" stroke="#FFFFFF" strokeOpacity="0.3" strokeWidth="1.5" strokeLinecap="round" />
      <text
        x="20"
        y="22.5"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize={bank.monogram.length >= 4 ? '9.5' : '11'}
        fontWeight="800"
        fontFamily="ui-sans-serif, system-ui, sans-serif"
        letterSpacing="-0.3"
      >
        {bank.monogram}
      </text>
    </svg>
  );
};
