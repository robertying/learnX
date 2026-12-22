// Widgets need the native module; each createWidget returns mocked methods.
export const createLiveActivity = jest.fn(() => ({
  canSchedule: jest.fn(() => true),
  schedule: jest.fn(),
  getInstances: jest.fn(() => []),
}));
export const createWidget = jest.fn(() => ({
  updateSnapshot: jest.fn(),
  updateTimeline: jest.fn(),
  reload: jest.fn(),
}));
