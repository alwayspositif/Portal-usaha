import { Square, SquareCheck } from 'lucide-react';
import type { OrderStatus, UserRole } from '../types';

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'super_admin':
      return 'Super Admin';
    case 'pemilik_usaha':
      return 'Pemilik Usaha';
    case 'member':
      return 'Member';
  }
}

export function isOrderPaid(status: OrderStatus): boolean {
  return status === 'sudah_bayar';
}

export function OrderStatusText({
  status,
  paidAmount = 0,
  totalAmount = 0,
}: {
  status: OrderStatus;
  paidAmount?: number;
  totalAmount?: number;
}) {
  if (status === 'sudah_bayar') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D]">
        <SquareCheck className="w-4 h-4 shrink-0" />
        <span>Sudah Bayar</span>
      </span>
    );
  }

  const hasPartialPaid = paidAmount > 0 && totalAmount > 0 && paidAmount < totalAmount;
  const subNote =
    status === 'menunggu_konfirmasi'
      ? 'Menunggu Konfirmasi'
      : hasPartialPaid
        ? 'Dibayar Sebagian'
        : '';

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B45309]">
      <Square className="w-4 h-4 shrink-0" />
      <span>
        Belum Bayar{subNote ? ` (${subNote})` : ''}
      </span>
    </span>
  );
}
