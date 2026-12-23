import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Dummy (demo) data runs inside `withDummySeries`: every counter and document number gets its own "DUMMY-" series,
 * so real GST invoice, bill, order, quote and voucher numbers never get gaps.
 */
const series = new AsyncLocalStorage<{ prefix: string }>();
export const withDummySeries = <T>(fn: () => Promise<T>) => series.run({ prefix: "DUMMY-" }, fn);
export const seriesPrefix = () => series.getStore()?.prefix ?? "";
export const seriesKey = (key: string) => (series.getStore() ? `dummy:${key}` : key);
