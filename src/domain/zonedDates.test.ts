import { calendarAt, dateAt, fireAt } from './zonedDates';

it('resolves a fractional offset and the first instant after a missing midnight', () => {
  expect(fireAt('2026-11-12', 'Asia/Kathmandu')).toBe(Date.parse('2026-11-12T03:15Z'));
  const start = Date.parse('2018-11-04T03:00Z');
  expect(calendarAt(start - 1, 'America/Sao_Paulo').nextBoundary).toBe(start);
  expect(dateAt(start, 'America/Sao_Paulo')).toBe('2018-11-04');
});

it('skips a whole missing day instead of shifting its alarm to the following day', () => {
  expect(fireAt('2011-12-30', 'Pacific/Apia')).toBeNull();
  const boundary = calendarAt(Date.parse('2011-12-30T09:59Z'), 'Pacific/Apia').nextBoundary;
  expect(boundary).toBe(Date.parse('2011-12-30T10:00Z'));
  expect(dateAt(boundary, 'Pacific/Apia')).toBe('2011-12-31');
});
