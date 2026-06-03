import { NextResponse } from 'next/server';
import { getVirtualBalance, INITIAL_BALANCE_SOL } from '../../../../lib/execution/executionEngine';

export async function GET() {
  try {
    const balanceSol = await getVirtualBalance();
    const pnlSol = balanceSol - INITIAL_BALANCE_SOL;
    const pnlPct = (pnlSol / INITIAL_BALANCE_SOL) * 100;

    return NextResponse.json({
      balanceSol,
      initialSol: INITIAL_BALANCE_SOL,
      pnlSol,
      pnlPct,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
