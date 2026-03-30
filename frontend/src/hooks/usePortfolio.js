import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/api';

export function useSummary() {
  return useQuery({
    queryKey: ['summary'],
    queryFn: api.getSummary,
    retry: 1,
    refetchInterval: 30_000,
  });
}

export function useHoldings() {
  return useQuery({
    queryKey: ['holdings'],
    queryFn: api.getHoldings,
    retry: 1,
    refetchInterval: 30_000,
  });
}

export function useSectors() {
  return useQuery({
    queryKey: ['sectors'],
    queryFn: api.getSectors,
    retry: 1,
  });
}

export function useAssetClass() {
  return useQuery({
    queryKey: ['assetClass'],
    queryFn: api.getAssetClass,
    retry: 1,
  });
}

export function useRebalance() {
  return useQuery({
    queryKey: ['rebalance'],
    queryFn: api.getRebalance,
    retry: 1,
  });
}

export function useSnapshots() {
  return useQuery({
    queryKey: ['snapshots'],
    queryFn: api.getSnapshots,
    retry: 1,
  });
}

export function useSectorMomentum() {
  return useQuery({
    queryKey: ['sectorMomentum'],
    queryFn: api.getSectorMomentum,
    retry: 1,
    refetchInterval: 60_000,  // refresh every minute — momentum signals change intraday
  });
}

export function useMultiPeriodReturns() {
  return useQuery({
    queryKey: ['multiPeriodReturns'],
    queryFn: api.getMultiPeriodReturns,
    retry: 1,
    refetchInterval: 3_600_000,  // 1 hour — matches backend cache TTL
    staleTime: 3_600_000,
  });
}

export function useBenchmark() {
  return useQuery({
    queryKey: ['benchmark'],
    queryFn: api.getBenchmark,
    retry: 1,
    refetchInterval: 3_600_000,
    staleTime: 3_600_000,
  });
}

export function useXirrSummary() {
  return useQuery({
    queryKey: ['xirrSummary'],
    queryFn: api.getXirrSummary,
    retry: 1,
    staleTime: 0,   // always fresh — XIRR invalidated by useInvalidate after every upload
  });
}

export function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['summary'] });
    qc.invalidateQueries({ queryKey: ['holdings'] });
    qc.invalidateQueries({ queryKey: ['sectors'] });
    qc.invalidateQueries({ queryKey: ['assetClass'] });
    qc.invalidateQueries({ queryKey: ['rebalance'] });
    qc.invalidateQueries({ queryKey: ['snapshots'] });
    qc.invalidateQueries({ queryKey: ['sectorMomentum'] });
    qc.invalidateQueries({ queryKey: ['xirrSummary'] });
  };
}

