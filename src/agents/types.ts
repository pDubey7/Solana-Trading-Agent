import type { TokenScore } from '../lib/scoring/tokenScorer';
import type { VolumeAnalysis } from '../lib/scoring/volumeAnalyzer';

export interface RawWalletEvent {
  walletAddress: string;
  signature: string;
  tokenMint: string | null;
  action: 'buy' | 'sell';
  amountSol: string;
  amountToken: string | null;
  timestamp: string;
}

export interface ScoutCandidate {
  eventId: number;
  walletAddress: string;
  tokenMint: string;
  amountSol: number;
  timestamp: Date;
  alphaScore: number;
  walletWinRate: number;
  tradeCount: number;
  riskTier: string;
  avgPnlSol: number;
}

export interface AnalystResult {
  candidate: ScoutCandidate;
  tokenScore: TokenScore;
  volumeAnalysis: VolumeAnalysis;
  riskScore: number;
  summary: string;
  flags: string[];
  analystInputTokens: number;
  analystOutputTokens: number;
}

export type AgentAction = 'BUY' | 'SELL' | 'IGNORE' | 'REDUCE' | 'INCREASE';

export interface StrategyDecision {
  analystResult: AnalystResult;
  action: AgentAction;
  confidence: number;
  reasoning: string[];
  ignoreReason?: string;
  strategyInputTokens: number;
  strategyOutputTokens: number;
}

export interface RiskAssessment {
  approved: boolean;
  finalSizeSol: number;
  reason: string;
}

export interface FinalDecision {
  action: AgentAction;
  finalSizeSol: number;
  confidence: number;
  reasoning: string[];
  ignoreReason?: string;
  riskReason: string;
  approved: boolean;
  claudeCalled: boolean;
  totalInputTokens: number;
  totalOutputTokens: number;
  dbId?: number;
  walletAddress: string;
  tokenMint: string;
  eventId: number;
  error?: string;
}
