import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { partnerJustJoined } from '../src/lib/alreadyPaired';

const paired = { message: 'ALREADY_PAIRED' };
let qc: QueryClient; let stop: () => void; let next: () => Promise<unknown>; let calls: number;

beforeEach(() => {
  calls = 0;
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  qc.setQueryData(['my-couple', 'me'], { couple: { status: 'pending' } });
  stop = new QueryObserver(qc, { queryKey: ['my-couple', 'me'], queryFn: () => { calls++; return next(); }, staleTime: Infinity }).subscribe(() => undefined);
});
afterEach(() => { stop(); qc.clear(); });

test('the partner has joined: looks the couple up again and shows no error', async () => {
  next = async () => ({ couple: { status: 'active' } });
  await expect(partnerJustJoined(qc, paired)).resolves.toBe(true);
  expect(calls).toBe(1);
});
test('still not active after looking: the error is shown', async () => {
  next = async () => ({ couple: { status: 'pending' } });
  await expect(partnerJustJoined(qc, paired)).resolves.toBe(false);
});
test('the lookup fails: the error is shown, nothing is thrown', async () => {
  next = async () => { throw new Error('Network request failed'); };
  await expect(partnerJustJoined(qc, paired)).resolves.toBe(false);
});
test('another error does not look the couple up', async () => {
  next = async () => ({ couple: { status: 'active' } });
  await expect(partnerJustJoined(qc, { message: 'RATE_LIMITED' })).resolves.toBe(false);
  expect(calls).toBe(0);
});
