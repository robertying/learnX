import { FailReason, ROAMING_ENTRY_URL } from '@robertying/thu-learn-lib';
import { buildLoginFailedEvent } from 'helpers/loginFailedEvent';

it.each([
  [
    { reason: FailReason.ERROR_FETCH_FROM_ID, extra: { code: 502, text: '' } },
    { reason: 'ERROR_FETCH_FROM_ID', step: 'sso', http_status: '502' },
  ],
  [
    { reason: FailReason.UNEXPECTED_ID_RESPONSE, extra: '账号已锁定' },
    { reason: 'UNEXPECTED_ID_RESPONSE', step: 'sso', http_status: 'none' },
  ],
  [
    {
      reason: FailReason.UNEXPECTED_ID_RESPONSE,
      extra: {
        status: 200,
        contentType: 'text/html;charset=UTF-8',
        length: 1234,
        text: '系统维护中',
      },
    },
    {
      reason: 'UNEXPECTED_ID_RESPONSE',
      step: 'sso',
      http_status: '200',
      page_type: 'text/html;charset=utf-8',
      page_length: '1234',
      page_readable: 'yes',
    },
  ],
  [
    {
      reason: FailReason.UNEXPECTED_ID_RESPONSE,
      extra: { status: 200, length: 5, text: '\uFFFD\uFFFD' },
    },
    {
      reason: 'UNEXPECTED_ID_RESPONSE',
      step: 'sso',
      http_status: '200',
      page_type: 'none',
      page_length: '5',
      page_readable: 'no',
    },
  ],
  [
    { reason: FailReason.BAD_CREDENTIAL, extra: '您的用户名或密码不正确' },
    { reason: 'BAD_CREDENTIAL', step: 'sso', http_status: 'none' },
  ],
  [
    { reason: FailReason.DEVICE_NOT_TRUSTED },
    { reason: 'DEVICE_NOT_TRUSTED', step: 'sso', http_status: 'none' },
  ],
  [
    { reason: FailReason.ERROR_ROAMING, extra: { status: 403 } },
    { reason: 'ERROR_ROAMING', step: 'roaming', http_status: '403' },
  ],
  [
    {
      reason: FailReason.INVALID_RESPONSE,
      extra: { error: 'cannot fetch CSRF token from source', status: 200 },
    },
    { reason: 'INVALID_RESPONSE', step: 'homepage', http_status: '200' },
  ],
  [
    {
      reason: FailReason.REQUEST_TIMEOUT,
      extra: {
        url: 'https://id.tsinghua.edu.cn/do/off/ui/auth/login/check',
        timeout: 60000,
      },
    },
    { reason: 'REQUEST_TIMEOUT', step: 'sso', http_status: 'none' },
  ],
  [
    {
      reason: FailReason.REQUEST_TIMEOUT,
      extra: { url: ROAMING_ENTRY_URL, timeout: 60000 },
    },
    { reason: 'REQUEST_TIMEOUT', step: 'roaming', http_status: 'none' },
  ],
  [
    {
      reason: FailReason.REQUEST_TIMEOUT,
      extra: {
        url: 'https://learn.tsinghua.edu.cn/f/wlxt/index/course/student/',
        timeout: 60000,
      },
    },
    { reason: 'REQUEST_TIMEOUT', step: 'homepage', http_status: 'none' },
  ],
  [
    {
      reason: FailReason.REQUEST_TIMEOUT,
      extra: {
        url: 'https://learn.tsinghua.edu.cn/b/kc/zhjw_v_code_xnxq/getCurrentAndNextSemester',
        timeout: 60000,
      },
    },
    { reason: 'REQUEST_TIMEOUT', step: 'session', http_status: 'none' },
  ],
  [
    {
      reason: FailReason.REQUEST_TIMEOUT,
      extra: { url: 'https://example.com/', timeout: 60000 },
    },
    { reason: 'REQUEST_TIMEOUT', step: 'unknown', http_status: 'none' },
  ],
  [
    { reason: FailReason.REQUEST_TIMEOUT },
    { reason: 'REQUEST_TIMEOUT', step: 'unknown', http_status: 'none' },
  ],
  [
    new Error('bug'),
    { reason: 'UNKNOWN', step: 'unknown', http_status: 'none' },
  ],
])('describes %j without what the server answered', (error, event) => {
  expect(buildLoginFailedEvent(error)).toEqual(event);
});

it.each([
  [{ reason: FailReason.NETWORK_ERROR, extra: new TypeError('offline') }],
  [
    {
      reason: FailReason.ERROR_FETCH_FROM_ID,
      extra: { reason: FailReason.NETWORK_ERROR },
    },
  ],
  [{ reason: FailReason.NO_CREDENTIAL }],
])('has nothing to say about the servers for %j', error => {
  expect(buildLoginFailedEvent(error)).toBeNull();
});

it('cuts a page type to the 100 characters Analytics takes', () => {
  const event = buildLoginFailedEvent({
    reason: FailReason.UNEXPECTED_ID_RESPONSE,
    extra: { length: 1, contentType: 'a'.repeat(101), text: '' },
  });
  expect(event).toMatchObject({ page_type: 'a'.repeat(100) });
});
