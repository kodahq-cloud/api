export interface LoadTestSample {
  requestId: string;
  requestName: string;
  method: string;
  status: number;
  timeMs: number;
  success: boolean;
  error?: string;
}

export interface EndpointLoadSummary {
  requestId: string;
  requestName: string;
  method: string;
  count: number;
  errors: number;
  avgMs: number;
  p95Ms: number;
  minMs: number;
  maxMs: number;
}

export interface LoadTestSummary {
  totalRequests: number;
  successCount: number;
  errorCount: number;
  errorRatePct: number;
  elapsedSec: number;
  rps: number;
  minMs: number;
  maxMs: number;
  avgMs: number;
  p50Ms: number;
  p90Ms: number;
  p95Ms: number;
  p99Ms: number;
  statusBuckets: Record<string, number>;
  perEndpoint: EndpointLoadSummary[];
}

export function percentile(sortedValues: number[], p: number): number {
  if (sortedValues.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sortedValues.length) - 1;
  return sortedValues[Math.max(0, Math.min(sortedValues.length - 1, idx))];
}

export function computeLoadTestSummary(
  samples: LoadTestSample[],
  elapsedMs: number
): LoadTestSummary {
  const totalRequests = samples.length;
  const elapsedSec = Math.max(elapsedMs / 1000, 0.001);

  if (totalRequests === 0) {
    return {
      totalRequests: 0,
      successCount: 0,
      errorCount: 0,
      errorRatePct: 0,
      elapsedSec,
      rps: 0,
      minMs: 0,
      maxMs: 0,
      avgMs: 0,
      p50Ms: 0,
      p90Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      statusBuckets: {},
      perEndpoint: [],
    };
  }

  let successCount = 0;
  let sumMs = 0;
  const latencies: number[] = [];
  const statusBuckets: Record<string, number> = {};
  const byEndpoint = new Map<string, LoadTestSample[]>();

  for (const s of samples) {
    if (s.success) successCount++;
    sumMs += s.timeMs;
    latencies.push(s.timeMs);

    const bucket =
      s.status >= 200 && s.status < 300
        ? '2xx'
        : s.status >= 300 && s.status < 400
          ? '3xx'
          : s.status >= 400 && s.status < 500
            ? '4xx'
            : s.status >= 500
              ? '5xx'
              : 'err';
    statusBuckets[bucket] = (statusBuckets[bucket] || 0) + 1;

    const list = byEndpoint.get(s.requestId) || [];
    list.push(s);
    byEndpoint.set(s.requestId, list);
  }

  latencies.sort((a, b) => a - b);
  const errorCount = totalRequests - successCount;

  const perEndpoint: EndpointLoadSummary[] = [];
  for (const [requestId, list] of byEndpoint.entries()) {
    const times = list.map((x) => x.timeMs).sort((a, b) => a - b);
    const errs = list.filter((x) => !x.success).length;
    const sum = times.reduce((acc, v) => acc + v, 0);
    perEndpoint.push({
      requestId,
      requestName: list[0].requestName,
      method: list[0].method,
      count: list.length,
      errors: errs,
      avgMs: Math.round(sum / list.length),
      p95Ms: percentile(times, 95),
      minMs: times[0],
      maxMs: times[times.length - 1],
    });
  }

  return {
    totalRequests,
    successCount,
    errorCount,
    errorRatePct: Number(((errorCount / totalRequests) * 100).toFixed(2)),
    elapsedSec: Number(elapsedSec.toFixed(2)),
    rps: Number((totalRequests / elapsedSec).toFixed(2)),
    minMs: latencies[0],
    maxMs: latencies[latencies.length - 1],
    avgMs: Math.round(sumMs / totalRequests),
    p50Ms: percentile(latencies, 50),
    p90Ms: percentile(latencies, 90),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    statusBuckets,
    perEndpoint,
  };
}
