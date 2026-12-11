import { httpsTsinghuaUrl, isTsinghuaUrl } from 'helpers/tsinghuaUrl';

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

describe('httpsTsinghuaUrl', () => {
  it("moves a plain http URL on Tsinghua's sites to https, keeping the rest", () => {
    expect(
      httpsTsinghuaUrl('http://learn.tsinghua.edu.cn/f/entry?ticket=t#top'),
    ).toBe('https://learn.tsinghua.edu.cn/f/entry?ticket=t#top');
  });

  it('gives null for https, other hosts and what is no URL', () => {
    expect(httpsTsinghuaUrl('https://learn.tsinghua.edu.cn/')).toBeNull();
    expect(httpsTsinghuaUrl('http://example.com/')).toBeNull();
    expect(httpsTsinghuaUrl('http://tsinghua.edu.cn.evil.example/')).toBeNull();
    expect(httpsTsinghuaUrl('not a url')).toBeNull();
  });
});
