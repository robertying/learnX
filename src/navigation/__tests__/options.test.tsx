import { Platform } from 'react-native';
import type { RouteProp } from '@react-navigation/native';
import { render, screen, userEvent } from '@testing-library/react-native';
import { brandColor } from 'theme';
import DeviceInfo from 'constants/DeviceInfo';
import { t } from 'helpers/i18n';
import {
  getDetailScreenOptions,
  getItemDetailOptions,
  restoreBackAnimation,
  getItemTitle,
  getModalScreenOptions,
} from 'navigation/options';
import { renderScreenLayout } from 'navigation/screenLayout';
import type { ItemDetailParams } from 'navigation/types';

jest.mock('expo', () => ({ reloadAppAsync: jest.fn() }));
jest.mock('data/content', () => {
  const find =
    <T extends { id: string }>(items: T[]) =>
    (id: string) =>
      items.find(i => i.id === id);
  return {
    getNotice: find([
      { id: 'n', courseName: 'Calculus', courseTeacherName: 'Prof. Li' },
    ]),
    getAssignment: find([
      { id: 'a', courseName: 'Physics', courseTeacherName: 'Prof. Zhao' },
    ]),
    getFile: find([{ id: 'f', title: 'Slides', courseName: 'Calculus' }]),
    getFileCategory: find([{ id: 'labs', title: 'Labs' }]),
  };
});
jest.mock('data/queries', () => ({
  getCachedCourses: () => [{ id: 'c', name: 'Calculus', teacherName: 'Li' }],
}));
jest.mock('services/crashReporting', () => ({ recordError: jest.fn() }));

const navigation = { goBack: jest.fn() };
const theme = { colors: { text: '#123456' } } as never;

it('closes a modal stack from its native close item or its button', async () => {
  const options = getModalScreenOptions('Title')({ navigation });
  expect(options.title).toBe('Title');
  const [item] = options.unstable_headerLeftItems!({} as never);
  expect(item).toMatchObject({
    type: 'button',
    identifier: 'close',
    label: t('close'),
    icon: { type: 'sfSymbol', name: 'xmark' },
  });
  (item as { onPress: () => void }).onPress();
  expect(navigation.goBack).toHaveBeenCalledTimes(1);

  await render(<>{options.headerLeft!({} as never)}</>);
  await userEvent.press(screen.getByText(t('close')));
  expect(navigation.goBack).toHaveBeenCalledTimes(2);
});

it('tints detail headers on iOS, keeping a native title in the text color', () => {
  const options = getDetailScreenOptions('Detail')({ theme });
  expect(options.title).toBe('Detail');
  expect(options.headerTintColor).toBe(
    Platform.OS === 'ios' ? brandColor : undefined,
  );
  expect(options.headerTitleStyle).toEqual(
    DeviceInfo.hasLiquidGlass() ? { color: '#123456' } : undefined,
  );
  expect(getDetailScreenOptions()({ theme }).title).toBe('');
});

it('titles item detail screens from the cached item', () => {
  const route = (name: string, params: object) =>
    ({ key: name, name, params }) as never;
  expect(getItemTitle(route('NoticeDetail', { id: 'n' }))).toEqual([
    'Calculus',
    'Prof. Li',
  ]);
  expect(getItemTitle(route('AssignmentDetail', { id: 'a' }))).toEqual([
    'Physics',
    'Prof. Zhao',
  ]);
  expect(getItemTitle(route('FileDetail', { id: 'f' }))).toEqual([
    'Slides',
    'Calculus',
  ]);
  expect(
    getItemTitle(
      route('FileDetail', {
        attachment: { title: 'Notes', courseName: 'Physics' },
      }),
    ),
  ).toEqual(['Notes', 'Physics']);
  expect(getItemTitle(route('CourseDetail', { id: 'c' }))).toEqual([
    'Calculus',
    'Li',
  ]);
  expect(getItemTitle(route('CourseDetail', { id: 'gone' }))).toEqual([
    undefined,
    undefined,
  ]);
  expect(
    getItemTitle(route('CourseFileCategory', { id: 'c', categoryId: 'labs' })),
  ).toEqual(['Labs', 'Calculus · Files']);
  expect(getItemTitle(route('CourseFileCategory', { id: 'c' }))).toEqual([
    '(Uncategorized)',
    'Calculus · Files',
  ]);

  const options = getItemDetailOptions({
    theme,
    route: route('NoticeDetail', { id: 'n' }),
  });
  expect(options.title).toBe('Calculus');
  expect(
    getItemDetailOptions({ theme, route: route('NoticeDetail', { id: 'x' }) })
      .title,
  ).toBe('');
});

it('puts the subtitle in the header from iOS 26, and in a HeaderTitle before', () => {
  const titleOptionsOn = (ios26: boolean) => {
    let options: object = {};
    jest.isolateModules(() => {
      const info = require('constants/DeviceInfo').default;
      jest.spyOn(info, 'hasLiquidGlass').mockReturnValue(ios26);
      options = require('navigation/options').getTitleOptions('T', 'S');
    });
    return options;
  };
  expect(titleOptionsOn(true)).toEqual({ title: 'T', headerSubtitle: 'S' });
  expect(titleOptionsOn(false)).toEqual({
    title: 'T',
    headerTitle: expect.any(Function),
  });
});

it('gives tab roots a large title on iPhone and iPad from iOS 26 only', () => {
  const tabRootOptionsOn = (ios26: boolean, mac: boolean) => {
    let options: object = {};
    jest.isolateModules(() => {
      const info = require('constants/DeviceInfo').default;
      jest.spyOn(info, 'hasLiquidGlass').mockReturnValue(ios26);
      jest.spyOn(info, 'isMac').mockReturnValue(mac);
      options = require('navigation/options').tabRootOptions;
    });
    return options;
  };
  expect(tabRootOptionsOn(true, false)).toEqual({
    headerLargeTitleEnabled: true,
  });
  expect(tabRootOptionsOn(false, false)).toEqual({});
  expect(tabRootOptionsOn(true, true)).toEqual({});
});

it('gives iPhone and iPad from iOS 26 a glass header with the back chevron alone', () => {
  const stackOptionsOn = (ios26: boolean, mac: boolean) => {
    let options: object = {};
    jest.isolateModules(() => {
      const info = require('constants/DeviceInfo').default;
      jest.spyOn(info, 'hasLiquidGlass').mockReturnValue(ios26);
      jest.spyOn(info, 'isMac').mockReturnValue(mac);
      options = require('navigation/options').stackScreenOptions;
    });
    return options;
  };
  expect(stackOptionsOn(true, false)).toEqual({
    headerTransparent: true,
    headerBackButtonDisplayMode: 'minimal',
  });
  expect(stackOptionsOn(false, false)).toEqual({});
  expect(stackOptionsOn(true, true)).toEqual({});
});

it('shows a failed screen as an error in its place', async () => {
  const Broken = () => {
    throw new Error('broken');
  };
  jest.spyOn(console, 'error').mockImplementation(() => {});
  await render(renderScreenLayout({ children: <Broken /> }));
  expect(screen.getByTestId('error-fallback')).toBeTruthy();
});

describe('an item the window comes back to', () => {
  const restored = {
    key: 'item',
    name: 'NoticeDetail',
    params: { id: 'n', disableAnimation: true },
  } as RouteProp<ItemDetailParams>;
  const tapped = {
    ...restored,
    params: { id: 'n' },
  } as RouteProp<ItemDetailParams>;

  it('shows without animation, and others with their own', () => {
    expect(getItemDetailOptions({ theme, route: restored }).animation).toBe(
      'none',
    );
    expect(
      getItemDetailOptions({ theme, route: tapped }).animation,
    ).toBeUndefined();
  });

  const endTransition = (
    shown: RouteProp<ItemDetailParams>,
    { first = 'list', closing = false } = {},
  ) => {
    const setParams = jest.fn();
    const getState = () => ({ routes: [{ key: first }, { key: 'item' }] });
    restoreBackAnimation({
      navigation: { setParams, getState } as unknown as Parameters<
        typeof restoreBackAnimation
      >[0]['navigation'],
      route: shown,
    }).transitionEnd({ data: { closing } });
    return setParams;
  };

  it('slides away again on going back to the list', () => {
    expect(endTransition(restored)).toHaveBeenCalledWith({
      disableAnimation: undefined,
    });
  });

  it('is left alone while closing, first in a detail pane, or animated', () => {
    expect(endTransition(restored, { closing: true })).not.toHaveBeenCalled();
    expect(endTransition(restored, { first: 'item' })).not.toHaveBeenCalled();
    expect(endTransition(tapped)).not.toHaveBeenCalled();
  });
});
