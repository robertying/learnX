import { mockLocale } from 'test-utils/locale';
import {
  getCheckedIds,
  buildFilterOptions,
  getFilterSubtitle,
  getListForFilter,
  formatSelectedCount,
  toggleAllSelection,
} from 'helpers/filters';
import { t } from 'helpers/i18n';

const lists = {
  all: ['all'],
  unread: ['unread'],
  unfinished: ['unfinished'],
  finished: ['finished'],
  fav: ['fav'],
  archived: ['archived'],
  hidden: ['hidden'],
};

describe('getListForFilter', () => {
  it('picks the list for each filter', () => {
    for (const key of Object.keys(lists) as (keyof typeof lists)[]) {
      expect(getListForFilter(key, lists)).toBe(lists[key]);
    }
  });

  it('shows everything when the screen has no list for the filter', () => {
    const { all, hidden } = lists;
    const partial = { all, hidden };
    expect(getListForFilter('unread', partial)).toBe(all);
    expect(getListForFilter('unfinished', partial)).toBe(all);
    expect(getListForFilter('fav', partial)).toBe(all);
  });
});

describe('getFilterSubtitle', () => {
  it('uses the screen subtitle for all, else names the filter', () => {
    expect(getFilterSubtitle('all', 'Spring 2026')).toBe('Spring 2026');
    expect(getFilterSubtitle('all')).toBeUndefined();
    expect(getFilterSubtitle('unread')).toBe(t('unread'));
    expect(getFilterSubtitle('fav')).toBe(t('fav'));
    expect(getFilterSubtitle('archived')).toBe(t('archived'));
    expect(getFilterSubtitle('hidden')).toBe(t('hidden'));
    expect(getFilterSubtitle('unfinished')).toBe(t('unfinished'));
    expect(getFilterSubtitle('finished')).toBe(t('finished'));
  });
});

describe('selection', () => {
  const items = [{ id: 'a' }, { id: 'b' }];

  it('lists checked ids of the items still shown, in list order', () => {
    expect(getCheckedIds({ b: true, a: true, gone: true }, items)).toEqual([
      'a',
      'b',
    ]);
    expect(getCheckedIds({ a: false }, items)).toEqual([]);
  });

  it('checks all, or unchecks all when all are checked', () => {
    expect(toggleAllSelection({ a: true }, items)).toEqual({
      a: true,
      b: true,
    });
    expect(toggleAllSelection({ a: true, b: true }, items)).toEqual({});
  });

  it('checks all when an item came in after the others were checked', () => {
    expect(
      toggleAllSelection({ a: true, b: true }, [...items, { id: 'c' }]),
    ).toEqual({ a: true, b: true, c: true });
  });

  it('labels the count by locale', () => {
    expect(formatSelectedCount(3)).toBe('3 selected');
    mockLocale.current = 'zh-CN';
    try {
      expect(formatSelectedCount(3)).toBe('已选择3项');
    } finally {
      mockLocale.current = 'en-US';
    }
  });
});

describe('buildFilterOptions', () => {
  const names = (options: { name: string }[]) => options.map(o => o.name);

  it('offers only All and Hidden when a screen has no other filters', () => {
    expect(buildFilterOptions({ allCount: 5, hiddenCount: 1 })).toEqual([
      { name: 'all', label: t('all'), count: 5, icon: 'all' },
      { name: 'hidden', label: t('hidden'), count: 1, icon: 'hide' },
    ]);
  });

  it('offers a filter for each count given, in menu order', () => {
    const options = buildFilterOptions({
      allCount: 10,
      unreadCount: 3,
      favCount: 2,
      archivedCount: 1,
      hiddenCount: 0,
      unfinishedCount: 4,
    });
    expect(names(options)).toEqual([
      'unfinished',
      'finished',
      'all',
      'unread',
      'fav',
      'archived',
      'hidden',
    ]);
    expect(options.find(o => o.name === 'finished')?.count).toBe(6);
  });

  it('keeps a filter with a count of 0', () => {
    expect(
      names(
        buildFilterOptions({ allCount: 0, unreadCount: 0, hiddenCount: 0 }),
      ),
    ).toEqual(['all', 'unread', 'hidden']);
  });
});
