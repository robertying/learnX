import {
  SWIPE_TAIL_MS,
  buildCardActions,
  pressWhileSwiped,
  findSwipeAction,
} from 'helpers/cardActions';
import { t } from 'helpers/i18n';

const keys = (actions: ReturnType<typeof buildCardActions>) =>
  actions.map(a => a.key);

describe('buildCardActions', () => {
  it('offers only hide or show for courses', () => {
    const [hide] = buildCardActions({ canHide: true });
    expect(buildCardActions({ canHide: true, fav: true })).toHaveLength(1);
    expect(hide).toMatchObject({
      key: 'hide',
      testID: 'card-hide',
      label: t('hide'),
      icon: 'hide',
    });
    expect(buildCardActions({ canHide: true, hidden: true })[0]).toMatchObject({
      label: t('unhide'),
      icon: 'show',
    });
  });

  it('offers favorite then archive for other cards', () => {
    const actions = buildCardActions({ canHide: false });
    expect(keys(actions)).toEqual(['fav', 'archive']);
    expect(actions[0]).toMatchObject({
      testID: 'card-fav',
      label: t('favorite'),
      icon: 'favorite',
    });
    expect(actions[1]).toMatchObject({
      testID: 'card-archive',
      label: t('archive'),
      icon: 'archive',
    });
  });

  it('offers unfavorite for favorites', () => {
    expect(buildCardActions({ canHide: false, fav: true })[0]).toMatchObject({
      label: t('unfavorite'),
      icon: 'unfavorite',
    });
  });

  it('offers only restore for archived cards', () => {
    const actions = buildCardActions({
      canHide: false,
      archived: true,
      fav: true,
    });
    expect(keys(actions)).toEqual(['archive']);
    expect(actions[0]).toMatchObject({
      label: t('unarchive'),
      icon: 'unarchive',
    });
  });
});

describe('pressWhileSwiped', () => {
  it('lets the press through while closed', () => {
    expect(pressWhileSwiped(false, 0, 10_000)).toBe('press');
  });

  it('ignores the trailing press of the swipe', () => {
    expect(pressWhileSwiped(true, 1000, 1000 + SWIPE_TAIL_MS)).toBe('ignore');
  });

  it('closes the actions on a later tap', () => {
    expect(pressWhileSwiped(true, 1000, 1001 + SWIPE_TAIL_MS)).toBe('close');
  });
});

describe('findSwipeAction', () => {
  const key = (
    actions: ReturnType<typeof buildCardActions>,
    choice: Parameters<typeof findSwipeAction>[1],
  ) => findSwipeAction(actions, choice)?.key;

  it('finds the chosen action', () => {
    const actions = buildCardActions({ canHide: false });
    expect(key(actions, 'archive')).toBe('archive');
    expect(key(actions, 'fav')).toBe('fav');
    expect(key(actions, 'none')).toBeUndefined();
  });

  it("puts a course's Hide in Archive's place", () => {
    const actions = buildCardActions({ canHide: true });
    expect(key(actions, 'archive')).toBe('hide');
    expect(key(actions, 'fav')).toBeUndefined();
  });

  it("doesn't favorite an archived card", () => {
    const actions = buildCardActions({ canHide: false, archived: true });
    expect(key(actions, 'fav')).toBeUndefined();
    expect(key(actions, 'archive')).toBe('archive');
  });
});
