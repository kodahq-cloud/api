import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PlanSelectionModal } from './PlanSelectionModal';
import { I18nProvider } from '../utils/i18n';
import * as appBindings from '../../bindings/github.com/kodahq-cloud/api/app';

vi.mock('../../bindings/github.com/kodahq-cloud/api/app', () => ({
  GetPlans: vi.fn(),
  GetPaymentMethods: vi.fn(),
  ValidateVoucher: vi.fn(),
  CreateSubscriptionInvoice: vi.fn(),
  CreatePaymentTransaction: vi.fn(),
  CheckPaymentStatus: vi.fn(),
  CancelInvoice: vi.fn(),
  RefreshCurrentUser: vi.fn(),
}));

const renderModal = (props = {}) =>
  render(
    <I18nProvider>
      <PlanSelectionModal isOpen={true} {...props} />
    </I18nProvider>
  );

describe('PlanSelectionModal voucher flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(appBindings.GetPlans).mockResolvedValue([
      {
        id: 'plan_pro',
        name: 'Pro',
        type: 'pro',
        min_seats: 0,
        max_seats: 0,
        included_seats: 0,
        features: ['Cloud Sync'],
        pricings: [
          {
            id: 'plan_pro_monthly',
            plan_id: 'plan_pro',
            billing_period: 'monthly',
            duration_days: 30,
            original_price_per_seat: 60000,
            discounted_price_per_seat: 30000,
            discount_percentage: 50,
            currency: 'IDR',
          },
        ],
      } as any,
    ]);
    vi.mocked(appBindings.GetPaymentMethods).mockResolvedValue({
      response_code: '00',
      response_message: 'SUCCESS',
      payment_fee: [
        {
          payment_method: 'NQ',
          payment_name: 'QRIS',
          payment_image: '',
          total_fee: '0',
        },
      ],
    } as any);
  });

  it('validates and applies a valid voucher, then passes voucher code on checkout', async () => {
    vi.mocked(appBindings.ValidateVoucher).mockResolvedValue({
      valid: true,
      message: 'Voucher applied successfully',
      voucher_id: 'v-1',
      code: 'HEMAT20',
      description: 'Diskon 20% spesial',
      discount_type: 'percentage',
      discount_value: 20,
      original_amount: 30000,
      discount_amount: 6000,
      final_amount: 24000,
    } as any);

    vi.mocked(appBindings.CreateSubscriptionInvoice).mockResolvedValue({
      id: 'inv-1',
      status: 'pending',
      total_amount: 24000,
      voucher_code: 'HEMAT20',
      discount_amount: 6000,
    } as any);

    vi.mocked(appBindings.CreatePaymentTransaction).mockResolvedValue({
      reference: 'REF-1',
      payment_url: 'https://pay.example.com',
      va_number: '',
      qr_string: 'QR123',
      amount: '24000',
      status_code: '00',
      status_message: 'SUCCESS',
    } as any);

    renderModal();

    const input = await screen.findByPlaceholderText(/HEMAT20/i);
    fireEvent.change(input, { target: { value: 'hemat20' } });

    const applyBtn = screen.getByRole('button', { name: /apply/i });
    fireEvent.click(applyBtn);

    await waitFor(() => {
      expect(appBindings.ValidateVoucher).toHaveBeenCalledWith('plan_pro_monthly', 'HEMAT20');
    });

    expect(await screen.findByText(/Diskon 20% spesial/i)).toBeInTheDocument();
    expect(screen.getAllByText(/24\.000/).length).toBeGreaterThanOrEqual(1);

    const payBtn = screen.getByRole('button', { name: /continue to payment/i });
    fireEvent.click(payBtn);

    await waitFor(() => {
      expect(appBindings.CreateSubscriptionInvoice).toHaveBeenCalledWith(
        'plan_pro_monthly',
        'subscription',
        'NQ',
        'HEMAT20'
      );
    });
  });

  it('shows error message when voucher is invalid', async () => {
    vi.mocked(appBindings.ValidateVoucher).mockResolvedValue({
      valid: false,
      message: 'Voucher has expired',
      original_amount: 30000,
      discount_amount: 0,
      final_amount: 30000,
    } as any);

    renderModal();

    const input = await screen.findByPlaceholderText(/HEMAT20/i);
    fireEvent.change(input, { target: { value: 'OLD' } });
    fireEvent.click(screen.getByRole('button', { name: /apply/i }));

    expect(await screen.findByText('Voucher has expired')).toBeInTheDocument();
  });

  it('calls onInvoicesChanged immediately when invoice is created and when cancelled', async () => {
    const onInvoicesChanged = vi.fn();

    vi.mocked(appBindings.CreateSubscriptionInvoice).mockResolvedValue({
      id: 'inv-new',
      status: 'pending',
      total_amount: 30000,
    } as any);

    vi.mocked(appBindings.CreatePaymentTransaction).mockResolvedValue({
      reference: 'REF-NEW',
      payment_url: 'https://pay.example.com',
      va_number: '',
      qr_string: 'QR123',
      amount: '30000',
      status_code: '00',
      status_message: 'SUCCESS',
    } as any);

    vi.mocked(appBindings.CancelInvoice).mockResolvedValue(undefined as any);

    renderModal({ onInvoicesChanged });

    await screen.findByRole('button', { name: /qris/i });
    const payBtn = screen.getByRole('button', { name: /continue to payment/i });
    fireEvent.click(payBtn);

    await waitFor(() => {
      expect(onInvoicesChanged).toHaveBeenCalledTimes(1);
    });

    const cancelBtn = await screen.findByRole('button', { name: /cancel invoice/i });
    fireEvent.click(cancelBtn);

    await waitFor(() => {
      expect(appBindings.CancelInvoice).toHaveBeenCalledWith('inv-new');
      expect(onInvoicesChanged).toHaveBeenCalledTimes(2);
    });
  });

  it('shows loading state while fetching payment details and while QR code image loads', async () => {
    let resolveTx: (value: any) => void;
    const pendingTx = new Promise((resolve) => {
      resolveTx = resolve;
    });

    vi.mocked(appBindings.CreateSubscriptionInvoice).mockResolvedValue({
      id: 'inv-slow',
      status: 'pending',
      total_amount: 30000,
    } as any);
    vi.mocked(appBindings.CreatePaymentTransaction).mockReturnValue(pendingTx as any);

    renderModal();

    await screen.findByRole('button', { name: /qris/i });
    fireEvent.click(screen.getByRole('button', { name: /continue to payment/i }));

    expect(await screen.findByText('Memuat rincian pembayaran...')).toBeInTheDocument();

    resolveTx!({
      reference: 'REF-SLOW',
      payment_url: '',
      va_number: '',
      qr_string: 'QR_SLOW_TEST',
      amount: '30000',
      status_code: '00',
      status_message: 'SUCCESS',
    });

    expect(await screen.findByText('Memuat QR Code...')).toBeInTheDocument();
    const qrImg = screen.getByAltText('QRIS Code');
    fireEvent.load(qrImg);

    await waitFor(() => {
      expect(screen.queryByText('Memuat QR Code...')).not.toBeInTheDocument();
    });
  });

  it('displays order summary breakdown with original price, direct discount, voucher, and payment gateway fee', async () => {
    vi.mocked(appBindings.GetPlans).mockResolvedValue([
      {
        id: 'plan_pro',
        name: 'Pro',
        type: 'pro',
        min_seats: 0,
        max_seats: 0,
        included_seats: 0,
        features: ['Cloud Sync'],
        pricings: [
          {
            id: 'plan_pro_yearly',
            plan_id: 'plan_pro',
            billing_period: 'yearly',
            duration_days: 365,
            original_price_per_seat: 600000,
            discounted_price_per_seat: 300000,
            discount_percentage: 50,
            currency: 'IDR',
          },
        ],
      } as any,
    ]);

    vi.mocked(appBindings.GetPaymentMethods).mockResolvedValue({
      response_code: '00',
      response_message: 'SUCCESS',
      payment_fee: [
        {
          payment_method: 'M2',
          payment_name: 'MANDIRI VA H2H',
          payment_image: '',
          total_fee: '4000',
          group_id: 'va',
          group_name: 'Virtual Account',
        },
        {
          payment_method: 'NQ',
          payment_name: 'QRIS',
          payment_image: '',
          total_fee: '0',
          group_id: 'qris',
          group_name: 'QRIS',
        },
      ],
    } as any);

    vi.mocked(appBindings.ValidateVoucher).mockResolvedValue({
      valid: true,
      message: 'Voucher applied',
      voucher_id: 'v-1',
      code: 'HEMAT20',
      discount_type: 'percentage',
      discount_value: 20,
      original_amount: 300000,
      discount_amount: 60000,
      final_amount: 240000,
    } as any);

    renderModal();

    const summary = await screen.findByLabelText('Order Summary');
    expect(summary).toHaveTextContent('Rp 600.000');
    expect(summary).toHaveTextContent('Direct Discount (-50%)');
    expect(summary).toHaveTextContent('-Rp 300.000');
    expect(summary).toHaveTextContent('Rp 300.000');
    // Mandiri VA H2H is selected by default with +Rp 4.000 fee
    await waitFor(() => {
      expect(summary).toHaveTextContent('Payment Gateway Fee (MANDIRI VA H2H)');
      expect(summary).toHaveTextContent('+Rp 4.000');
      expect(summary).toHaveTextContent('Rp 304.000');
    });

    // Apply voucher HEMAT20 -> 240.000 + 4.000 = 244.000
    const input = screen.getByPlaceholderText(/HEMAT20/i);
    fireEvent.change(input, { target: { value: 'HEMAT20' } });
    fireEvent.click(screen.getByRole('button', { name: /apply/i }));

    await waitFor(() => {
      expect(summary).toHaveTextContent('Voucher (HEMAT20)');
      expect(summary).toHaveTextContent('-Rp 60.000');
      expect(summary).toHaveTextContent('Rp 244.000');
    });

    // Switch to QRIS (0 fee) -> fee row hidden, total = Rp 240.000
    fireEvent.click(screen.getByRole('button', { name: /qris/i }));
    await waitFor(() => {
      expect(summary).not.toHaveTextContent('Payment Gateway Fee');
      expect(summary).toHaveTextContent('Rp 240.000');
    });
  });
});
