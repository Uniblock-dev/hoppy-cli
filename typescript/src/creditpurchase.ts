export type CreditPurchaseFigures = { credit: string; fee: string; charged: string };
export type CreditTermsAnswer = {
  available: boolean;
  currency: 'USD';
  minimum: string;
  presets: CreditPurchaseFigures[];
  cancellationRightRequired: boolean;
  you: { personId: string; role: 'owner' | 'admin' };
};

export type CreditPurchaseInput = { credit: string; cancellationRightAcknowledged: boolean };
export type CreditPurchaseAnswer = CreditPurchaseFigures & { checkoutUrl: string; sessionId: string };
export type CreditPurchaseStatusAnswer = {
  status: 'pending' | 'completed' | 'abandoned' | 'expired';
  creditGranted: string | null;
};

export const creditPurchaseAmount = (v: unknown): v is string => typeof v === 'string' && /^\d+\.\d{2}$/.test(v);
const checkoutId = /^cs_(test|live)_[A-Za-z0-9_]{1,250}$/;
export const creditPurchaseId = (v: unknown, testOnly = false): v is string =>
  typeof v === 'string' && checkoutId.test(v) && (!testOnly || v.startsWith('cs_test_'));
