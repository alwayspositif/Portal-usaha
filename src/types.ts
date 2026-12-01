export type UserRole = 'super_admin' | 'pemilik_usaha' | 'member';

export type OrderStatus =
  | 'menunggu_pembayaran'
  | 'menunggu_konfirmasi'
  | 'sudah_bayar'
  | 'ditolak';

export type NotificationType =
  | 'new_order'
  | 'order_unpaid'
  | 'payment_submitted'
  | 'payment_confirmed'
  | 'payment_rejected'
  | 'member_registration_request'
  | 'usaha_registration_request'
  | 'registration_approved'
  | 'registration_rejected';

export const BOOTSTRAPPED_SUPER_ADMIN_EMAIL = 'always.positif@gmail.com';

export const MAX_LENGTHS = {
  name: 100,
  email: 160,
  phone: 30,
  usahaName: 120,
  description: 500,
  address: 240,
  category: 60,
  notes: 300,
  rejectionReason: 240,
  qrisPayload: 1024,
  imageData: 450000,
} as const;

export interface UserProfile {
  uid: string;
  email: string;
  name: string;
  phone: string;
  role: UserRole;
  status?: 'active' | 'pending';
  inviteId: string;
  registeredByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BuyerDirectoryEntry {
  uid: string;
  name: string;
  role: UserRole;
  status: 'active' | 'pending';
}

export interface RegistrationRequest {
  id: string;
  email: string;
  name: string;
  phone: string;
  role: 'pemilik_usaha' | 'member';
  usahaName: string;
  usahaAddress: string;
  usahaDescription: string;
  applicantUid: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AuthSessionState =
  | { status: 'approved'; profile: UserProfile }
  | {
      status: 'pending_approval';
      uid: string;
      email: string;
      name: string;
      pendingRequest: RegistrationRequest;
    }
  | {
      status: 'rejected';
      uid: string;
      email: string;
      name: string;
      rejectedRequest: RegistrationRequest;
    }
  | {
      status: 'suspended';
      uid: string;
      email: string;
      name: string;
    }
  | {
      status: 'unregistered';
      uid: string;
      email: string;
      name: string;
    };

export interface AccountInvite {
  id: string;
  email: string;
  name: string;
  phone: string;
  role: 'pemilik_usaha' | 'member';
  usahaId: string;
  usahaName: string;
  usahaAddress?: string;
  usahaDescription?: string;
  invitedByUid: string;
  invitedByName: string;
  status: 'pending' | 'active' | 'rejected';
  claimedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Usaha {
  id: string;
  name: string;
  description: string;
  address: string;
  ownerUid: string;
  ownerName: string;
  inviteId: string;
  qrisImage: string;
  qrisPayload: string;
  qrisMerchantName: string;
  qrisNmid: string;
  isOpen: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Product {
  id: string;
  usahaId: string;
  usahaName: string;
  ownerUid: string;
  name: string;
  description: string;
  category: string;
  price: number;
  stock: number;
  imageUrl: string;
  isAvailable: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrderItem {
  productId: string;
  name: string;
  price: number;
  qty: number;
  subtotal: number;
  imageUrl: string;
}

export interface Order {
  id: string;
  orderCode: string;
  usahaId: string;
  usahaName: string;
  usahaOwnerUid: string;
  buyerUid: string;
  buyerName: string;
  buyerRole: UserRole;
  items: OrderItem[];
  totalAmount: number;
  notes: string;
  paymentMethod: 'qris';
  dynamicQrisPayload: string;
  status: OrderStatus;
  buyerPaidAt: string;
  confirmedAt: string;
  confirmedByUid: string;
  rejectionReason: string;
  paidAmount?: number;
  paidItemIndices?: number[];
  pendingPaymentAmount?: number;
  pendingItemIndices?: number[];
  payLater?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppNotification {
  id: string;
  recipientUid: string;
  usahaId: string;
  orderId: string;
  orderCode: string;
  type: NotificationType;
  title: string;
  message: string;
  amount: number;
  senderUid: string;
  senderName: string;
  isRead: boolean;
  createdAt?: unknown;
}

export interface CartItem {
  product: Product;
  qty: number;
}
