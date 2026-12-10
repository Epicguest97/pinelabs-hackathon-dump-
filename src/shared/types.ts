// shared/types.ts
// All TypeScript types used across agent, webhook, and UI layers.
// Import from here everywhere — never re-define types in individual files.

// ─── Risk & Fraud ────────────────────────────────────────────────────────────

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export interface FraudScore {
  risk: RiskLevel;
  reason: string;
  flags: string[];
}

export interface FraudAlert {
  id: string;
  eventId: string;
  merchantId: string;
  risk: RiskLevel;
  reason: string;
  flags: string[];
  amount: number;
  currency: string;
  createdAt: string; // ISO 8601
  acknowledged: boolean;
  acknowledgedBy?: string;
  orderId?: string;
  eventType?: string;
  scoredBy?: 'bedrock-llm' | 'rule-engine';
}

// ─── Pine Labs Event shapes (from webhooks) ──────────────────────────────────

export type PineEventType =
  | 'payment.captured'
  | 'payment.failed'
  | 'payment.pending'
  | 'refund.processed'
  | 'refund.failed'
  | 'order.created'
  | 'order.cancelled';

export interface PineEvent {
  event_id: string;
  event_type: PineEventType;
  created_at: string;
  merchant_id: string;
  data: PinePaymentData | PineRefundData | PineOrderData;
}

export interface PinePaymentData {
  order_id: string;
  payment_id: string;
  amount: number;          // in paise (multiply by 100 from rupees)
  currency: string;
  payment_method: 'UPI' | 'CARD' | 'NETBANKING' | 'WALLET' | 'BNPL';
  status: string;
  customer_id?: string;
  failure_reason?: string;
}

export interface PineRefundData {
  order_id: string;
  refund_id: string;
  amount: number;
  status: string;
}

export interface PineOrderData {
  order_id: string;
  merchant_order_reference: string;
  amount: number;
  status: string;
}

// ─── Transaction history (stored locally for fraud context) ──────────────────

export interface Transaction {
  id: string;
  orderId: string;
  merchantId: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  status: string;
  createdAt: string;
  customerId?: string;
}

// ─── Chat / Agent ────────────────────────────────────────────────────────────

export type MessageRole = 'user' | 'assistant' | 'system';

export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  createdAt: string;
  toolsUsed?: string[]; // names of agent tools invoked to answer this
}

export interface ChatRequest {
  sessionId: string;
  message: string;
  merchantId: string;
}

export interface ChatResponse {
  sessionId: string;
  reply: string;
  toolsUsed: string[];
  durationMs: number;
}

// ─── Settlement ───────────────────────────────────────────────────────────────

export interface Settlement {
  utr: string;
  settlementId: string;
  amount: number;
  currency: string;
  settlementDate: string;
  ordersIncluded: number;
  status: 'PENDING' | 'PROCESSED' | 'FAILED';
}

// ─── API responses ────────────────────────────────────────────────────────────

export interface ApiOk<T> {
  success: true;
  data: T;
}

export interface ApiError {
  success: false;
  error: string;
  code?: string;
}

export type ApiResponse<T> = ApiOk<T> | ApiError;
