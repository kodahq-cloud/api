import { describe, it, expect } from 'vitest';
import { computeLoadTestSummary, percentile } from './loadTestStats';

describe('loadTestStats', () => {
  it('computes percentiles accurately', () => {
    const sorted = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    expect(percentile(sorted, 50)).toBe(50);
    expect(percentile(sorted, 90)).toBe(90);
    expect(percentile(sorted, 95)).toBe(100);
    expect(percentile([], 95)).toBe(0);
  });

  it('computes summary, RPS, status buckets, and per-endpoint stats', () => {
    const summary = computeLoadTestSummary(
      [
        { requestId: 'r1', requestName: 'Get Users', method: 'GET', status: 200, timeMs: 20, success: true },
        { requestId: 'r1', requestName: 'Get Users', method: 'GET', status: 200, timeMs: 40, success: true },
        { requestId: 'r2', requestName: 'Create User', method: 'POST', status: 500, timeMs: 100, success: false },
      ],
      2000
    );

    expect(summary.totalRequests).toBe(3);
    expect(summary.successCount).toBe(2);
    expect(summary.errorCount).toBe(1);
    expect(summary.rps).toBe(1.5);
    expect(summary.minMs).toBe(20);
    expect(summary.maxMs).toBe(100);
    expect(summary.statusBuckets['2xx']).toBe(2);
    expect(summary.statusBuckets['5xx']).toBe(1);
    expect(summary.perEndpoint).toHaveLength(2);
  });
});
