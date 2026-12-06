import { countCreatedAfter } from './countCreatedAfter';

describe('countCreatedAfter', () => {
  const rows = [
    { createdAt: '2026-11-01T10:00:00.000Z' },
    { createdAt: '2026-11-05T10:00:00.000Z' },
    { createdAt: '2026-11-05T10:00:00.000Z' },
  ];

  it('counts all rows for null and only newer ones for an instant', () => {
    expect(countCreatedAfter(rows, null)).toBe(3);
    expect(countCreatedAfter(rows, '2026-11-03T00:00:00.000Z')).toBe(2);
  });

  it('does not count a row created exactly at the instant', () => {
    expect(countCreatedAfter(rows, '2026-11-05T10:00:00.000Z')).toBe(0);
  });
});
