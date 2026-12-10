export type Role = 'admin' | 'analyst' | 'viewer';

export interface User { id: string; email: string; name: string; role: Role; merchantId: string }

export interface Session { user: User; permissions: string[] }

export interface Order {
  orderId: string; merchantOrderReference: string; amount: number; refundedAmount: number;
  status: string; paymentMethod: string; customerId: string; createdAt: string; settlementHold?: string;
}

export interface Settlement {
  settlementId: string; utr: string; settlementDate: string; businessDate: string; grossAmount: number;
  feeAmount: number; refundDeductions: number; amount: number; ordersIncluded: number; status: string;
}

export interface Analysis {
  settlement: Settlement; expected: { grossPaise: number; feePaise: number; netPaise: number };
  shortfallPaise: number; hasDiscrepancy: boolean; excludedOrders: Order[]; findings: string[];
}

export interface FraudAlert {
  id: string; eventId: string; risk: 'LOW' | 'MEDIUM' | 'HIGH'; reason: string; flags: string[];
  amount: number; createdAt: string; acknowledged: boolean; acknowledgedBy?: string; orderId?: string; scoredBy?: string;
}

export interface Notification {
  id: string; type: string; title: string; body: string; severity: 'info' | 'warning' | 'critical'; createdAt: string;
}

export interface Delivery {
  id: string; notificationId: string; type: string; channel: 'in_app' | 'email' | 'webhook';
  status: 'queued' | 'retrying' | 'delivered' | 'failed'; attempts: number; maxAttempts: number;
  lastError?: string; createdAt: string; deliveredAt?: string; latencyMs?: number;
}

export interface Status { bedrock: string; pineLabs: string; fraudScoring: string; outboundWebhook: string; runtime?: 'browser' }
