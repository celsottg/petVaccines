import { getCalendars } from 'expo-localization';

import { readClock } from './deviceClock';

afterEach(() => jest.restoreAllMocks());

it('uses the runtime zone for an unsupported native identifier and retries on the next read', () => {
  const [calendar] = getCalendars();
  jest.mocked(getCalendars)
    .mockReturnValueOnce([{ ...calendar, timeZone: 'Invalid/Place' }])
    .mockReturnValueOnce([{ ...calendar, timeZone: 'Asia/Kathmandu' }]);
  expect(readClock().timeZone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  expect(readClock().timeZone).toBe('Asia/Kathmandu');
});

it('uses local Date when both sources are unavailable', () => {
  jest.mocked(getCalendars).mockImplementationOnce(() => { throw new Error('unavailable'); });
  jest.spyOn(Intl, 'DateTimeFormat').mockImplementationOnce(() => { throw new Error('unavailable'); });
  expect(readClock().timeZone).toBeNull();
});
