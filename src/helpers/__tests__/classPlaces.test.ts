import { mockCourses } from 'data/mock';
import { buildClassPlaces, formatClassWeeks } from 'helpers/classPlaces';
import { mockLocale } from 'test-utils/locale';

const getPlaces = (chineseName: string) =>
  buildClassPlaces(
    mockCourses.find(c => c.chineseName === chineseName)!.timeAndLocation,
  );

describe('in Chinese', () => {
  beforeEach(() => {
    mockLocale.current = 'zh-CN';
  });

  it('lists the classes of a room together', () => {
    expect(getPlaces('数字系统设计')).toEqual([
      {
        location: '东主楼9-105',
        times: ['周二 13:30–15:05', '周四 17:05–18:40（前八周）'],
      },
    ]);
  });

  it('keeps rooms apart, by when the course first meets there', () => {
    expect(getPlaces('工程图学基础')).toEqual([
      { location: '李兆基科技大楼A302', times: ['周一 09:50–12:15'] },
      { location: '三教2300', times: ['周三 08:00–09:35（单周）'] },
    ]);
    // Listed Friday first by the server, and Sunday ends the week.
    expect(getPlaces('基于数字信号处理器的系统设计')[0].times).toEqual([
      '周三 19:20–21:45',
      '周五 15:20–16:55（后八周）',
    ]);
    expect(getPlaces('游泳（提高班）')[0].times).toEqual([
      '周六 08:00–09:35（第9、11周）',
      '周六 09:50–12:15（第9、11周）',
      '周日 08:00–09:35（第9、11周）',
      '周日 09:50–12:15（第9、11周）',
    ]);
  });

  it('says nothing of the weeks of a class in every week', () => {
    expect(getPlaces('概率论与随机过程(2)')[0].times).toEqual([
      '周一 13:30–15:05',
      '周五 09:50–12:15',
    ]);
  });

  it('writes other weeks as numbers and ranges', () => {
    expect(formatClassWeeks([3])).toBe('第3周');
    expect(formatClassWeeks([9, 1, 2, 3, 4, 4])).toBe('第1–4、9周');
    expect(formatClassWeeks([2, 4, 6, 8, 10, 12, 14, 16])).toBe('双周');
    expect(formatClassWeeks([])).toBeUndefined();
  });
});

it('writes the days and weeks in English', () => {
  mockLocale.current = 'en-US';
  expect(
    buildClassPlaces([
      'Section 1 of Sat (Week 9,11 ), 六教6A414',
      'Section 1 of Mon (Week 1-8 ), 六教6A414',
    ]),
  ).toEqual([
    {
      location: '六教6A414',
      times: [
        'Mon 08:00–09:35 (first 8 weeks)',
        'Sat 08:00–09:35 (weeks 9, 11)',
      ],
    },
  ]);
});

it('keeps a class without a room, and lists one listed twice once', () => {
  mockLocale.current = 'zh-CN';
  expect(
    buildClassPlaces([
      '星期日第6节（全周），',
      '星期日第6节（全周），',
      '星期一第1节(全周)，六教6A118',
    ]),
  ).toEqual([
    { location: '六教6A118', times: ['周一 08:00–09:35'] },
    { location: '', times: ['周日 19:20–21:45'] },
  ]);
});

it('finds no classes for a course that lists no day, or nothing', () => {
  expect(getPlaces('实验室科研探究(3)')).toEqual([]);
  expect(buildClassPlaces(undefined)).toEqual([]);
});
