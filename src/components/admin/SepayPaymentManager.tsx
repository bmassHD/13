import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  DollarSign,
  ExternalLink,
  Eye,
  EyeOff,
  FlaskConical,
  KeyRound,
  Landmark,
  Link2,
  Mail,
  PlugZap,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Tag,
  Terminal,
  Ticket,
  Trash2,
  Users,
  Webhook,
  X,
} from 'lucide-react';
import type {
  PaymentOrder,
  SepayAdminConfig,
  SepayAuthType,
  SepayBankTemplate,
  SepayOrderStatus,
  SepayVoucherAppliesTo,
  SepayVoucherConfig,
  SepayVoucherDiscountType,
  SepayWebhookLog,
  UserProfile,
  VipPackageConfig,
} from '../../types';
import {
  adminMarkOrderPaid,
  buildClientSepayQrUrl,
  checkAdminPaymentOrder,
  createAdminBatchCustomPaymentOrders,
  deleteAdminPaymentOrder,
  deleteAdminWebhookLog,
  fetchAdminSepayState,
  formatVnd,
  normalizeSepayQrTemplate,
  runAdminSepaySandboxSuccess,
  runAdminSepayWebhookTest,
  saveAdminSepayConfig,
  testAdminSepayApiToken,
  type SepayWebhookTestResult,
} from '../../services/sepayService';
import type { SepayApiTokenTestResult } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';

interface SepayPaymentManagerProps {
  users: UserProfile[];
}

const SEPAY_BANKS = [
  { code: 'MBBank', name: 'MB Bank (Ngân hàng Quân Đội)' },
  { code: 'Vietcombank', name: 'Vietcombank (VCB)' },
  { code: 'Techcombank', name: 'Techcombank (TCB)' },
  { code: 'ACB', name: 'ACB (Ngân hàng Á Châu)' },
  { code: 'BIDV', name: 'BIDV' },
  { code: 'VietinBank', name: 'VietinBank' },
  { code: 'TPBank', name: 'TPBank' },
  { code: 'VPBank', name: 'VPBank' },
  { code: 'OCB', name: 'OCB' },
  { code: 'VIB', name: 'VIB' },
];

export const SepayPaymentManager: React.FC<SepayPaymentManagerProps> = ({ users }) => {
  const { isGmailConnected, sendNotificationEmailByEvent } = useAuth();
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [config, setConfig] = useState<SepayAdminConfig | null>(null);
  const [orders, setOrders] = useState<PaymentOrder[]>([]);
  const [webhooks, setWebhooks] = useState<SepayWebhookLog[]>([]);

  // Config form state
  const [enabled, setEnabled] = useState(true);
  const [bankCode, setBankCode] = useState('MBBank');
  const [bankName, setBankName] = useState('MB Bank (Ngân hàng Quân Đội)');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountHolder, setAccountHolder] = useState('');
  const [subAccount, setSubAccount] = useState('');
  const [orderPrefix, setOrderPrefix] = useState('TYT');
  const [orderSuffixMinLength, setOrderSuffixMinLength] = useState(2);
  const [orderSuffixMaxLength, setOrderSuffixMaxLength] = useState(8);
  const [webhookUrl, setWebhookUrl] = useState('https://tyt.slhd.id.vn/hooks/sepay-payment');
  const [qrTemplate, setQrTemplate] = useState<SepayBankTemplate>('compact');
  const [authType, setAuthType] = useState<SepayAuthType>('none');
  const [newApiKey, setNewApiKey] = useState('');
  const [newHmacSecret, setNewHmacSecret] = useState('');
  const [oauthClientId, setOauthClientId] = useState('');
  const [newOauthClientSecret, setNewOauthClientSecret] = useState('');
  const [newUserApiToken, setNewUserApiToken] = useState('');
  const [showUserApiToken, setShowUserApiToken] = useState(false);
  const [savingUserApiToken, setSavingUserApiToken] = useState(false);
  const [clearingUserApiToken, setClearingUserApiToken] = useState(false);
  const [testingApiToken, setTestingApiToken] = useState(false);
  const [apiTokenTestResult, setApiTokenTestResult] = useState<SepayApiTokenTestResult | null>(null);
  const [apiTokenTestError, setApiTokenTestError] = useState<string | null>(null);
  const [packages, setPackages] = useState<VipPackageConfig[]>([]);
  const [vouchers, setVouchers] = useState<SepayVoucherConfig[]>([]);
  const [savingVouchers, setSavingVouchers] = useState(false);
  const [editingVoucherId, setEditingVoucherId] = useState<string | null>(null);
  const [vCode, setVCode] = useState('');
  const [vName, setVName] = useState('');
  const [vDesc, setVDesc] = useState('');
  const [vDiscountType, setVDiscountType] = useState<SepayVoucherDiscountType>('percent');
  const [vDiscountValue, setVDiscountValue] = useState('20');
  const [vMaxDiscountVnd, setVMaxDiscountVnd] = useState('');
  const [vMinOrderAmountVnd, setVMinOrderAmountVnd] = useState('');
  const [vClaimStartTime, setVClaimStartTime] = useState('08:00');
  const [vClaimEndTime, setVClaimEndTime] = useState('22:00');
  const [vValidFrom, setVValidFrom] = useState('');
  const [vValidTo, setVValidTo] = useState('');
  const [vAppliesTo, setVAppliesTo] = useState<SepayVoucherAppliesTo>('all');
  const [vUsageLimit, setVUsageLimit] = useState('');
  const [vIsActive, setVIsActive] = useState(true);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  // Search & Filter state for Orders and Webhook Logs
  const [orderSearchQuery, setOrderSearchQuery] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | SepayOrderStatus>('all');
  const [webhookSearchQuery, setWebhookSearchQuery] = useState('');
  const [webhookStatusFilter, setWebhookStatusFilter] = useState<'all' | SepayWebhookLog['matchStatus']>('all');

  // Create custom order modal state (supports batch multi-select & select-all)
  const [createOrderOpen, setCreateOrderOpen] = useState(false);
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [selectedTargetUids, setSelectedTargetUids] = useState<string[]>([]);
  const [targetUserSearch, setTargetUserSearch] = useState('');
  const [targetUserFilter, setTargetUserFilter] = useState<'all' | 'unverified' | 'verified' | 'org'>('all');
  const [customOrderType, setCustomOrderType] = useState<'vip_package' | 'custom_order'>('custom_order');
  const [customPackageId, setCustomPackageId] = useState('account_verify');
  const [customPackageName, setCustomPackageName] = useState('Đơn hàng thanh toán tùy chỉnh');
  const [customAmountVnd, setCustomAmountVnd] = useState('50000');
  const [customDurationDays, setCustomDurationDays] = useState('365');
  const [customNote, setCustomNote] = useState('');
  const [sendGmailAfterBatch, setSendGmailAfterBatch] = useState(false);
  const [pendingBatchEmailOrders, setPendingBatchEmailOrders] = useState<PaymentOrder[] | null>(null);
  const [sendingBatchEmails, setSendingBatchEmails] = useState(false);

  const [previewQrOrder, setPreviewQrOrder] = useState<PaymentOrder | null>(null);
  const [checkingOrderCode, setCheckingOrderCode] = useState<string | null>(null);
  const [deletingOrderCode, setDeletingOrderCode] = useState<string | null>(null);
  const [deletingWebhookId, setDeletingWebhookId] = useState<string | null>(null);
  const [clearingWebhooks, setClearingWebhooks] = useState(false);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<
    | { type: 'order'; order: PaymentOrder }
    | { type: 'webhook'; log: SepayWebhookLog }
    | { type: 'clear_webhooks'; count: number }
    | null
  >(null);

  const [markingPaidCode, setMarkingPaidCode] = useState<string | null>(null);
  const [sandboxOrderCode, setSandboxOrderCode] = useState<string | null>(null);

  // Webhook Test Sender & Log Inspector state
  const [testSelectedOrderCode, setTestSelectedOrderCode] = useState<string>('');
  const [testTargetUrl, setTestTargetUrl] = useState<string>('https://tyt.slhd.id.vn/hooks/sepay-payment');
  const [testCode, setTestCode] = useState<string>('TYT972240');
  const [testAmountVnd, setTestAmountVnd] = useState<string>('20000');
  const [testGateway, setTestGateway] = useState<string>('MBBank');
  const [testAccountNumber, setTestAccountNumber] = useState<string>('00010302003');
  const [testTransferType, setTestTransferType] = useState<'in' | 'out'>('in');
  const [testReferenceCode, setTestReferenceCode] = useState<string>('FT26157480108281');
  const [testContent, setTestContent] = useState<string>(
    'MBVCB.14542146895.820387.TYT972240.CT tu 0891000650891 NGUYEN VAN A toi 00010302003 TRAM Y TE tai MB- Ma GD ACSP/ cr820387'
  );
  const [testRunningMode, setTestRunningMode] = useState<'internal' | 'http_url' | null>(null);
  const [testResult, setTestResult] = useState<SepayWebhookTestResult | null>(null);
  const [testInspectorTab, setTestInspectorTab] = useState<'outgoing' | 'response'>('outgoing');
  const [copiedTestPayload, setCopiedTestPayload] = useState(false);

  const resolvedWebhookPath = useMemo(() => {
    const raw = webhookUrl.trim();
    if (!raw) return '/hooks/sepay-payment';
    if (raw.startsWith('/')) return raw.split('?')[0].replace(/\/+$/, '') || '/hooks/sepay-payment';
    try {
      return new URL(raw).pathname.replace(/\/+$/, '') || '/hooks/sepay-payment';
    } catch {
      return '/hooks/sepay-payment';
    }
  }, [webhookUrl]);

  const webhook302RiskReason = useMemo(() => {
    const raw = webhookUrl.trim();
    if (!raw) return null;
    if (/^http:\/\//i.test(raw)) {
      return 'URL đang dùng http:// nên máy chủ có thể trả về HTTP 301/302 chuyển hướng sang https:// (SePay không tự đi theo redirect).';
    }
    if (/ais-(dev|pre).*\.run\.app/i.test(raw)) {
      return 'URL preview AI Studio (ais-dev/ais-pre) yêu cầu đăng nhập Google nên SePay gửi từ bên ngoài sẽ bị HTTP 302 về accounts.google.com.';
    }
    if (/(localhost|127\.0\.0\.1)/i.test(raw)) {
      return 'SePay từ Internet không thể gửi Webhook tới localhost/127.0.0.1. Hãy dùng tên miền HTTPS công khai.';
    }
    if (raw.startsWith('/')) {
      return 'Đang dùng đường dẫn tương đối — khi khai báo lên my.sepay.vn cần điền URL đầy đủ dạng https://ten-mien-chinh/hooks/sepay-payment.';
    }
    return null;
  }, [webhookUrl]);

  const loadState = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await fetchAdminSepayState();
      setConfig(data.config);
      setOrders(data.orders || []);
      setWebhooks(data.webhooks || []);
      setEnabled(Boolean(data.config.enabled));
      setBankCode(data.config.bankCode || 'MBBank');
      setBankName(data.config.bankName || 'MB Bank (Ngân hàng Quân Đội)');
      setAccountNumber(data.config.accountNumber || '');
      setAccountHolder(data.config.accountHolder || '');
      setSubAccount(data.config.subAccount || '');
      const cleanLoadedPrefix =
        String(data.config.orderPrefix || 'TYT')
          .toUpperCase()
          .replace(/[^A-Z]/g, '')
          .slice(0, 5) || 'TYT';
      setOrderPrefix(cleanLoadedPrefix);
      const minLen = Math.max(2, Math.min(8, Number(data.config.orderSuffixMinLength) || 2));
      const maxLen = Math.max(minLen, Math.min(8, Number(data.config.orderSuffixMaxLength) || 8));
      setOrderSuffixMinLength(minLen);
      setOrderSuffixMaxLength(maxLen);
      const loadedWebhookUrl = data.config.webhookUrl || 'https://tyt.slhd.id.vn/hooks/sepay-payment';
      setWebhookUrl(loadedWebhookUrl);
      setQrTemplate(normalizeSepayQrTemplate(data.config.qrTemplate));
      setAuthType(data.config.authType || 'none');
      setOauthClientId(data.config.oauthClientId || '');
      const loadedPackages = data.config.packages || [];
      setPackages(loadedPackages);
      setVouchers(data.config.vouchers || []);
      if (loadedPackages.length > 0) {
        const firstPkg = loadedPackages[0];
        setCustomPackageId(firstPkg.id);
        setCustomAmountVnd(String(firstPkg.priceVnd));
        setCustomDurationDays(String(firstPkg.durationDays));
      }
      if (!silent) {
        setTestTargetUrl(loadedWebhookUrl);
        setTestGateway(data.config.bankCode || 'MBBank');
        setTestAccountNumber(data.config.subAccount || data.config.accountNumber || '00010302003');
        const defaultCode = `${cleanLoadedPrefix}972240`;
        setTestCode(defaultCode);
        setTestAmountVnd(String(loadedPackages[0]?.priceVnd || 20000));
        setTestContent(
          `MBVCB.14542146895.820387.${defaultCode}.CT tu 0891000650891 KHACH HANG toi ${data.config.subAccount || data.config.accountNumber || '00010302003'} ${data.config.accountHolder || 'TRAM Y TE'} tai MB- Ma GD ACSP/ cr820387`
        );
      }
    } catch (err: any) {
      showToast('error', 'Không thể tải cấu hình SePay', err?.message || 'Vui lòng thử lại.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadState();
  }, []);

  const verifiedUidSet = useMemo(() => {
    const s = new Set<string>(config?.verifiedUids || []);
    users.forEach(u => {
      if (u.isVip) s.add(u.uid);
    });
    return s;
  }, [config?.verifiedUids, users]);

  const filteredTargetUsers = useMemo(() => {
    const q = targetUserSearch.trim().toLowerCase();
    return users.filter(u => {
      const isVerified = verifiedUidSet.has(u.uid);
      if (targetUserFilter === 'verified' && !isVerified) return false;
      if (targetUserFilter === 'unverified' && isVerified) return false;
      if (
        targetUserFilter === 'org' &&
        u.role !== 'organization' &&
        u.accountType !== 'organization' &&
        !u.organizationName
      ) {
        return false;
      }
      if (!q) return true;
      const hay = [u.organizationName, u.displayName, u.email, u.role, u.uid]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [users, targetUserSearch, targetUserFilter, verifiedUidSet]);

  useEffect(() => {
    if (createOrderOpen && selectedTargetUids.length === 0 && users.length > 0) {
      setSelectedTargetUids([users[0].uid]);
    }
  }, [createOrderOpen, selectedTargetUids.length, users]);

  const filteredOrders = useMemo(() => {
    const q = orderSearchQuery.trim().toLowerCase();
    return orders.filter(order => {
      if (orderStatusFilter !== 'all' && order.status !== orderStatusFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        order.orderCode,
        order.userName,
        order.userEmail,
        order.packageName,
        order.description,
        order.adminNote,
        order.sepayReferenceCode,
        order.sepayTransactionId !== undefined ? String(order.sepayTransactionId) : '',
        String(order.amountVnd),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [orders, orderSearchQuery, orderStatusFilter]);

  const filteredWebhooks = useMemo(() => {
    const q = webhookSearchQuery.trim().toLowerCase();
    return webhooks.filter(log => {
      if (webhookStatusFilter !== 'all' && log.matchStatus !== webhookStatusFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        log.sepayTransactionId ? String(log.sepayTransactionId) : '',
        log.matchedOrderCode,
        log.code,
        log.content,
        log.description,
        log.referenceCode,
        log.gateway,
        log.accountNumber,
        log.authMethod,
        String(log.transferAmount),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [webhooks, webhookSearchQuery, webhookStatusFilter]);

  const handleCopyWebhook = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 2000);
      showToast('success', 'Đã sao chép URL Webhook SePay');
    } catch {
      showToast('info', 'Webhook URL', webhookUrl);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPrefix = orderPrefix.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
    if (cleanPrefix.length < 2 || cleanPrefix.length > 5) {
      showToast('warning', 'Tiền tố không hợp lệ', 'Tiền tố phải gồm từ 2 đến 5 ký tự chữ cái (A-Z), ví dụ: TYT.');
      return;
    }
    setSavingConfig(true);
    try {
      const updated = await saveAdminSepayConfig({
        enabled,
        bankCode,
        bankName,
        accountNumber,
        accountHolder,
        subAccount,
        orderPrefix: cleanPrefix,
        orderSuffixMinLength,
        orderSuffixMaxLength,
        orderSuffixType: 'integer',
        webhookUrl,
        qrTemplate,
        authType,
        ...(newApiKey.trim() ? { apiKey: newApiKey.trim() } : {}),
        ...(newHmacSecret.trim() ? { hmacSecret: newHmacSecret.trim() } : {}),
        ...(oauthClientId.trim() ? { oauthClientId: oauthClientId.trim() } : {}),
        ...(newOauthClientSecret.trim() ? { oauthClientSecret: newOauthClientSecret.trim() } : {}),
        ...(newUserApiToken.trim() ? { userApiToken: newUserApiToken.trim() } : {}),
        packages,
        vouchers,
      });
      setConfig(updated);
      setQrTemplate(normalizeSepayQrTemplate(updated.qrTemplate));
      setOrderPrefix(updated.orderPrefix);
      setOrderSuffixMinLength(updated.orderSuffixMinLength || 2);
      setOrderSuffixMaxLength(updated.orderSuffixMaxLength || 8);
      setOauthClientId(updated.oauthClientId || '');
      setNewApiKey('');
      setNewHmacSecret('');
      setNewOauthClientSecret('');
      setNewUserApiToken('');
      await loadState(true);
      showToast('success', 'Đã lưu cấu hình SePay, Giá Verify & Voucher');
    } catch (err: any) {
      showToast('error', 'Lưu cấu hình thất bại', err?.message);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveUserApiTokenOnly = async () => {
    const token = newUserApiToken.trim();
    if (!token) {
      showToast('warning', 'Chưa nhập Token', 'Vui lòng dán API Key từ my.sepay.vn/companyapi trước khi lưu.');
      return;
    }
    setSavingUserApiToken(true);
    setApiTokenTestError(null);
    try {
      const updated = await saveAdminSepayConfig({
        enabled,
        bankCode,
        bankName,
        accountNumber,
        accountHolder,
        subAccount,
        orderPrefix: orderPrefix.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5) || 'TYT',
        orderSuffixMinLength,
        orderSuffixMaxLength,
        orderSuffixType: 'integer',
        webhookUrl,
        qrTemplate,
        authType,
        ...(oauthClientId.trim() ? { oauthClientId: oauthClientId.trim() } : {}),
        userApiToken: token,
        packages,
        vouchers,
      });
      setConfig(updated);
      setNewUserApiToken('');
      setShowUserApiToken(false);
      await loadState(true);
      showToast('success', 'Đã lưu API Access Token SePay trên máy chủ');
    } catch (err: any) {
      showToast('error', 'Lưu API Access Token thất bại', err?.message);
    } finally {
      setSavingUserApiToken(false);
    }
  };

  const handleClearUserApiToken = async () => {
    setClearingUserApiToken(true);
    setApiTokenTestError(null);
    try {
      const updated = await saveAdminSepayConfig({
        enabled,
        bankCode,
        bankName,
        accountNumber,
        accountHolder,
        subAccount,
        orderPrefix: orderPrefix.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5) || 'TYT',
        orderSuffixMinLength,
        orderSuffixMaxLength,
        orderSuffixType: 'integer',
        webhookUrl,
        qrTemplate,
        authType,
        ...(oauthClientId.trim() ? { oauthClientId: oauthClientId.trim() } : {}),
        clearUserApiToken: true,
        packages,
        vouchers,
      });
      setConfig(updated);
      setApiTokenTestResult(null);
      await loadState(true);
      showToast('info', 'Đã xóa API Access Token đã lưu trên máy chủ');
    } catch (err: any) {
      showToast('error', 'Xóa Token thất bại', err?.message);
    } finally {
      setClearingUserApiToken(false);
    }
  };

  const handleTestApiToken = async () => {
    setTestingApiToken(true);
    setApiTokenTestError(null);
    try {
      const res = await testAdminSepayApiToken(newUserApiToken.trim() || undefined);
      setApiTokenTestResult(res);
      showToast('success', 'Kết nối SePay API Access thành công', res.message);
    } catch (err: any) {
      const msg = err?.message || 'Không thể kiểm tra kết nối SePay API Access.';
      setApiTokenTestResult(null);
      setApiTokenTestError(msg);
      showToast('error', 'Kiểm tra kết nối SePay thất bại', msg);
    } finally {
      setTestingApiToken(false);
    }
  };

  const handleApplyBankAccountFromSepay = (acc: SepayApiTokenTestResult['bankAccounts'][number]) => {
    const rawBank = `${acc.bankCode} ${acc.bankName}`.toLowerCase();
    const matched = SEPAY_BANKS.find(
      b =>
        rawBank.includes(b.code.toLowerCase()) ||
        b.name.toLowerCase().includes((acc.bankCode || '').toLowerCase())
    );
    if (matched) {
      setBankCode(matched.code);
      setBankName(matched.name);
    } else if (acc.bankCode) {
      setBankCode(acc.bankCode);
      setBankName(acc.bankName || acc.bankCode);
    }
    if (acc.accountNumber) setAccountNumber(acc.accountNumber);
    if (acc.accountHolder) setAccountHolder(acc.accountHolder.toUpperCase());
    showToast(
      'success',
      'Đã điền thông tin tài khoản ngân hàng',
      `${acc.bankCode || matched?.code || ''} · ${acc.accountNumber}. Nhớ bấm "Lưu toàn bộ cấu hình SePay" để lưu lại.`
    );
  };

  const handlePackageFieldChange = (
    idx: number,
    field: keyof VipPackageConfig,
    value: string | number | boolean | string[]
  ) => {
    setPackages(prev =>
      prev.map((pkg, i) => (i === idx ? { ...pkg, [field]: value } : pkg))
    );
  };

  const resetVoucherForm = () => {
    setEditingVoucherId(null);
    setVCode('');
    setVName('');
    setVDesc('');
    setVDiscountType('percent');
    setVDiscountValue('20');
    setVMaxDiscountVnd('');
    setVMinOrderAmountVnd('');
    setVClaimStartTime('08:00');
    setVClaimEndTime('22:00');
    setVValidFrom('');
    setVValidTo('');
    setVAppliesTo('all');
    setVUsageLimit('');
    setVIsActive(true);
  };

  const persistVouchersList = async (nextList: SepayVoucherConfig[], successMsg: string) => {
    setSavingVouchers(true);
    try {
      const updated = await saveAdminSepayConfig({
        enabled,
        bankCode,
        bankName,
        accountNumber,
        accountHolder,
        subAccount,
        orderPrefix: orderPrefix.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5) || 'TYT',
        orderSuffixMinLength,
        orderSuffixMaxLength,
        orderSuffixType: 'integer',
        webhookUrl,
        qrTemplate,
        authType,
        ...(oauthClientId.trim() ? { oauthClientId: oauthClientId.trim() } : {}),
        packages,
        vouchers: nextList,
      });
      setConfig(updated);
      setVouchers(updated.vouchers || nextList);
      showToast('success', successMsg);
    } catch (err: any) {
      showToast('error', 'Không thể lưu Voucher', err?.message);
    } finally {
      setSavingVouchers(false);
    }
  };

  const handleSaveVoucherItem = async () => {
    const cleanCode = vCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
    if (cleanCode.length < 2) {
      showToast('warning', 'Mã Voucher phải có ít nhất 2 ký tự (A-Z, 0-9).');
      return;
    }
    if (!vName.trim()) {
      showToast('warning', 'Vui lòng nhập tên ưu đãi (Voucher).');
      return;
    }
    const rawVal = Math.round(Number(vDiscountValue) || 0);
    if (rawVal <= 0) {
      showToast('warning', 'Giá trị giảm phải lớn hơn 0.');
      return;
    }
    if (vDiscountType === 'percent' && (rawVal < 1 || rawVal > 99)) {
      showToast('warning', 'Phần trăm giảm giá hợp lệ từ 1% đến 99%.');
      return;
    }
    const duplicate = vouchers.find(v => v.code === cleanCode && v.id !== editingVoucherId);
    if (duplicate) {
      showToast('warning', `Mã voucher ${cleanCode} đã tồn tại.`);
      return;
    }

    const nextItem: SepayVoucherConfig = {
      id: editingVoucherId || `voucher_${cleanCode.toLowerCase()}_${Date.now().toString(36)}`,
      code: cleanCode,
      name: vName.trim(),
      description: vDesc.trim(),
      discountType: vDiscountType,
      discountValue:
        vDiscountType === 'percent'
          ? Math.max(1, Math.min(99, rawVal))
          : Math.max(1000, rawVal),
      ...(vDiscountType === 'percent' && Number(vMaxDiscountVnd) > 0
        ? { maxDiscountVnd: Math.max(1000, Math.round(Number(vMaxDiscountVnd))) }
        : {}),
      ...(Number(vMinOrderAmountVnd) > 0
        ? { minOrderAmountVnd: Math.round(Number(vMinOrderAmountVnd)) }
        : {}),
      claimStartTime: vClaimStartTime || '00:00',
      claimEndTime: vClaimEndTime || '23:59',
      ...(vValidFrom ? { validFrom: vValidFrom } : {}),
      ...(vValidTo ? { validTo: vValidTo } : {}),
      appliesTo: vAppliesTo,
      ...(Number(vUsageLimit) > 0 ? { usageLimit: Math.round(Number(vUsageLimit)) } : {}),
      isActive: vIsActive,
    };

    const nextList = editingVoucherId
      ? vouchers.map(v => (v.id === editingVoucherId ? nextItem : v))
      : [nextItem, ...vouchers];

    await persistVouchersList(
      nextList,
      editingVoucherId ? `Đã cập nhật Voucher ${cleanCode}` : `Đã tạo Voucher mới ${cleanCode}`
    );
    resetVoucherForm();
  };

  const handleEditVoucher = (v: SepayVoucherConfig) => {
    setEditingVoucherId(v.id);
    setVCode(v.code);
    setVName(v.name);
    setVDesc(v.description || '');
    setVDiscountType(v.discountType);
    setVDiscountValue(String(v.discountValue));
    setVMaxDiscountVnd(v.maxDiscountVnd ? String(v.maxDiscountVnd) : '');
    setVMinOrderAmountVnd(v.minOrderAmountVnd ? String(v.minOrderAmountVnd) : '');
    setVClaimStartTime(v.claimStartTime || '00:00');
    setVClaimEndTime(v.claimEndTime || '23:59');
    setVValidFrom(v.validFrom || '');
    setVValidTo(v.validTo || '');
    setVAppliesTo(v.appliesTo || 'all');
    setVUsageLimit(v.usageLimit ? String(v.usageLimit) : '');
    setVIsActive(v.isActive !== false);
  };

  const handleToggleVoucherActive = async (v: SepayVoucherConfig) => {
    const nextList = vouchers.map(item =>
      item.id === v.id ? { ...item, isActive: !item.isActive } : item
    );
    await persistVouchersList(
      nextList,
      `Đã ${v.isActive ? 'tạm ngưng' : 'kích hoạt'} Voucher ${v.code}`
    );
  };

  const handleDeleteVoucher = async (v: SepayVoucherConfig) => {
    const nextList = vouchers.filter(item => item.id !== v.id);
    await persistVouchersList(nextList, `Đã xóa Voucher ${v.code}`);
    if (editingVoucherId === v.id) resetVoucherForm();
  };

  const toggleTargetUid = (uid: string) => {
    setSelectedTargetUids(prev =>
      prev.includes(uid) ? prev.filter(id => id !== uid) : [...prev, uid]
    );
  };

  const handleCreateCustomOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = Math.max(1000, Math.round(Number(customAmountVnd) || 0));
    const targets = selectedTargetUids
      .map(uid => users.find(u => u.uid === uid))
      .filter((u): u is UserProfile => Boolean(u))
      .map(u => ({
        uid: u.uid,
        userName: (u.organizationName || u.displayName || u.email || 'Khách hàng').trim(),
        userEmail: u.email || undefined,
      }));

    if (targets.length === 0) {
      showToast('warning', 'Vui lòng chọn ít nhất 1 tài khoản nhận đơn');
      return;
    }
    setCreatingOrder(true);
    try {
      const res = await createAdminBatchCustomPaymentOrders({
        targets,
        packageId: customOrderType === 'vip_package' ? customPackageId : 'custom_order',
        packageName: customPackageName.trim(),
        orderType: customOrderType,
        amountVnd: amountNum,
        durationDays: Math.max(0, Math.round(Number(customDurationDays) || 0)),
        adminNote: customNote.trim() || undefined,
      });
      showToast(
        'success',
        `Đã tạo ${res.count} đơn hàng cấu hình số tiền riêng (${formatVnd(amountNum)}/đơn)`
      );
      setCreateOrderOpen(false);
      setCustomNote('');
      await loadState(true);
      if (sendGmailAfterBatch && isGmailConnected && res.orders.length > 0) {
        setPendingBatchEmailOrders(res.orders);
      }
    } catch (err: any) {
      showToast('error', 'Không thể tạo đơn hàng', err?.message);
    } finally {
      setCreatingOrder(false);
    }
  };

  const handleConfirmSendBatchEmails = async () => {
    if (!pendingBatchEmailOrders || pendingBatchEmailOrders.length === 0) return;
    setSendingBatchEmails(true);
    let okCount = 0;
    try {
      for (const ord of pendingBatchEmailOrders) {
        if (!ord.userEmail) continue;
        const r = await sendNotificationEmailByEvent(
          'custom_order_created',
          {
            uid: ord.uid,
            userName: ord.userName,
            userEmail: ord.userEmail,
            orderCode: ord.orderCode,
            packageName: ord.packageName,
            amount: formatVnd(ord.amountVnd),
            description: ord.adminNote || ord.description,
          },
          { userEmail: ord.userEmail }
        );
        if (r.sent) okCount++;
      }
      showToast('success', `Đã gửi thông báo Gmail thành công cho ${okCount}/${pendingBatchEmailOrders.length} đơn hàng.`);
      setPendingBatchEmailOrders(null);
    } catch (err: any) {
      showToast('error', 'Lỗi gửi Gmail thông báo đơn hàng', err?.message);
    } finally {
      setSendingBatchEmails(false);
    }
  };

  const handleManualMarkPaid = async (orderCode: string) => {
    setMarkingPaidCode(orderCode);
    try {
      const updated = await adminMarkOrderPaid(orderCode);
      setOrders(prev => prev.map(o => (o.orderCode === orderCode ? updated : o)));
      showToast('success', `Đã xác nhận thanh toán thủ công đơn ${orderCode}`);
      await loadState(true);
    } catch (err: any) {
      showToast('error', 'Không thể xác nhận thanh toán', err?.message);
    } finally {
      setMarkingPaidCode(null);
    }
  };

  const handleCheckOrderPayment = async (orderCode: string) => {
    setCheckingOrderCode(orderCode);
    try {
      const res = await checkAdminPaymentOrder(orderCode);
      setOrders(prev => prev.map(o => (o.orderCode === orderCode ? res.order : o)));
      if (res.paid) {
        showToast('success', `Đơn ${orderCode} đã thanh toán!`, res.message);
      } else if (res.matched) {
        showToast('warning', `Đối soát đơn ${orderCode}`, res.message);
      } else {
        showToast('info', `Kiểm tra đơn ${orderCode}`, res.message);
      }
      await loadState(true);
    } catch (err: any) {
      showToast('error', `Kiểm tra đơn ${orderCode} thất bại`, err?.message);
    } finally {
      setCheckingOrderCode(null);
    }
  };

  const handleSandboxOrderSuccess = async (orderCode: string) => {
    setSandboxOrderCode(orderCode);
    try {
      const res = await runAdminSepaySandboxSuccess(orderCode);
      setOrders(prev => prev.map(o => (o.orderCode === orderCode ? res.order : o)));
      showToast('success', `Sandbox thành công đơn ${orderCode}`, 'Đã đánh dấu thanh toán và kích hoạt Verify.');
      await loadState(true);
    } catch (err: any) {
      showToast('error', `Sandbox đơn ${orderCode} thất bại`, err?.message);
    } finally {
      setSandboxOrderCode(null);
    }
  };

  const handleSelectTestOrder = (selectedCode: string) => {
    setTestSelectedOrderCode(selectedCode);
    if (!selectedCode) {
      const sampleCode = `${(orderPrefix || 'TYT').toUpperCase()}972240`;
      setTestCode(sampleCode);
      setTestAmountVnd(String(packages[0]?.priceVnd || 20000));
      setTestContent(
        `MBVCB.14542146895.820387.${sampleCode}.CT tu 0891000650891 KHACH HANG toi ${testAccountNumber || subAccount || accountNumber || '00010302003'} ${accountHolder || 'TRAM Y TE'} tai MB- Ma GD ACSP/ cr820387`
      );
      return;
    }
    const found = orders.find(o => o.orderCode === selectedCode);
    if (found) {
      setTestCode(found.orderCode);
      setTestAmountVnd(String(found.amountVnd));
      setTestContent(
        `MBVCB.14542146895.820387.${found.orderCode}.CT tu 0891000650891 ${found.userName || 'KHACH HANG'} toi ${testAccountNumber || subAccount || accountNumber || '00010302003'} ${accountHolder || 'TRAM Y TE'} tai MB- Ma GD ACSP/ cr820387`
      );
    }
  };

  const handleRunWebhookTest = async (deliveryMode: 'internal' | 'http_url') => {
    setTestRunningMode(deliveryMode);
    try {
      const result = await runAdminSepayWebhookTest({
        deliveryMode,
        targetUrl: testTargetUrl.trim() || webhookUrl.trim(),
        orderCode: testSelectedOrderCode || undefined,
        gateway: testGateway.trim() || bankCode,
        accountNumber: testAccountNumber.trim() || subAccount || accountNumber,
        subAccount: subAccount.trim() || null,
        code: testCode.trim() || null,
        content: testContent.trim(),
        transferType: testTransferType,
        transferAmount: Math.max(0, Math.round(Number(testAmountVnd) || 0)),
        referenceCode: testReferenceCode.trim() || undefined,
      });
      setTestResult(result);
      setTestInspectorTab(result.statusCode >= 300 || result.diagnosticHint ? 'response' : 'outgoing');
      if (result.statusCode >= 200 && result.statusCode < 300) {
        showToast(
          'success',
          `Gửi thử thành công (${result.statusCode} · ${result.durationMs.toFixed(1)}ms)`,
          deliveryMode === 'http_url'
            ? `Endpoint ${result.targetHost} đã tiếp nhận POST hợp lệ.`
            : 'Xác thực & xử lý webhook nội bộ thành công.'
        );
      } else if (result.statusCode >= 300 && result.statusCode < 400) {
        showToast(
          'warning',
          `Endpoint bị chuyển hướng HTTP ${result.statusCode}`,
          result.redirectLocation
            ? `Chuyển hướng tới: ${result.redirectLocation}`
            : 'SePay sẽ báo thất bại nếu nhận HTTP 302.'
        );
      } else {
        showToast('error', `Webhook trả về HTTP ${result.statusCode}`, result.diagnosticHint || undefined);
      }
      await loadState(true);
    } catch (err: any) {
      showToast('error', 'Gửi thử Webhook thất bại', err?.message || 'Vui lòng kiểm tra lại cấu hình.');
    } finally {
      setTestRunningMode(null);
    }
  };


  const handleConfirmDelete = async () => {
    if (!confirmDeleteTarget) return;
    if (confirmDeleteTarget.type === 'order') {
      const code = confirmDeleteTarget.order.orderCode;
      setDeletingOrderCode(code);
      try {
        await deleteAdminPaymentOrder(code);
        setOrders(prev => prev.filter(o => o.orderCode !== code));
        if (previewQrOrder?.orderCode === code) {
          setPreviewQrOrder(null);
        }
        showToast('success', `Đã xóa đơn hàng ${code}`);
        setConfirmDeleteTarget(null);
      } catch (err: any) {
        showToast('error', `Không thể xóa đơn hàng ${code}`, err?.message);
      } finally {
        setDeletingOrderCode(null);
      }
      return;
    }

    if (confirmDeleteTarget.type === 'webhook') {
      const logId = confirmDeleteTarget.log.id;
      setDeletingWebhookId(logId);
      try {
        await deleteAdminWebhookLog({ id: logId });
        setWebhooks(prev => prev.filter(w => w.id !== logId));
        showToast('success', 'Đã xóa bản ghi nhật ký SePay Webhook');
        setConfirmDeleteTarget(null);
      } catch (err: any) {
        showToast('error', 'Không thể xóa nhật ký webhook', err?.message);
      } finally {
        setDeletingWebhookId(null);
      }
      return;
    }

    if (confirmDeleteTarget.type === 'clear_webhooks') {
      setClearingWebhooks(true);
      try {
        await deleteAdminWebhookLog({ clearAll: true });
        setWebhooks([]);
        showToast('success', 'Đã xóa toàn bộ nhật ký SePay Webhook');
        setConfirmDeleteTarget(null);
      } catch (err: any) {
        showToast('error', 'Không thể xóa nhật ký webhook', err?.message);
      } finally {
        setClearingWebhooks(false);
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="p-5 sm:p-6 rounded-2xl bg-gradient-to-r from-slate-900 via-emerald-950 to-teal-900 text-white shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-emerald-300">
            <Webhook className="w-4 h-4" />
            <span>Tích hợp SePay Webhooks · VietQR · Verify Tài Khoản</span>
          </div>
          <h2 className="text-lg sm:text-xl font-extrabold">
            Cổng Thanh Toán SePay &amp; Cấu Hình Số Tiền Đơn Hàng
          </h2>
          <p className="text-xs text-slate-300 max-w-2xl">
            Nhận biến động số dư ngân hàng theo thời gian thực qua Webhook, tùy chỉnh số tiền từng đơn hàng và tự động kích hoạt trạng thái Verify (Tick Xanh) cho tài khoản.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadState()}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới dữ liệu</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (selectedTargetUids.length === 0 && users.length > 0) {
                setSelectedTargetUids([users[0].uid]);
              }
              setCreateOrderOpen(true);
            }}
            className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Tạo đơn hàng cấu hình số tiền</span>
          </button>
        </div>
      </div>

      {/* Config Form: Webhook + Bank + VIP Packages */}
      <form onSubmit={handleSaveConfig} className="space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Webhook & Auth Card */}
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Webhook className="w-5 h-5 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  1. Endpoint Webhook &amp; Bảo Mật SePay
                </h3>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={e => setEnabled(e.target.checked)}
                  className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                />
                <span className={enabled ? 'text-emerald-600' : 'text-rose-600'}>
                  {enabled ? 'Đang bật SePay' : 'Đang tạm tắt'}
                </span>
              </label>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Webhook URL nhận POST từ SePay (Có thể tùy chỉnh)
                  </label>
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    {typeof window !== 'undefined' && (
                      <button
                        type="button"
                        onClick={() => setWebhookUrl(`${window.location.origin}${resolvedWebhookPath}`)}
                        className="text-sky-600 dark:text-sky-400 hover:underline font-semibold cursor-pointer"
                      >
                        Dùng domain hiện tại
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          const base = new URL(webhookUrl).origin;
                          setWebhookUrl(`${base}/api/sepay/webhook-hook`);
                        } catch {
                          const base =
                            typeof window !== 'undefined' ? window.location.origin : 'https://tyt.slhd.id.vn';
                          setWebhookUrl(`${base}/api/sepay/webhook-hook`);
                        }
                      }}
                      className="text-violet-600 dark:text-violet-400 hover:underline font-semibold cursor-pointer"
                    >
                      Dùng /api/sepay/webhook-hook
                    </button>
                    <button
                      type="button"
                      onClick={() => setWebhookUrl('https://tyt.slhd.id.vn/hooks/sepay-payment')}
                      className="text-emerald-600 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
                    >
                      Đặt mặc định
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={webhookUrl}
                    onChange={e => setWebhookUrl(e.target.value)}
                    placeholder="https://ten-mien-cua-ban/hooks/sepay-payment hoặc /hooks/ten-tuy-chinh"
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono text-emerald-700 dark:text-emerald-300 font-semibold"
                  />
                  <button
                    type="button"
                    onClick={handleCopyWebhook}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                    title="Sao chép URL Webhook"
                  >
                    {copiedWebhook ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>Sao chép</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                  Khai báo URL này trong <a href="https://my.sepay.vn" target="_blank" rel="noreferrer" className="text-emerald-600 hover:underline inline-flex items-center gap-0.5">my.sepay.vn <ExternalLink className="w-3 h-3" /></a> · Sự kiện: Tiền vào (in). Server mở route POST tại <strong className="font-mono text-slate-700 dark:text-slate-200">{resolvedWebhookPath}</strong> và <strong className="font-mono text-slate-700 dark:text-slate-200">/api/sepay/webhook-hook</strong>.
                </p>
                <div
                  className={`mt-2 p-2.5 rounded-xl border text-[11px] leading-relaxed flex items-start gap-2 ${
                    webhook302RiskReason
                      ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                      : 'bg-sky-50/70 dark:bg-sky-950/20 border-sky-200 dark:border-sky-800/70 text-sky-800 dark:text-sky-300'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    {webhook302RiskReason ? (
                      <>
                        <strong>Cảnh báo lỗi HTTP 302:</strong> {webhook302RiskReason}
                      </>
                    ) : (
                      <>
                        <strong>Lưu ý tránh lỗi HTTP 302 trên SePay:</strong> SePay không tự đi theo redirect (301/302/308). Hãy đảm bảo tên miền khai báo trên my.sepay.vn là URL HTTPS cuối cùng (không redirect <span className="font-mono">http→https</span>, <span className="font-mono">www↔apex</span>, không trỏ vào URL preview Google <span className="font-mono">ais-dev</span> và không bật Vercel Deployment Protection).
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Kiểu xác thực Webhook
                </label>
                <select
                  value={authType}
                  onChange={e => setAuthType(e.target.value as SepayAuthType)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-semibold"
                >
                  <option value="none">Không xác thực (Chỉ dùng thử nghiệm)</option>
                  <option value="api_key">API Key (Authorization: Apikey YOUR_API_KEY)</option>
                  <option value="hmac_sha256">HMAC-SHA256 (X-SePay-Signature + X-SePay-Timestamp)</option>
                  <option value="oauth2">OAuth 2.0 (Bearer Token · Client Credentials)</option>
                </select>
                <div className="mt-1.5 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  {authType === 'none' && (
                    <span>Không kiểm tra header bảo mật khi nhận POST. Chỉ nên dùng khi kiểm thử nội bộ.</span>
                  )}
                  {authType === 'api_key' && (
                    <span>
                      Kiểm tra chính xác header <code className="font-mono font-bold text-emerald-700 dark:text-emerald-300">Authorization: Apikey YOUR_API_KEY</code> bằng so sánh constant-time theo chuẩn SePay.
                    </span>
                  )}
                  {authType === 'hmac_sha256' && (
                    <span>
                      Kiểm tra chính xác cặp header <code className="font-mono font-bold text-emerald-700 dark:text-emerald-300">X-SePay-Signature: sha256=&#123;hex&#125;</code> và <code className="font-mono font-bold text-emerald-700 dark:text-emerald-300">X-SePay-Timestamp</code> (chênh lệch ≤ 300s) ký trên chuỗi <code className="font-mono">&#123;timestamp&#125;.&#123;raw_body&#125;</code>.
                    </span>
                  )}
                  {authType === 'oauth2' && (
                    <span>
                      SePay gọi <code className="font-mono font-bold text-emerald-700 dark:text-emerald-300">POST /oauth/token</code> (<span className="font-mono">grant_type=client_credentials</span>) để lấy Bearer Token, sau đó gửi webhook kèm header <code className="font-mono font-bold text-emerald-700 dark:text-emerald-300">Authorization: Bearer &#123;access_token&#125;</code>.
                    </span>
                  )}
                </div>
              </div>

              {/* Tiền tố & Hậu tố mã thanh toán khớp SePay */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
                  <div className="sm:col-span-4">
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Tiền tố
                    </label>
                    <input
                      type="text"
                      value={orderPrefix}
                      onChange={e => setOrderPrefix(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5))}
                      placeholder="TYT"
                      maxLength={5}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono uppercase font-bold"
                    />
                    <span className="block text-[10px] text-slate-500 mt-1">
                      2–5 ký tự chữ cái
                    </span>
                  </div>

                  <div className="sm:col-span-8">
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Hậu tố
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <select
                          value={orderSuffixMinLength}
                          onChange={e => {
                            const nextMin = Number(e.target.value);
                            setOrderSuffixMinLength(nextMin);
                            if (orderSuffixMaxLength < nextMin) {
                              setOrderSuffixMaxLength(nextMin);
                            }
                          }}
                          className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                          title="Số ký tự hậu tố tối thiểu"
                        >
                          {[2, 3, 4, 5, 6, 7, 8].map(n => (
                            <option key={n} value={n}>
                              Từ {n} ký tự
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <select
                          value={orderSuffixMaxLength}
                          onChange={e => setOrderSuffixMaxLength(Number(e.target.value))}
                          className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                          title="Số ký tự hậu tố tối đa"
                        >
                          {[2, 3, 4, 5, 6, 7, 8]
                            .filter(n => n >= orderSuffixMinLength)
                            .map(n => (
                              <option key={n} value={n}>
                                Đến {n} ký tự
                              </option>
                            ))}
                        </select>
                      </div>
                      <div className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900/70 font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center">
                        Số nguyên
                      </div>
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Ví dụ: <strong className="font-mono text-slate-700 dark:text-slate-200">{(orderPrefix || 'TYT').toLowerCase()}{'1'.repeat(orderSuffixMaxLength)}</strong>
                  </span>
                  <span>
                    Mã đơn sinh ra: <strong className="font-mono text-emerald-700 dark:text-emerald-300">{(orderPrefix || 'TYT').toUpperCase()}{'1'.repeat(orderSuffixMaxLength)}</strong>
                  </span>
                </div>
              </div>

              {authType === 'api_key' && (
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center justify-between">
                    <span>SePay API Key {config?.hasApiKey ? `(Hiện có: ${config.apiKeyMasked})` : ''}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const bytes = new Uint8Array(24);
                        crypto.getRandomValues(bytes);
                        const generated = 'sepay_key_' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
                        setNewApiKey(generated);
                        void navigator.clipboard?.writeText(generated).catch(() => {});
                        showToast('info', 'Đã tạo & sao chép API Key mới', 'Nhớ bấm Lưu cấu hình và dán khóa này vào my.sepay.vn.');
                      }}
                      className="text-[11px] text-emerald-600 hover:underline font-bold cursor-pointer"
                    >
                      Tạo khóa ngẫu nhiên
                    </button>
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={newApiKey}
                      onChange={e => setNewApiKey(e.target.value)}
                      placeholder={config?.hasApiKey ? 'Nhập khóa mới để thay thế (để trống giữ nguyên)' : 'Nhập API Key cấu hình trên my.sepay.vn'}
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                    />
                  </div>
                </div>
              )}

              {authType === 'hmac_sha256' && (
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center justify-between">
                    <span>SePay HMAC Secret {config?.hasHmacSecret ? `(Hiện có: ${config.hmacSecretMasked})` : ''}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const bytes = new Uint8Array(32);
                        crypto.getRandomValues(bytes);
                        const generated = 'whsec_' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
                        setNewHmacSecret(generated);
                        void navigator.clipboard?.writeText(generated).catch(() => {});
                        showToast('info', 'Đã tạo & sao chép HMAC Secret mới', 'Nhớ bấm Lưu cấu hình và dán secret này vào my.sepay.vn.');
                      }}
                      className="text-[11px] text-emerald-600 hover:underline font-bold cursor-pointer"
                    >
                      Tạo Secret ngẫu nhiên
                    </button>
                  </label>
                  <div className="relative">
                    <ShieldCheck className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={newHmacSecret}
                      onChange={e => setNewHmacSecret(e.target.value)}
                      placeholder={config?.hasHmacSecret ? 'Nhập secret mới để thay thế (để trống giữ nguyên)' : 'Nhập HMAC Secret Key từ SePay'}
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                    />
                  </div>
                </div>
              )}

              {authType === 'oauth2' && (
                <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/20 space-y-2.5">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        OAuth 2.0 Token Endpoint (Khai báo trên SePay)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const tokenUrl = (() => {
                            try {
                              return `${new URL(webhookUrl).origin}/oauth/token`;
                            } catch {
                              return 'https://tyt.slhd.id.vn/oauth/token';
                            }
                          })();
                          void navigator.clipboard?.writeText(tokenUrl).catch(() => {});
                          showToast('success', 'Đã sao chép OAuth Token URL', tokenUrl);
                        }}
                        className="text-[11px] text-emerald-600 hover:underline font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Sao chép Token URL</span>
                      </button>
                    </div>
                    <div className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px] text-emerald-700 dark:text-emerald-300 break-all">
                      {(() => {
                        try {
                          return `${new URL(webhookUrl).origin}/oauth/token`;
                        } catch {
                          return 'https://tyt.slhd.id.vn/oauth/token';
                        }
                      })()}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Client ID
                      </label>
                      <input
                        type="text"
                        value={oauthClientId}
                        onChange={e => setOauthClientId(e.target.value)}
                        placeholder="Ví dụ: sepay_tyt_client"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center justify-between">
                        <span>Client Secret {config?.hasOauthClientSecret ? `(${config.oauthClientSecretMasked})` : ''}</span>
                        <button
                          type="button"
                          onClick={() => {
                            const bytes = new Uint8Array(24);
                            crypto.getRandomValues(bytes);
                            const generated = 'sec_' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
                            if (!oauthClientId.trim()) {
                              setOauthClientId(`sepay_${(orderPrefix || 'TYT').toLowerCase()}_webhook`);
                            }
                            setNewOauthClientSecret(generated);
                            void navigator.clipboard?.writeText(generated).catch(() => {});
                            showToast('info', 'Đã tạo & sao chép Client Secret', 'Nhớ bấm Lưu cấu hình trước khi test kết nối từ SePay.');
                          }}
                          className="text-[11px] text-emerald-600 hover:underline font-bold cursor-pointer"
                        >
                          Tạo ngẫu nhiên
                        </button>
                      </label>
                      <input
                        type="text"
                        value={newOauthClientSecret}
                        onChange={e => setNewOauthClientSecret(e.target.value)}
                        placeholder={config?.hasOauthClientSecret ? 'Nhập secret mới để thay thế' : 'Nhập OAuth Client Secret'}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Bank & VietQR Card */}
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <Landmark className="w-5 h-5 text-sky-600" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                2. Tài Khoản Ngân Hàng Liên Kết &amp; Mẫu QR SePay
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Ngân hàng nhận tiền
                </label>
                <select
                  value={bankCode}
                  onChange={e => {
                    const code = e.target.value;
                    setBankCode(code);
                    const found = SEPAY_BANKS.find(b => b.code === code);
                    if (found) setBankName(found.name);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-semibold"
                >
                  {SEPAY_BANKS.map(b => (
                    <option key={b.code} value={b.code}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Số tài khoản ngân hàng (hoặc VA)
                </label>
                <input
                  type="text"
                  value={accountNumber}
                  onChange={e => setAccountNumber(e.target.value)}
                  placeholder="0399998888"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono font-bold"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Tên chủ tài khoản
                </label>
                <input
                  type="text"
                  value={accountHolder}
                  onChange={e => setAccountHolder(e.target.value.toUpperCase())}
                  placeholder="TRAM Y TE CO SO SLHD"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 uppercase font-semibold"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Tài khoản ảo / Sub-Account (tuỳ chọn)
                </label>
                <input
                  type="text"
                  value={subAccount}
                  onChange={e => setSubAccount(e.target.value)}
                  placeholder="Để trống nếu không dùng VA"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
              </div>

              <div className="sm:col-span-2 space-y-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Giao diện VietQR SePay (`qr.sepay.vn`)
                  </label>
                  <select
                    value={qrTemplate}
                    onChange={e => setQrTemplate(normalizeSepayQrTemplate(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="compact">compact — Khung gọn kèm logo VietQR, Ngân hàng &amp; SePay (540×540)</option>
                    <option value="qronly">qronly — Chỉ mã QR thuần túy, không khung/logo (360×360)</option>
                    <option value="default">Mặc định — Ảnh QR tiêu chuẩn VietQR SePay (360×360)</option>
                    <option value="standee">standee — Mẫu Standee / In ấn đầy đủ thông tin (540×861)</option>
                  </select>
                </div>

                {(subAccount.trim() || accountNumber.trim()) && (
                  <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 flex flex-col sm:flex-row items-center gap-4">
                    <div className="w-32 min-h-[128px] rounded-xl bg-white p-1.5 border border-slate-200 flex items-center justify-center shrink-0">
                      <img
                        src={buildClientSepayQrUrl({
                          bankCode,
                          accountNumber,
                          subAccount,
                          amountVnd: packages[0]?.priceVnd || 50000,
                          orderCode: `${orderPrefix || 'TYT'}1234`,
                          qrTemplate,
                        })}
                        alt={`Xem trước mẫu VietQR ${qrTemplate}`}
                        referrerPolicy="no-referrer"
                        className="w-full max-h-48 object-contain rounded-lg"
                      />
                    </div>
                    <div className="space-y-1.5 min-w-0 text-[11px]">
                      <div className="font-bold text-slate-800 dark:text-slate-100">
                        Xem trước trực tiếp từ <span className="font-mono">qr.sepay.vn</span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                        Mẫu đang chọn: <strong className="font-mono text-emerald-700 dark:text-emerald-300">{qrTemplate === 'default' ? 'Mặc định (không truyền template)' : `template=${qrTemplate}`}</strong> · TK nhận:{' '}
                        <strong className="font-mono text-slate-900 dark:text-white">{subAccount.trim() || accountNumber.trim()}</strong> ({bankCode})
                      </p>
                      <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 break-all">
                        {buildClientSepayQrUrl({
                          bankCode,
                          accountNumber,
                          subAccount,
                          amountVnd: packages[0]?.priceVnd || 50000,
                          orderCode: `${orderPrefix || 'TYT'}1234`,
                          qrTemplate,
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* SePay API Access (my.sepay.vn/companyapi) */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <PlugZap className="w-5 h-5 text-violet-600" />
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  2B. API Access SePay (<span className="font-mono">my.sepay.vn/companyapi</span>)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Dùng để máy chủ chủ động đối soát giao dịch &amp; đồng bộ tài khoản ngân hàng qua Bearer Token (khác với khóa xác thực Webhook).
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {config?.hasUserApiToken ? (
                <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-bold inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    Đã cấu hình ({config.userApiTokenMasked}) ·{' '}
                    {config.userApiTokenSource === 'env' ? 'Biến môi trường SEPAY_USER_API_TOKEN' : 'Đã lưu trên máy chủ'}
                  </span>
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 font-bold inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Chưa cấu hình API Access Token</span>
                </span>
              )}

              <a
                href="https://my.sepay.vn/companyapi"
                target="_blank"
                rel="noreferrer"
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold inline-flex items-center gap-1"
              >
                <Link2 className="w-3 h-3" />
                <span>Mở my.sepay.vn/companyapi</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end text-xs">
            <div className="lg:col-span-7">
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                API Access Token (tạo tại mục API Access trên my.sepay.vn/companyapi)
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type={showUserApiToken ? 'text' : 'password'}
                  value={newUserApiToken}
                  onChange={e => setNewUserApiToken(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={
                    config?.hasUserApiToken
                      ? `Đã có token (${config.userApiTokenMasked}) — dán token mới để thay thế hoặc bấm Kiểm tra kết nối`
                      : 'Dán API Access Token từ my.sepay.vn/companyapi vào đây...'
                  }
                  className="w-full pl-9 pr-10 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowUserApiToken(v => !v)}
                  className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 cursor-pointer"
                  title={showUserApiToken ? 'Ẩn token' : 'Hiện token'}
                >
                  {showUserApiToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                Token chỉ được lưu và sử dụng phía máy chủ (không trả giá trị gốc về trình duyệt). Có thể lưu trực tiếp tại đây hoặc khai báo biến môi trường{' '}
                <code className="font-mono font-bold text-slate-700 dark:text-slate-200">SEPAY_USER_API_TOKEN</code> trong AI Studio Secrets / <code className="font-mono">.env</code>.
              </p>
            </div>

            <div className="lg:col-span-5 flex flex-wrap items-center gap-2 lg:pb-6">
              <button
                type="button"
                onClick={handleTestApiToken}
                disabled={testingApiToken || (!newUserApiToken.trim() && !config?.hasUserApiToken)}
                className="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${testingApiToken ? 'animate-spin' : ''}`} />
                <span>{testingApiToken ? 'Đang kiểm tra...' : 'Kiểm tra kết nối API'}</span>
              </button>

              <button
                type="button"
                onClick={handleSaveUserApiTokenOnly}
                disabled={savingUserApiToken || !newUserApiToken.trim()}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingUserApiToken ? 'Đang lưu...' : 'Lưu Token'}</span>
              </button>

              {config?.userApiTokenSource === 'config' && (
                <button
                  type="button"
                  onClick={handleClearUserApiToken}
                  disabled={clearingUserApiToken}
                  className="px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-semibold inline-flex items-center gap-1 cursor-pointer"
                  title="Xóa token đã lưu trong cấu hình máy chủ"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{clearingUserApiToken ? 'Đang xóa...' : 'Xóa token'}</span>
                </button>
              )}
            </div>
          </div>

          {apiTokenTestError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{apiTokenTestError}</span>
            </div>
          )}

          {apiTokenTestResult && (
            <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/70 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{apiTokenTestResult.message}</span>
                </div>
                <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-[10px] font-mono text-emerald-700 dark:text-emerald-300">
                  Nguồn:{' '}
                  {apiTokenTestResult.tokenSource === 'input'
                    ? 'Token vừa nhập'
                    : apiTokenTestResult.tokenSource === 'env'
                    ? 'SEPAY_USER_API_TOKEN'
                    : 'Cấu hình máy chủ'}
                </span>
              </div>

              {apiTokenTestResult.bankAccounts.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    Tài khoản ngân hàng liên kết trên SePay:
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {apiTokenTestResult.bankAccounts.map(acc => (
                      <div
                        key={String(acc.id)}
                        className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 dark:text-white truncate">
                            {acc.bankCode || acc.bankName} · <span className="font-mono">{acc.accountNumber}</span>
                          </div>
                          {acc.accountHolder && (
                            <div className="text-[11px] text-slate-500 truncate uppercase">{acc.accountHolder}</div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleApplyBankAccountFromSepay(acc)}
                          className="px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 dark:hover:bg-sky-900/50 text-sky-700 dark:text-sky-300 font-bold text-[11px] shrink-0 cursor-pointer"
                        >
                          Áp dụng TK này
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {apiTokenTestResult.sampleTransactions.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    Giao dịch gần nhất lấy từ SePay API:
                  </div>
                  <div className="space-y-1">
                    {apiTokenTestResult.sampleTransactions.map((tx, idx) => (
                      <div
                        key={`${tx.id}_${idx}`}
                        className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3 text-[11px] whitespace-nowrap overflow-x-auto"
                      >
                        <div className="font-mono text-slate-700 dark:text-slate-200 truncate min-w-0">
                          #{tx.id} · {tx.bank} · {tx.content || 'Không có nội dung'}
                        </div>
                        <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                          <span className="font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                            {formatVnd(tx.amount)}
                          </span>
                          <span className="text-slate-400 tabular-nums">{tx.date}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Account Verification Price Configuration */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <BadgeCheck className="w-5 h-5 text-sky-500" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                3. Cấu Hình Giá Trạng Thái Verify Tài Khoản
              </h3>
            </div>
            <button
              type="submit"
              disabled={savingConfig}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingConfig ? 'Đang lưu...' : 'Lưu toàn bộ cấu hình SePay'}</span>
            </button>
          </div>

          <div
            className={`grid gap-4 text-xs ${
              packages.length <= 1 ? 'grid-cols-1 max-w-xl' : 'grid-cols-1 md:grid-cols-2'
            }`}
          >
            {packages.map((pkg, idx) => (
              <div
                key={pkg.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] font-bold text-slate-500">{pkg.id}</span>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                    <input
                      type="checkbox"
                      checked={pkg.isActive}
                      onChange={e => handlePackageFieldChange(idx, 'isActive', e.target.checked)}
                      className="rounded text-emerald-600"
                    />
                    <span>Hiển thị</span>
                  </label>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Tên gói Verify
                  </label>
                  <input
                    type="text"
                    value={pkg.name}
                    onChange={e => handlePackageFieldChange(idx, 'name', e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Số tiền (VND)
                    </label>
                    <input
                      type="number"
                      min={1000}
                      step={1000}
                      value={pkg.priceVnd}
                      onChange={e => handlePackageFieldChange(idx, 'priceVnd', Number(e.target.value) || 0)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 font-mono font-bold text-emerald-700 dark:text-emerald-300"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Thời hạn (ngày)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      value={pkg.durationDays}
                      onChange={e => handlePackageFieldChange(idx, 'durationDays', Number(e.target.value) || 30)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono font-semibold"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      Quyền lợi khi mua (mỗi dòng 1 mục · có thể để trống để thiết lập sau)
                    </label>
                    {pkg.features.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handlePackageFieldChange(idx, 'features', [])}
                        className="text-[11px] text-rose-600 hover:underline font-semibold cursor-pointer"
                      >
                        Xóa quyền lợi
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={3}
                    value={pkg.features.join('\n')}
                    onChange={e =>
                      handlePackageFieldChange(
                        idx,
                        'features',
                        e.target.value.split('\n').map(line => line.trim()).filter(Boolean)
                      )
                    }
                    placeholder="Có thể để trống hoặc nhập danh sách quyền lợi khi mua (mỗi dòng 1 quyền lợi)..."
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs leading-relaxed"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </form>

      {/* Section 3B: Voucher & Claim Time Window Manager */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <Ticket className="w-5 h-5 text-amber-500" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                3B. Quản Lý Ưu Đãi (Voucher) &amp; Khung Giờ Nhận
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Người dùng xem &amp; nhận voucher theo khung giờ Việt Nam tại tab con <strong>Ưu đãi (Voucher)</strong> trong mục Xác minh tài khoản.
              </p>
            </div>
          </div>
          {editingVoucherId && (
            <button
              type="button"
              onClick={resetVoucherForm}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
            >
              Hủy sửa
            </button>
          )}
        </div>

        {/* Add / Edit Voucher Form */}
        <div className="p-4 rounded-xl bg-amber-50/50 dark:bg-amber-950/10 border border-amber-200/80 dark:border-amber-900/40 space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Mã Voucher *
              </label>
              <input
                type="text"
                value={vCode}
                onChange={e => setVCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
                placeholder="VD: GIAM20, TET2026"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono font-bold uppercase"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Tên ưu đãi hiển thị *
              </label>
              <input
                type="text"
                value={vName}
                onChange={e => setVName(e.target.value)}
                placeholder="VD: Giảm 20% phí xác minh khung giờ vàng"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Áp dụng cho
              </label>
              <select
                value={vAppliesTo}
                onChange={e => setVAppliesTo(e.target.value as SepayVoucherAppliesTo)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
              >
                <option value="all">Tất cả đơn hàng</option>
                <option value="vip_package">Gói Verify Tài Khoản</option>
                <option value="custom_order">Đơn hàng Admin tạo</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Loại giảm giá
              </label>
              <select
                value={vDiscountType}
                onChange={e => setVDiscountType(e.target.value as SepayVoucherDiscountType)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
              >
                <option value="percent">Giảm theo %</option>
                <option value="fixed_vnd">Giảm số tiền (VND)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                {vDiscountType === 'percent' ? '% Giảm (1-99) *' : 'Số tiền giảm (VND) *'}
              </label>
              <input
                type="number"
                min={vDiscountType === 'percent' ? 1 : 1000}
                max={vDiscountType === 'percent' ? 99 : undefined}
                value={vDiscountValue}
                onChange={e => setVDiscountValue(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 font-mono font-bold text-emerald-700 dark:text-emerald-300"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Giảm tối đa (VND, tùy chọn)
              </label>
              <input
                type="number"
                min={0}
                step={1000}
                disabled={vDiscountType !== 'percent'}
                value={vMaxDiscountVnd}
                onChange={e => setVMaxDiscountVnd(e.target.value)}
                placeholder={vDiscountType === 'percent' ? 'Không giới hạn' : 'Chỉ dùng cho %'}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Đơn tối thiểu (VND)
              </label>
              <input
                type="number"
                min={0}
                step={1000}
                value={vMinOrderAmountVnd}
                onChange={e => setVMinOrderAmountVnd(e.target.value)}
                placeholder="0 đ"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Giới hạn lượt nhận
              </label>
              <input
                type="number"
                min={0}
                value={vUsageLimit}
                onChange={e => setVUsageLimit(e.target.value)}
                placeholder="Không giới hạn"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                <Clock className="w-3 h-3 inline mr-1" />
                Khung giờ mở nhận (Từ)
              </label>
              <input
                type="time"
                value={vClaimStartTime}
                onChange={e => setVClaimStartTime(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 font-mono font-bold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                <Clock className="w-3 h-3 inline mr-1" />
                Khung giờ mở nhận (Đến)
              </label>
              <input
                type="time"
                value={vClaimEndTime}
                onChange={e => setVClaimEndTime(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 font-mono font-bold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Từ ngày (tùy chọn)
              </label>
              <input
                type="date"
                value={vValidFrom}
                onChange={e => setVValidFrom(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Đến ngày (tùy chọn)
              </label>
              <input
                type="date"
                value={vValidTo}
                onChange={e => setVValidTo(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-end">
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Mô tả chi tiết điều kiện / lợi ích
              </label>
              <input
                type="text"
                value={vDesc}
                onChange={e => setVDesc(e.target.value)}
                placeholder="VD: Áp dụng cho tài khoản cá nhân và tổ chức nhận trong khung giờ vàng mỗi ngày."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={vIsActive}
                  onChange={e => setVIsActive(e.target.checked)}
                  className="rounded text-emerald-600"
                />
                <span>Đang mở</span>
              </label>
              <button
                type="button"
                disabled={savingVouchers}
                onClick={() => void handleSaveVoucherItem()}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Plus className="w-4 h-4" />
                <span>{savingVouchers ? 'Đang lưu...' : editingVoucherId ? 'Cập nhật Voucher' : 'Thêm & Lưu Voucher'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Voucher List */}
        {vouchers.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-4">
            Chưa có voucher ưu đãi nào. Thêm voucher ở trên để hiển thị cho người dùng trong mục Ưu đãi (Voucher).
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {vouchers.map(v => (
              <div
                key={v.id}
                className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                  v.isActive
                    ? 'border-amber-200 dark:border-amber-900/50 bg-white dark:bg-slate-900'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 opacity-75'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300 font-mono font-extrabold">
                      <Tag className="w-3.5 h-3.5" />
                      {v.code}
                    </span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      {v.discountType === 'percent'
                        ? `Giảm ${v.discountValue}%${v.maxDiscountVnd ? ` (tối đa ${formatVnd(v.maxDiscountVnd)})` : ''}`
                        : `Giảm ${formatVnd(v.discountValue)}`}
                    </span>
                  </div>
                  <p className="font-bold text-sm text-slate-900 dark:text-white">{v.name}</p>
                  {v.description && <p className="text-slate-500 dark:text-slate-400">{v.description}</p>}
                  <div className="flex flex-wrap gap-2 text-[11px] text-slate-600 dark:text-slate-300 pt-1">
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                      Khung giờ nhận: <strong>{v.claimStartTime} – {v.claimEndTime}</strong>
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                      {v.appliesTo === 'vip_package'
                        ? 'Chỉ gói Verify'
                        : v.appliesTo === 'custom_order'
                        ? 'Chỉ đơn Admin'
                        : 'Mọi đơn hàng'}
                    </span>
                    {v.usageLimit && (
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                        Đã nhận: {v.claimedCount || 0}/{v.usageLimit}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => handleEditVoucher(v)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Sửa
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleVoucherActive(v)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950/30"
                  >
                    {v.isActive ? 'Tạm ngưng' : 'Mở lại'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteVoucher(v)}
                    className="px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-900/50 font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                  >
                    Xóa
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Send Test Webhook & SePay Log Inspector */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Terminal className="w-5 h-5 text-sky-600" />
              <span>Kiểm Tra &amp; Gửi Thử Webhook SePay (Theo chuẩn Nhật Ký SePay)</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Giả lập chính xác cấu trúc POST, Headers xác thực ({authType}) và Body JSON của SePay để kiểm tra khớp đơn hoặc chẩn đoán lỗi HTTP 302 trên URL thực tế.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              disabled={testRunningMode !== null}
              onClick={() => void handleRunWebhookTest('internal')}
              className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition shadow-sm"
            >
              <Send className={`w-3.5 h-3.5 ${testRunningMode === 'internal' ? 'animate-pulse' : ''}`} />
              <span>{testRunningMode === 'internal' ? 'Đang gửi...' : 'Gửi thử nội bộ (Auth & Khớp đơn)'}</span>
            </button>
            <button
              type="button"
              disabled={testRunningMode !== null}
              onClick={() => void handleRunWebhookTest('http_url')}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition shadow-sm"
            >
              <Webhook className={`w-3.5 h-3.5 ${testRunningMode === 'http_url' ? 'animate-spin' : ''}`} />
              <span>{testRunningMode === 'http_url' ? 'Đang gửi POST...' : 'Gửi POST thật tới URL (Check 200 / 302)'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Chọn đơn hàng mẫu
            </label>
            <select
              value={testSelectedOrderCode}
              onChange={e => handleSelectTestOrder(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-semibold"
            >
              <option value="">Thử nghiệm tự do (không khớp đơn thật)</option>
              {orders.map(o => (
                <option key={o.orderCode} value={o.orderCode}>
                  #{o.orderCode} · {formatVnd(o.amountVnd)} ({o.status === 'paid' ? 'Đã TT' : 'Chờ TT'})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Mã code thanh toán (`code`)
            </label>
            <input
              type="text"
              value={testCode}
              onChange={e => setTestCode(e.target.value.toUpperCase())}
              placeholder="TYT972240"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono font-bold"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Số tiền (`transferAmount`)
            </label>
            <input
              type="number"
              min={0}
              step={1000}
              value={testAmountVnd}
              onChange={e => setTestAmountVnd(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono font-bold text-emerald-700 dark:text-emerald-300"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Ngân hàng &amp; Loại (`gateway` · `transferType`)
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                value={testGateway}
                onChange={e => setTestGateway(e.target.value)}
                placeholder="MBBank"
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-semibold"
              />
              <select
                value={testTransferType}
                onChange={e => setTestTransferType(e.target.value === 'out' ? 'out' : 'in')}
                className="w-full px-2 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono font-semibold"
              >
                <option value="in">in (Tiền vào)</option>
                <option value="out">out (Tiền ra)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Số tài khoản (`accountNumber`)
            </label>
            <input
              type="text"
              value={testAccountNumber}
              onChange={e => setTestAccountNumber(e.target.value)}
              placeholder="00010302003"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Mã tham chiếu (`referenceCode`)
            </label>
            <input
              type="text"
              value={testReferenceCode}
              onChange={e => setTestReferenceCode(e.target.value)}
              placeholder="FT26157480108281"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
            />
          </div>

          <div className="md:col-span-2">
            <div className="flex items-center justify-between mb-1">
              <label className="block font-semibold text-slate-700 dark:text-slate-300">
                URL nhận POST khi bấm &ldquo;Gửi POST thật&rdquo;
              </label>
              <button
                type="button"
                onClick={() => setTestTargetUrl(webhookUrl)}
                className="text-[11px] text-sky-600 dark:text-sky-400 hover:underline font-semibold cursor-pointer"
              >
                Đồng bộ từ Mục 1
              </button>
            </div>
            <input
              type="text"
              value={testTargetUrl}
              onChange={e => setTestTargetUrl(e.target.value)}
              placeholder="https://slhd.id.vn/hooks/sepay-payment"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono text-emerald-700 dark:text-emerald-300"
            />
          </div>

          <div className="md:col-span-2 lg:col-span-4">
            <div className="flex items-center justify-between mb-1">
              <label className="block font-semibold text-slate-700 dark:text-slate-300">
                Nội dung chuyển khoản (`content`)
              </label>
              <button
                type="button"
                onClick={() => {
                  const cleanCode = testCode.trim() || `${(orderPrefix || 'TYT').toUpperCase()}972240`;
                  setTestContent(
                    `MBVCB.14542146895.820387.${cleanCode}.CT tu 0891000650891 SON LY HONG DUC toi ${testAccountNumber || '00010302003'} ${accountHolder || 'SON LY HONG DUC'}tai MB- Ma GD ACSP/ cr820387`
                  );
                }}
                className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
              >
                Tạo nội dung mẫu theo log SePay
              </button>
            </div>
            <input
              type="text"
              value={testContent}
              onChange={e => setTestContent(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono text-[11px]"
            />
          </div>
        </div>

        {/* Authentic SePay Log Inspector UI */}
        {testResult && (
          <div className="rounded-2xl bg-slate-950 text-slate-100 border border-slate-800 overflow-hidden text-xs">
            <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-900/90">
              <div>
                <div className="font-bold text-white flex items-center gap-2">
                  <span>Nhật ký gửi thử · #{testResult.transactionId}</span>
                  <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] font-mono">
                    {testResult.deliveryMode === 'http_url' ? 'HTTP POST THẬT' : 'NỘI BỘ SERVER'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">Webhooks · Xác thực: {testResult.authTypeUsed}</div>
              </div>
              <div
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-mono font-bold ${
                  testResult.statusCode >= 200 && testResult.statusCode < 300
                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                    : testResult.statusCode >= 300 && testResult.statusCode < 400
                    ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    : 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                }`}
              >
                {testResult.statusCode >= 200 && testResult.statusCode < 300 ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5" />
                )}
                <span>
                  {testResult.statusCode} {testResult.statusText}
                </span>
              </div>
            </div>

            <div className="divide-y divide-slate-800/80 px-4">
              <div className="py-2 flex items-center justify-between gap-4">
                <span className="text-slate-400">Trạng thái</span>
                <span
                  className={`font-bold ${
                    testResult.statusCode >= 200 && testResult.statusCode < 300
                      ? 'text-emerald-400'
                      : testResult.statusCode >= 300 && testResult.statusCode < 400
                      ? 'text-amber-300'
                      : 'text-rose-400'
                  }`}
                >
                  {testResult.statusCode} {testResult.statusText}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <span className="text-slate-400">Thời gian phản hồi</span>
                <span className="font-mono text-slate-200">{testResult.durationMs.toFixed(3)}ms</span>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <span className="text-slate-400">Phân loại</span>
                <span className="font-semibold text-slate-200">
                  {testResult.statusCode >= 200 && testResult.statusCode < 300
                    ? 'Thành công'
                    : testResult.statusCode >= 300 && testResult.statusCode < 400
                    ? `Thất bại · Chuyển hướng (HTTP ${testResult.statusCode})`
                    : `Thất bại (HTTP ${testResult.statusCode})`}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <span className="text-slate-400">Thời gian</span>
                <span className="font-mono text-slate-200">{testResult.testedAtVn}</span>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <span className="text-slate-400">Giao dịch</span>
                <span className="font-mono font-bold text-sky-400">#{testResult.transactionId}</span>
              </div>
            </div>

            {testResult.diagnosticHint && (
              <div className="mx-4 my-3 p-3 rounded-xl bg-amber-950/50 border border-amber-700/60 text-amber-200 text-[11px] leading-relaxed flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div>{testResult.diagnosticHint}</div>
                  {testResult.redirectLocation && (
                    <div className="font-mono text-amber-300 break-all">
                      Location: {testResult.redirectLocation}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Tabs matching SePay Log Inspector */}
            <div className="grid grid-cols-2 border-y border-slate-800 bg-slate-900/60">
              <button
                type="button"
                onClick={() => setTestInspectorTab('outgoing')}
                className={`px-4 py-2.5 text-left transition cursor-pointer border-b-2 ${
                  testInspectorTab === 'outgoing'
                    ? 'border-sky-500 bg-slate-900 text-sky-400'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="font-bold">SePay gửi đi</div>
                <div className="text-[11px] text-slate-400 truncate">Đến {testResult.targetHost}</div>
              </button>
              <button
                type="button"
                onClick={() => setTestInspectorTab('response')}
                className={`px-4 py-2.5 text-left transition cursor-pointer border-b-2 ${
                  testInspectorTab === 'response'
                    ? 'border-sky-500 bg-slate-900 text-sky-400'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="font-bold">Webhook của bạn phản hồi</div>
                <div
                  className={`text-[11px] font-mono ${
                    testResult.statusCode >= 200 && testResult.statusCode < 300
                      ? 'text-emerald-400'
                      : 'text-amber-300'
                  }`}
                >
                  HTTP {testResult.statusCode} · {testResult.durationMs.toFixed(3)}ms
                </div>
              </button>
            </div>

            {testInspectorTab === 'outgoing' ? (
              <div className="p-4 space-y-3">
                <div className="inline-flex items-center px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 text-[11px] font-bold">
                  Nguồn: SePay
                </div>

                <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center gap-2.5 font-mono">
                  <span className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 font-bold text-[11px]">
                    {testResult.method}
                  </span>
                  <span className="text-slate-200 break-all">{testResult.targetUrl}</span>
                </div>

                <div>
                  <div className="font-bold text-slate-200 mb-1.5">Headers</div>
                  <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 font-mono text-[11px] text-slate-300 space-y-1">
                    {Object.entries(testResult.requestHeaders).map(([k, v]) => (
                      <div key={k} className="break-all">
                        <span className="text-slate-400">{k}:</span> {v}
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-bold text-slate-200">Body</span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard
                          ?.writeText(JSON.stringify(testResult.webhookPayload, null, 2))
                          .catch(() => {});
                        setCopiedTestPayload(true);
                        setTimeout(() => setCopiedTestPayload(false), 1800);
                      }}
                      className="text-[11px] text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedTestPayload ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedTestPayload ? 'Đã sao chép' : 'Sao chép Body'}</span>
                    </button>
                  </div>
                  <pre className="p-3 rounded-xl bg-slate-900 border border-slate-800 font-mono text-[11px] text-emerald-300 overflow-x-auto leading-relaxed">
                    {JSON.stringify(testResult.webhookPayload, null, 2)}
                  </pre>
                </div>
              </div>
            ) : (
              <div className="p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-900 border border-slate-800 font-mono text-[11px]">
                  <span className="text-slate-300">
                    HTTP {testResult.statusCode} {testResult.statusText}
                  </span>
                  <span className="text-slate-400">{testResult.durationMs.toFixed(3)}ms</span>
                </div>
                {testResult.redirectLocation && (
                  <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-700/50 font-mono text-[11px] text-amber-300 break-all">
                    Location: {testResult.redirectLocation}
                  </div>
                )}
                <div>
                  <div className="font-bold text-slate-200 mb-1.5">Response Body</div>
                  <pre className="p-3 rounded-xl bg-slate-900 border border-slate-800 font-mono text-[11px] text-slate-200 overflow-x-auto leading-relaxed">
                    {JSON.stringify(testResult.webhookResponse, null, 2)}
                  </pre>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Orders Management Table (Configure per-order payment amount) */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <DollarSign className="w-5 h-5 text-emerald-600" />
              <span>
                4. Quản Lý Đơn Hàng &amp; Cấu Hình Số Tiền Từng Đơn Hàng ({filteredOrders.length}
                {filteredOrders.length !== orders.length ? `/${orders.length}` : ''})
              </span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Số tiền thanh toán được cấu hình cố định ngay khi tạo đơn hàng; đơn hàng đã tạo không thể sửa thông tin. Bấm &ldquo;Kiểm tra&rdquo; để đối soát trực tiếp giao dịch từ SePay.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 text-xs">
            <div className="relative min-w-[240px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
              <input
                type="text"
                value={orderSearchQuery}
                onChange={e => setOrderSearchQuery(e.target.value)}
                placeholder="Tìm mã đơn, tên khách, email, số tiền..."
                className="w-full pl-8 pr-8 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              />
              {orderSearchQuery && (
                <button
                  type="button"
                  onClick={() => setOrderSearchQuery('')}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Xóa từ khóa tìm kiếm"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <select
              value={orderStatusFilter}
              onChange={e => setOrderStatusFilter(e.target.value as 'all' | SepayOrderStatus)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-semibold"
            >
              <option value="all">Tất cả trạng thái</option>
              <option value="pending">Chờ thanh toán</option>
              <option value="paid">Đã thanh toán</option>
              <option value="underpaid">Chuyển thiếu</option>
              <option value="cancelled">Đã hủy</option>
            </select>
          </div>
        </div>

        {orders.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            Chưa có đơn hàng nào. Hãy nhấn &ldquo;Tạo đơn hàng cấu hình số tiền&rdquo; hoặc tạo đơn từ trang Xác minh Tài khoản.
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 space-y-2">
            <div>Không tìm thấy đơn hàng nào khớp với từ khóa hoặc bộ lọc hiện tại.</div>
            <button
              type="button"
              onClick={() => {
                setOrderSearchQuery('');
                setOrderStatusFilter('all');
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
            >
              Xóa bộ lọc tìm kiếm
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 whitespace-nowrap">
                  <th className="py-2.5 pr-3">Mã đơn</th>
                  <th className="py-2.5 pr-3">Thời gian tạo</th>
                  <th className="py-2.5 pr-3">Khách hàng / Tổ chức</th>
                  <th className="py-2.5 pr-3">Email</th>
                  <th className="py-2.5 pr-3">Gói / Nội dung</th>
                  <th className="py-2.5 pr-3">Số tiền</th>
                  <th className="py-2.5 pr-3">Trạng thái</th>
                  <th className="py-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredOrders.map(order => (
                  <tr key={order.orderCode} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 whitespace-nowrap">
                    <td className="py-3 pr-3 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      #{order.orderCode}
                    </td>
                    <td className="py-3 pr-3 text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                      {new Date(order.createdAt).toLocaleString('vi-VN')}
                    </td>
                    <td className="py-3 pr-3 font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {order.userName}
                    </td>
                    <td className="py-3 pr-3 text-[11px] text-slate-500 whitespace-nowrap">
                      {order.userEmail || '—'}
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{order.packageName}</span>
                      <span className="text-[11px] text-slate-500 ml-1.5">
                        · {order.durationDays ? `${order.durationDays} ngày Verify` : 'Đơn tùy chỉnh'}
                        {order.adminNote ? ` · ${order.adminNote}` : ''}
                      </span>
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                          {formatVnd(order.amountVnd)}
                        </span>
                        {order.customAmountConfiguredByAdmin && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/60 text-[10px] font-semibold text-sky-600 dark:text-sky-400">
                            Cấu hình riêng
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${
                          order.status === 'paid'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : order.status === 'underpaid'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : order.status === 'cancelled'
                            ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                            : 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                        }`}
                      >
                        {order.status === 'paid'
                          ? 'Đã thanh toán'
                          : order.status === 'underpaid'
                          ? 'Chuyển thiếu'
                          : order.status === 'cancelled'
                          ? 'Đã huỷ'
                          : 'Chờ thanh toán'}
                      </span>
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPreviewQrOrder(order)}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer transition"
                          title="Xem mã QR SePay"
                        >
                          <QrCode className="w-4 h-4" />
                        </button>
                        {order.status !== 'paid' && (
                          <>
                            <button
                              type="button"
                              disabled={sandboxOrderCode === order.orderCode}
                              onClick={() => void handleSandboxOrderSuccess(order.orderCode)}
                              className="p-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white cursor-pointer transition disabled:opacity-60"
                              title="Sandbox thành công (Admin)"
                            >
                              <FlaskConical
                                className={`w-4 h-4 ${sandboxOrderCode === order.orderCode ? 'animate-pulse' : ''}`}
                              />
                            </button>
                            <button
                              type="button"
                              disabled={checkingOrderCode === order.orderCode}
                              onClick={() => void handleCheckOrderPayment(order.orderCode)}
                              className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer transition disabled:opacity-60"
                              title="Kiểm tra đối soát SePay"
                            >
                              <RefreshCw
                                className={`w-4 h-4 ${checkingOrderCode === order.orderCode ? 'animate-spin' : ''}`}
                              />
                            </button>
                            <button
                              type="button"
                              disabled={markingPaidCode === order.orderCode}
                              onClick={() => void handleManualMarkPaid(order.orderCode)}
                              className="p-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white cursor-pointer transition disabled:opacity-60"
                              title="Xác nhận thanh toán thủ công (Force Paid)"
                            >
                              <Check className={`w-4 h-4 ${markingPaidCode === order.orderCode ? 'animate-spin' : ''}`} />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={deletingOrderCode === order.orderCode}
                          onClick={() => setConfirmDeleteTarget({ type: 'order', order })}
                          className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-800/80 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition disabled:opacity-60"
                          title="Xóa đơn hàng này"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Webhook Logs */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-violet-600" />
            <span>
              5. Nhật Ký SePay Webhook Gần Nhất ({filteredWebhooks.length}
              {filteredWebhooks.length !== webhooks.length ? `/${webhooks.length}` : ''})
            </span>
          </h3>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 text-xs">
            <div className="relative min-w-[240px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
              <input
                type="text"
                value={webhookSearchQuery}
                onChange={e => setWebhookSearchQuery(e.target.value)}
                placeholder="Tìm mã GD, mã đơn, nội dung CK, số tiền..."
                className="w-full pl-8 pr-8 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30"
              />
              {webhookSearchQuery && (
                <button
                  type="button"
                  onClick={() => setWebhookSearchQuery('')}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Xóa từ khóa tìm kiếm"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <select
              value={webhookStatusFilter}
              onChange={e => setWebhookStatusFilter(e.target.value as 'all' | SepayWebhookLog['matchStatus'])}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-semibold"
            >
              <option value="all">Tất cả kết quả</option>
              <option value="matched_paid">Khớp đơn · Đã thanh toán</option>
              <option value="underpaid">Chuyển thiếu tiền</option>
              <option value="unmatched">Chưa khớp đơn</option>
              <option value="duplicate_ignored">Trùng lặp</option>
              <option value="ignored_out">Tiền ra</option>
            </select>
            {webhooks.length > 0 && (
              <button
                type="button"
                disabled={clearingWebhooks}
                onClick={() => setConfirmDeleteTarget({ type: 'clear_webhooks', count: webhooks.length })}
                className="px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-800/80 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0"
                title="Xóa toàn bộ nhật ký SePay Webhook"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Xóa tất cả</span>
              </button>
            )}
          </div>
        </div>

        {webhooks.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            Chưa nhận được webhook nào tại <span className="font-mono">{resolvedWebhookPath}</span>.
          </p>
        ) : filteredWebhooks.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500 space-y-2">
            <div>Không tìm thấy nhật ký webhook nào khớp với từ khóa hoặc bộ lọc hiện tại.</div>
            <button
              type="button"
              onClick={() => {
                setWebhookSearchQuery('');
                setWebhookStatusFilter('all');
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
            >
              Xóa bộ lọc tìm kiếm
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-96 rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left border-collapse text-xs whitespace-nowrap">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">
                  <th className="py-2.5 px-3">Mã GD</th>
                  <th className="py-2.5 px-3">Số tiền</th>
                  <th className="py-2.5 px-3">Ngân hàng</th>
                  <th className="py-2.5 px-3">Mã đơn khớp</th>
                  <th className="py-2.5 px-3">Nội dung CK</th>
                  <th className="py-2.5 px-3">Kết quả</th>
                  <th className="py-2.5 px-3">Thời gian</th>
                  <th className="py-2.5 px-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredWebhooks.map(log => (
                  <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 whitespace-nowrap">
                    <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      #{log.sepayTransactionId || 'N/A'}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums whitespace-nowrap">
                      +{formatVnd(log.transferAmount)}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {log.gateway || '—'}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {log.matchedOrderCode ? (
                        <span className="font-mono px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold">
                          {log.matchedOrderCode}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-[11px] text-slate-600 dark:text-slate-400 max-w-xs truncate whitespace-nowrap" title={log.content || ''}>
                      {log.content || '—'} {log.referenceCode ? `· Ref: ${log.referenceCode}` : ''}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
                          log.matchStatus === 'matched_paid'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : log.matchStatus === 'underpaid'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {log.matchStatus === 'matched_paid'
                          ? 'Khớp đơn · Đã thanh toán'
                          : log.matchStatus === 'underpaid'
                          ? 'Chuyển thiếu tiền'
                          : log.matchStatus === 'unmatched'
                          ? 'Chưa khớp đơn'
                          : log.matchStatus === 'duplicate_ignored'
                          ? 'Trùng lặp (Đã bỏ qua)'
                          : log.matchStatus === 'ignored_out'
                          ? 'Tiền ra (Bỏ qua)'
                          : log.matchStatus}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                      {new Date(log.receivedAt).toLocaleString('vi-VN')} · {log.authMethod}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={deletingWebhookId === log.id}
                        onClick={() => setConfirmDeleteTarget({ type: 'webhook', log })}
                        className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-800/80 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer disabled:opacity-60"
                        title="Xóa bản ghi nhật ký này"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Custom Order Modal (Multi-Select / Batch Support) */}
      {createOrderOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-2xl md:max-w-3xl p-6 space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-emerald-600" />
                  Tạo Đơn Hàng Cấu Hình Số Tiền Riêng (Hàng Loạt)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Có thể chọn 1 tài khoản, nhiều tài khoản hoặc chọn tất cả để phát hành đơn hàng cùng lúc.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOrderOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCustomOrder} className="space-y-4 text-xs">
              {/* Multi-Select Account Picker */}
              <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                    <span>Chọn tài khoản nhận đơn *</span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-extrabold">
                      Đã chọn {selectedTargetUids.length}/{users.length}
                    </span>
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedTargetUids(prev => {
                          const set = new Set(prev);
                          filteredTargetUsers.forEach(u => set.add(u.uid));
                          return Array.from(set);
                        })
                      }
                      className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold"
                    >
                      Chọn tất cả đang lọc ({filteredTargetUsers.length})
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedTargetUids(
                          users.filter(u => !verifiedUidSet.has(u.uid)).map(u => u.uid)
                        )
                      }
                      className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold"
                    >
                      Chọn chưa Verify
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedTargetUids(users.map(u => u.uid))}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                    >
                      Chọn tất cả
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedTargetUids([])}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 font-semibold"
                    >
                      Bỏ chọn
                    </button>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={targetUserSearch}
                      onChange={e => setTargetUserSearch(e.target.value)}
                      placeholder="Tìm theo tên, email, tổ chức, UID..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {([
                      { id: 'all', label: 'Tất cả' },
                      { id: 'unverified', label: 'Chưa Verify' },
                      { id: 'verified', label: 'Đã Verify' },
                      { id: 'org', label: 'Doanh nghiệp / Tổ chức' },
                    ] as const).map(tab => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setTargetUserFilter(tab.id)}
                        className={`px-2.5 py-1.5 rounded-xl font-bold border transition-colors ${
                          targetUserFilter === tab.id
                            ? 'bg-slate-900 text-white border-slate-900 dark:bg-sky-600 dark:border-sky-500'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                  {filteredTargetUsers.length === 0 ? (
                    <p className="text-center text-slate-400 py-5">Không có tài khoản nào phù hợp bộ lọc.</p>
                  ) : (
                    filteredTargetUsers.map(u => {
                      const checked = selectedTargetUids.includes(u.uid);
                      const isVerified = verifiedUidSet.has(u.uid);
                      return (
                        <label
                          key={u.uid}
                          className={`flex items-center justify-between gap-2 px-3 py-2 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                            checked ? 'bg-emerald-50/60 dark:bg-emerald-950/20' : ''
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleTargetUid(u.uid)}
                              className="w-4 h-4 rounded accent-emerald-600 shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="font-bold text-slate-900 dark:text-white truncate">
                                {u.organizationName || u.displayName || u.email || u.uid}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {u.email || u.uid} · {u.role}
                              </p>
                            </div>
                          </div>
                          {isVerified ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-700 dark:text-sky-300 text-[10px] font-bold shrink-0">
                              <BadgeCheck className="w-3 h-3" />
                              Đã Verify
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 text-[10px] font-semibold shrink-0">
                              Chưa Verify
                            </span>
                          )}
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Loại đơn hàng
                  </label>
                  <select
                    value={customOrderType}
                    onChange={e => setCustomOrderType(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="custom_order">Đơn hàng dịch vụ / cấu hình riêng (tài khoản đã Verify vẫn thấy &amp; thanh toán được)</option>
                    <option value="vip_package">Mở khóa / Gia hạn Verify Tài Khoản</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Tên gói / Dịch vụ hiển thị *
                  </label>
                  <input
                    type="text"
                    required
                    value={customPackageName}
                    onChange={e => setCustomPackageName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-semibold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Số tiền thanh toán (VND) *
                    </label>
                    <input
                      type="number"
                      min={1000}
                      step={1000}
                      required
                      value={customAmountVnd}
                      onChange={e => setCustomAmountVnd(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/30 font-mono font-bold text-emerald-700 dark:text-emerald-300"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Số ngày Verify
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={3650}
                      value={customDurationDays}
                      onChange={e => setCustomDurationDays(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                    />
                  </div>
                </div>

                {customOrderType === 'vip_package' && packages.length > 0 && (
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Áp dụng mẫu Verify Tài Khoản
                    </label>
                    <select
                      value={customPackageId}
                      onChange={e => {
                        const id = e.target.value;
                        setCustomPackageId(id);
                        const pkg = packages.find(p => p.id === id);
                        if (pkg) {
                          setCustomPackageName(pkg.name);
                          setCustomDurationDays(String(pkg.durationDays));
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      {packages.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name} (Mặc định {formatVnd(p.priceVnd)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Ghi chú của Admin cho đơn hàng
                </label>
                <input
                  type="text"
                  value={customNote}
                  onChange={e => setCustomNote(e.target.value)}
                  placeholder="Ví dụ: Phí dịch vụ mở rộng, ưu đãi doanh nghiệp liên kết..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              {isGmailConnected && (
                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/40 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sendGmailAfterBatch}
                    onChange={e => setSendGmailAfterBatch(e.target.checked)}
                    className="rounded accent-rose-600"
                  />
                  <Mail className="w-4 h-4 text-rose-600 shrink-0" />
                  <span className="font-semibold text-rose-800 dark:text-rose-200">
                    Gửi thông báo về Gmail cho các tài khoản được tạo đơn (sẽ hỏi xác nhận trước khi gửi)
                  </span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setCreateOrderOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={creatingOrder || selectedTargetUids.length === 0}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold cursor-pointer"
                >
                  {creatingOrder
                    ? 'Đang tạo...'
                    : `Tạo ${selectedTargetUids.length} đơn & Sinh mã QR SePay`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal Before Batch Gmail Notification */}
      {pendingBatchEmailOrders && pendingBatchEmailOrders.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-md p-6 space-y-4">
            <h4 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Mail className="w-5 h-5 text-rose-600" />
              Xác nhận gửi Gmail thông báo đơn hàng mới
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Hệ thống sẽ gửi email theo Template <strong>Admin tạo đơn hàng cấu hình riêng</strong> tới{' '}
              <strong>{pendingBatchEmailOrders.filter(o => o.userEmail).length}</strong> tài khoản có địa chỉ email hợp lệ.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingBatchEmailOrders(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                Bỏ qua
              </button>
              <button
                type="button"
                disabled={sendingBatchEmails}
                onClick={() => void handleConfirmSendBatchEmails()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                {sendingBatchEmails ? 'Đang gửi...' : 'Xác nhận gửi Gmail'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QR Preview Modal */}
      {previewQrOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-md md:max-w-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Mã VietQR SePay · {previewQrOrder.orderCode}
              </h3>
              <button
                type="button"
                onClick={() => setPreviewQrOrder(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center text-xs">
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 flex items-center justify-center">
                {(previewQrOrder.qrUrl || config?.accountNumber) && (
                  <img
                    src={
                      previewQrOrder.qrUrl ||
                      buildClientSepayQrUrl({
                        bankCode: config?.bankCode || bankCode,
                        accountNumber: config?.accountNumber || accountNumber,
                        subAccount: config?.subAccount || subAccount,
                        amountVnd: previewQrOrder.amountVnd,
                        orderCode: previewQrOrder.orderCode,
                        qrTemplate: config?.qrTemplate || qrTemplate,
                      })
                    }
                    alt={`VietQR ${previewQrOrder.orderCode}`}
                    referrerPolicy="no-referrer"
                    className="w-60 max-h-80 object-contain rounded-xl bg-white p-1.5"
                  />
                )}
              </div>
              <div className="space-y-2">
                <div>
                  <span className="text-slate-500">Khách hàng:</span>
                  <div className="font-bold text-slate-900 dark:text-white">{previewQrOrder.userName}</div>
                </div>
                <div>
                  <span className="text-slate-500">Số tiền thanh toán:</span>
                  <div className="text-lg font-extrabold text-emerald-600 font-mono">
                    {formatVnd(previewQrOrder.amountVnd)}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Nội dung chuyển khoản:</span>
                  <div className="font-mono font-bold text-slate-900 dark:text-white">{previewQrOrder.orderCode}</div>
                </div>
                <div>
                  <span className="text-slate-500">Webhook nhận kết quả:</span>
                  <div className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300 break-all">
                    {webhookUrl}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-md p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-600" />
                <span>
                  {confirmDeleteTarget.type === 'order'
                    ? `Xóa đơn hàng ${confirmDeleteTarget.order.orderCode}?`
                    : confirmDeleteTarget.type === 'webhook'
                    ? 'Xóa bản ghi nhật ký SePay Webhook?'
                    : `Xóa toàn bộ ${confirmDeleteTarget.count} nhật ký SePay Webhook?`}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setConfirmDeleteTarget(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {confirmDeleteTarget.type === 'order' && (
              <div className="space-y-2 text-slate-600 dark:text-slate-300">
                <p>
                  Bạn có chắc muốn xóa đơn hàng{' '}
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {confirmDeleteTarget.order.orderCode}
                  </strong>{' '}
                  ({confirmDeleteTarget.order.userName} ·{' '}
                  <strong className="text-emerald-600">{formatVnd(confirmDeleteTarget.order.amountVnd)}</strong>)?
                </p>
                {confirmDeleteTarget.order.status === 'paid' && (
                  <p className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300">
                    Lưu ý: Đơn này đã thanh toán. Việc xóa đơn hàng chỉ xóa lịch sử đơn và không tự động thu hồi trạng thái Verify đã cấp trước đó.
                  </p>
                )}
              </div>
            )}

            {confirmDeleteTarget.type === 'webhook' && (
              <p className="text-slate-600 dark:text-slate-300">
                Xóa bản ghi giao dịch{' '}
                <strong className="font-mono">#{confirmDeleteTarget.log.sepayTransactionId || 'N/A'}</strong> (+
                {formatVnd(confirmDeleteTarget.log.transferAmount)}) khỏi nhật ký webhook? Thao tác này không thể hoàn tác.
              </p>
            )}

            {confirmDeleteTarget.type === 'clear_webhooks' && (
              <p className="text-slate-600 dark:text-slate-300">
                Toàn bộ <strong>{confirmDeleteTarget.count}</strong> bản ghi trong Nhật Ký SePay Webhook Gần Nhất sẽ bị xóa vĩnh viễn.
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setConfirmDeleteTarget(null)}
                className="px-4 py-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={Boolean(deletingOrderCode || deletingWebhookId || clearingWebhooks)}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-60"
              >
                {deletingOrderCode || deletingWebhookId || clearingWebhooks ? 'Đang xóa...' : 'Xác nhận xóa'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
