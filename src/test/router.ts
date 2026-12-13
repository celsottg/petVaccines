// Import before the screen under test. Keep the real navigation context and
// override only the action a test needs to hold pending or make fail.
let mockOverrides: Partial<ReturnType<typeof import('expo-router').useRouter>> | undefined;

jest.mock('expo-router', () => {
  const actual = jest.requireActual<typeof import('expo-router')>('expo-router');
  return {
    ...actual,
    useRouter() {
      const router = actual.useRouter();
      return mockOverrides ? { ...router, ...mockOverrides } : router;
    },
  };
});

export function mockRouterAction(action: 'replace' | 'dismissTo') {
  const handler = jest.fn();
  mockOverrides = { [action]: handler };
  return handler;
}

afterEach(() => {
  mockOverrides = undefined;
});
