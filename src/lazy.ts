// lazy.ts
// Lazy loaders for the LangChain/Bedrock modules (agent/*, webhook/fraud-llm.ts).
//
// They are only needed when AWS credentials are configured, and LangChain's deeply
// generic type declarations exhaust tsc's memory, so those files are excluded from
// type-checking and loaded here through a non-literal specifier with hand-written types.

import type { ChatResponse, FraudScore, PineEvent } from './shared/types';
import type { Role } from './auth/rbac';

export interface AgentModule {
  runAgent(sessionId: string, merchantId: string, message: string, role?: Role): Promise<ChatResponse>;
}
export interface MemoryModule {
  clearSession(sessionId: string): void;
  activeSessionCount(): number;
  purgeExpiredSessions(): number;
}
export interface FraudLLMModule {
  scoreFraudWithLLM(event: PineEvent): Promise<FraudScore>;
}

const load = <T>(specifier: string): Promise<T> => import(/* @vite-ignore */ specifier) as Promise<T>;

export const loadAgent = () => load<AgentModule>('./agent/index');
export const loadMemory = () => load<MemoryModule>('./agent/memory');
export const loadFraudLLM = () => load<FraudLLMModule>('./webhook/fraud-llm');
