import {
  toHttpsTsinghuaUrl,
  isRoamingUrl,
  isTsinghuaUrl,
} from 'helpers/tsinghuaUrl';

describe('isTsinghuaUrl', () => {
  it("takes Tsinghua's sites over https", () => {
    expect(isTsinghuaUrl('https://tsinghua.edu.cn/')).toBe(true);
    expect(isTsinghuaUrl('https://id.tsinghua.edu.cn/do/off/ui')).toBe(true);
    expect(isTsinghuaUrl('https://zhjw.cic.tsinghua.edu.cn/x?y=1')).toBe(true);
  });

  it('refuses plain http, look-alike hosts and what is no URL', () => {
    expect(isTsinghuaUrl('http://id.tsinghua.edu.cn/')).toBe(false);
    expect(isTsinghuaUrl('https://id.tsinghua.edu.cn.evil.example/')).toBe(
      false,
    );
    expect(isTsinghuaUrl('https://eviltsinghua.edu.cn/')).toBe(false);
    expect(isTsinghuaUrl('https://evil.example/?tsinghua.edu.cn')).toBe(false);
    expect(isTsinghuaUrl('about:blank')).toBe(false);
    expect(isTsinghuaUrl('not a url')).toBe(false);
  });
});

describe('toHttpsTsinghuaUrl', () => {
  it("moves a plain http URL on Tsinghua's sites to https, keeping the rest", () => {
    expect(
      toHttpsTsinghuaUrl('http://learn.tsinghua.edu.cn/f/entry?ticket=t#top'),
    ).toBe('https://learn.tsinghua.edu.cn/f/entry?ticket=t#top');
  });

  it('gives null for https, other hosts and what is no URL', () => {
    expect(toHttpsTsinghuaUrl('https://learn.tsinghua.edu.cn/')).toBeNull();
    expect(toHttpsTsinghuaUrl('http://example.com/')).toBeNull();
    expect(
      toHttpsTsinghuaUrl('http://tsinghua.edu.cn.evil.example/'),
    ).toBeNull();
    expect(toHttpsTsinghuaUrl('not a url')).toBeNull();
  });
});

describe('isRoamingUrl', () => {
  it.each([
    'https://learn.tsinghua.edu.cn/f/j_spring_security_thauth_roaming_entry?ticket=1',
    'https://learn.tsinghua.edu.cn/g/another_entry?ticket=abc',
    'https://learn.tsinghua.edu.cn/g/another_entry?from=id&ticket=abc',
  ])('takes %s for the hand-over to Web Learning', url => {
    expect(isRoamingUrl(url)).toBe(true);
  });

  it.each([
    'https://learn.tsinghua.edu.cn/f/login',
    'https://learn.tsinghua.edu.cn/g/another_entry?ticket=',
    'https://learn.tsinghua.edu.cn/g/another_entry?noticket=1',
    'https://id.tsinghua.edu.cn/do/off/ui/auth/login/check?ticket=abc',
    'https://learn.tsinghua.edu.cn.example.com/g/entry?ticket=abc',
    'http://learn.tsinghua.edu.cn/g/another_entry?ticket=abc',
  ])('does not take %s for it', url => {
    expect(isRoamingUrl(url)).toBe(false);
  });
});
