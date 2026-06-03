// Devnet mock price oracle — no real prices available on Devnet.
// SOL base price is $150; each call drifts ±5% so PnL math stays realistic.

const BASE_SOL_USD = 150;
let _lastPrice = BASE_SOL_USD;

export function getMockSolPrice(): number {
  const drift = (Math.random() - 0.5) * 0.1; // ±5%
  _lastPrice = _lastPrice * (1 + drift);
  return _lastPrice;
}

export function resetMockPrice(): void {
  _lastPrice = BASE_SOL_USD;
}
