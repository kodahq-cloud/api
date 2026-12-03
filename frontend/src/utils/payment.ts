export interface PaymentMethodOption {
  code: string;
  name: string;
  type: 'va' | 'ewallet' | 'qris' | 'other';
}

export const COMMON_PAYMENT_METHODS: PaymentMethodOption[] = [
  { code: 'BC', name: 'BCA Virtual Account', type: 'va' },
  { code: 'M2', name: 'Mandiri Virtual Account', type: 'va' },
  { code: 'BN', name: 'BNI Virtual Account', type: 'va' },
  { code: 'BR', name: 'BRI Virtual Account', type: 'va' },
  { code: 'BT', name: 'Permata Virtual Account', type: 'va' },
  { code: 'B1', name: 'CIMB Niaga Virtual Account', type: 'va' },
  { code: 'NC', name: 'Bank Neo Commerce (BNC) VA', type: 'va' },
  { code: 'VA', name: 'Maybank Virtual Account', type: 'va' },
  { code: 'NQ', name: 'QRIS', type: 'qris' },
  { code: 'SP', name: 'ShopeePay', type: 'ewallet' },
  { code: 'OV', name: 'OVO', type: 'ewallet' },
  { code: 'DA', name: 'DANA', type: 'ewallet' },
  { code: 'LA', name: 'LinkAja', type: 'ewallet' },
];

export const formatPaymentMethod = (code?: string): string => {
  if (!code) return '-';
  const c = code.trim().toUpperCase();
  const map: Record<string, string> = {
    'BC': 'BCA Virtual Account',
    'M2': 'Mandiri Virtual Account',
    'VA': 'Maybank Virtual Account',
    'B1': 'CIMB Niaga Virtual Account',
    'BT': 'Permata Virtual Account',
    'BR': 'BRI Virtual Account',
    'BN': 'BNI Virtual Account',
    'NC': 'Bank Neo Commerce (BNC) VA',
    'AG': 'Bank Artha Graha VA',
    'S1': 'Bank Sahabat Sampoerna VA',
    'NQ': 'QRIS',
    'QRIS': 'QRIS',
    'SP': 'ShopeePay',
    'OV': 'OVO',
    'DA': 'DANA',
    'LA': 'LinkAja',
    'FT': 'Retail (Pegadaian / Pos)',
    'A1': 'ATM Bersama',
    'CREDIT_CARD': 'Credit Card',
    'BANK_TRANSFER': 'Bank Transfer (VA)',
  };
  return map[c] || code.replace(/_/g, ' ');
};
