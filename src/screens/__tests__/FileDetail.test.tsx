import { Linking, Platform } from 'react-native';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import DeviceInfo from 'constants/DeviceInfo';
import { markFileSeen } from 'data/content';
import { mockFiles } from 'data/mock';
import type { File } from 'data/types/state';
import { t } from 'helpers/i18n';
import useFileDetailHeader from 'hooks/useFileDetailHeader';
import useFileDownload from 'hooks/useFileDownload';
import type { AppCommand } from 'modules/menus';
import * as quickLook from 'modules/quicklook';
import FileDetail from 'screens/FileDetail';
import { buildScreenProps } from 'test-utils/screenProps';

let mockFile: File | undefined;
jest.mock('data/content', () => ({
  useFile: () => mockFile,
  markFileSeen: jest.fn(),
}));
jest.mock('hooks/useFileDownload', () => jest.fn());
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useIsFocused: () => true,
}));
// The native module's events, as AppCommands.swift sends them.
const mockListeners = new Set<(event: { command: AppCommand }) => void>();
jest.mock('modules/menus', () => ({
  Menus: {
    addListener: (
      _event: 'onCommand',
      listener: (event: { command: AppCommand }) => void,
    ) => {
      mockListeners.add(listener);
      return { remove: () => mockListeners.delete(listener) };
    },
  },
}));
const choose = (command: AppCommand) =>
  act(() => mockListeners.forEach(l => l({ command })));
jest.mock('hooks/useFileDetailHeader', () => jest.fn());
let mockWebViewMounts = 0;
jest.mock('react-native-webview', () => {
  const { useEffect } = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: function MockWebView(props: {
      style: object;
      dataDetectorTypes?: string;
      decelerationRate?: string;
      javaScriptEnabled?: boolean;
      onShouldStartLoadWithRequest?: (request: object) => boolean;
      onError?: () => void;
      onContentProcessDidTerminate?: () => void;
    }) {
      useEffect(() => {
        mockWebViewMounts++;
      }, []);
      return (
        <View
          testID="webview"
          style={props.style}
          {...{
            dataDetectorTypes: props.dataDetectorTypes,
            decelerationRate: props.decelerationRate,
            javaScriptEnabled: props.javaScriptEnabled,
            onShouldStartLoadWithRequest: props.onShouldStartLoadWithRequest,
            onError: props.onError,
            onContentProcessDidTerminate: props.onContentProcessDidTerminate,
          }}
        />
      );
    },
  };
});
jest.mock('modules/pdf', () => {
  const { View } = require('react-native');
  return {
    PdfView: (props: { uri: string; title?: string; onError?: () => void }) => (
      <View
        testID="pdf"
        {...{ uri: props.uri, title: props.title, onError: props.onError }}
      />
    ),
  };
});

const download = {
  path: '',
  progress: 0,
  error: false,
  redownload: jest.fn(),
  share: jest.fn(),
  save: jest.fn(),
  open: jest.fn(),
  showInFolder: jest.fn(),
};
const downloaded = (overrides: Partial<typeof download> = {}) =>
  jest
    .mocked(useFileDownload)
    .mockReturnValue({ ...download, ...overrides } as never);

const pdf = mockFiles.find(f => f.fileType === 'pdf')!;
const zip = { ...pdf, id: 'zip', fileType: 'zip' };

const navigation = { setOptions: jest.fn() };
const renderScreen = (params: object) =>
  render(
    <FileDetail {...buildScreenProps({ navigation, route: { params } })} />,
  );
beforeEach(() => {
  mockFile = pdf;
  downloaded();
});

it('shows Not Found for a file no longer listed', async () => {
  mockFile = undefined;
  await renderScreen({ id: 'gone' });
  expect(screen.getByText(t('itemNotFound'))).toBeTruthy();
});

it('shows progress while downloading, then the PDF, marking it seen', async () => {
  downloaded({ progress: 0.3 });
  await renderScreen({ id: pdf.id });
  expect(screen.queryByTestId('pdf')).toBeNull();
  expect(markFileSeen).not.toHaveBeenCalled();
  expect(navigation.setOptions).toHaveBeenCalledWith(
    expect.objectContaining({ title: pdf.title }),
  );

  downloaded({ path: 'file:///a.pdf' });
  await renderScreen({ id: pdf.id });
  expect(screen.getByTestId('pdf').props.uri).toBe('file:///a.pdf');
  expect(screen.getByTestId('pdf').props.title).toBe(pdf.title);
  expect(markFileSeen).toHaveBeenCalledWith(pdf.id);
  // White pages stay clear of the header and tab bar, whose text follows the
  // app's dark mode
  expect(screen.getByTestId('file-detail').props.edges).toEqual({
    left: true,
    right: true,
    top: true,
    bottom: true,
  });
});

it("offers to download again when the PDF can't be read", async () => {
  const user = userEvent.setup();
  downloaded({ path: 'file:///a.pdf' });
  await renderScreen({ id: pdf.id });
  await act(async () => {
    screen
      .getByTestId('pdf')
      .props.onError({ nativeEvent: { reason: 'unreadable' } });
  });
  expect(screen.queryByTestId('pdf')).toBeNull();
  expect(screen.getByText(t('previewFailedTitle'))).toBeTruthy();
  expect(screen.getByText(t('previewFailedDescription'))).toBeTruthy();

  await user.press(screen.getByText(t('share')));
  expect(download.share).toHaveBeenCalledTimes(1);
  await user.press(screen.getByText(t('downloadAgain')));
  expect(download.redownload).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('pdf')).toBeTruthy();
});

describe("a file the web view can't show", () => {
  // WebKit's Quick Look conversion fails on a damaged .ppt, which the web
  // view reports as an error rather than a page.
  const failedPpt = async () => {
    downloaded({ path: 'file:///a.ppt' });
    await renderScreen({
      attachment: { ...zip, fileType: 'ppt', downloadUrl: 'https://x' },
    });
    await act(async () => {
      screen.getByTestId('webview').props.onError({
        nativeEvent: { domain: 'QuickLookErrorDomain', code: 912 },
      });
    });
    expect(screen.queryByTestId('webview')).toBeNull();
    expect(screen.getByText(t('previewFailedTitle'))).toBeTruthy();
    expect(screen.getByText(t('previewFailedDescription'))).toBeTruthy();
  };

  it('offers the share sheet, to open it in another app, or downloading it again', async () => {
    const user = userEvent.setup();
    await failedPpt();
    await user.press(screen.getByText(t('share')));
    expect(download.share).toHaveBeenCalledTimes(1);
    await user.press(screen.getByText(t('downloadAgain')));
    expect(download.redownload).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('webview')).toBeTruthy();
  });

  it('opens it in the default app on Windows and Linux', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    downloaded({ path: 'file:///a.png' });
    await renderScreen({
      attachment: { ...zip, fileType: 'png', downloadUrl: 'https://x' },
    });
    await act(async () => {
      screen.getByTestId('webview').props.onError({ nativeEvent: {} });
    });
    expect(screen.getByText(t('previewFailedTitle'))).toBeTruthy();
    await userEvent.press(screen.getByText(t('openInDefaultApp')));
    expect(download.open).toHaveBeenCalledTimes(1);
  });

  it('still shows its info from the header', async () => {
    await failedPpt();
    const { onToggleInfo } = jest.mocked(useFileDetailHeader).mock.lastCall![0];
    await act(() => onToggleInfo());
    expect(screen.getByTestId('file-info')).toBeTruthy();
    expect(screen.queryByText(t('previewFailedTitle'))).toBeNull();
  });
});

const lockedPdf = async () => {
  downloaded({ path: 'file:///a.pdf' });
  await renderScreen({ id: pdf.id });
  await act(async () => {
    screen
      .getByTestId('pdf')
      .props.onError({ nativeEvent: { reason: 'password' } });
  });
  expect(screen.queryByTestId('pdf')).toBeNull();
  expect(screen.getByText(t('pdfPasswordTitle'))).toBeTruthy();
  expect(screen.getByText(t('pdfPasswordDescription'))).toBeTruthy();
  expect(screen.queryByText(t('downloadAgain'))).toBeNull();
};

describe('a PDF that needs a password', () => {
  it('offers the share sheet on iOS, to open it in another app', async () => {
    await lockedPdf();
    await userEvent.press(screen.getByText(t('share')));
    expect(download.share).toHaveBeenCalled();
  });

  it('opens it in Quick Look on the Mac', async () => {
    jest.spyOn(DeviceInfo, 'isMac').mockReturnValue(true);
    jest.replaceProperty(
      jest.requireMock<typeof quickLook>('modules/quicklook'),
      'isQuickLookAvailable',
      true,
    );
    await lockedPdf();
    await userEvent.press(screen.getByText(t('quickLook')));
    expect(quickLook.showQuickLookPanel).toHaveBeenCalledWith('file:///a.pdf');
  });

  it('opens it in another app on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await lockedPdf();
    await userEvent.press(screen.getByText(t('open')));
    expect(download.open).toHaveBeenCalled();
  });
});

it('says when the download failed, with a button to try again', async () => {
  downloaded({ error: true });
  await renderScreen({ id: pdf.id });
  expect(screen.getByText(t('fileDownloadFailedTitle'))).toBeTruthy();
  expect(screen.getByText(t('fileDownloadFailedDescription'))).toBeTruthy();
  await userEvent.press(screen.getByText(t('tryAgain')));
  expect(download.redownload).toHaveBeenCalledTimes(1);
});

it("previews other kinds in a web view and an attachment isn't marked seen", async () => {
  downloaded({ path: 'file:///a.html' });
  await renderScreen({
    attachment: { ...zip, fileType: 'html', downloadUrl: 'https://x' },
  });
  // A downloaded page's scripts don't run.
  expect(screen.getByTestId('webview')).toHaveProp('javaScriptEnabled', false);
  expect(screen.getByTestId('webview')).toHaveProp('dataDetectorTypes', 'none');
  expect(screen.getByTestId('webview')).toHaveProp(
    'decelerationRate',
    'normal',
  );
  expect(markFileSeen).not.toHaveBeenCalled();
});

it('keeps the preview on the file and opens tapped links outside', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  downloaded({ path: 'file:///a.html' });
  await renderScreen({
    attachment: { ...zip, fileType: 'html', downloadUrl: 'https://x' },
  });
  const shouldLoad = (url: string, navigationType = 'other') =>
    screen
      .getByTestId('webview')
      .props.onShouldStartLoadWithRequest({ url, navigationType });

  expect(shouldLoad('file:///a.html')).toBe(true);
  // A refresh or redirect to a web page, such as a fake login form.
  expect(shouldLoad('https://id.tsinghua.edu.cn/login')).toBe(false);
  expect(open).not.toHaveBeenCalled();

  expect(shouldLoad('https://example.com', 'click')).toBe(false);
  expect(open).toHaveBeenCalledWith('https://example.com');
  expect(shouldLoad('tel:123', 'click')).toBe(false);
  expect(open).toHaveBeenCalledTimes(1);
});

it('switches to the info page from the header', async () => {
  downloaded({ path: 'file:///a.pdf' });
  await renderScreen({ id: pdf.id });
  const { onToggleInfo, previewable } =
    jest.mocked(useFileDetailHeader).mock.lastCall![0];
  expect(previewable).toBe(true);
  await act(() => onToggleInfo());
  expect(screen.getByTestId('file-info')).toBeTruthy();
  expect(screen.queryByTestId('pdf')).toBeNull();
});

it("shows the info of a file it can't preview, with what to do with it", async () => {
  mockFile = zip;
  downloaded({ path: 'file:///a.zip' });
  await renderScreen({ id: zip.id });
  expect(screen.getByText(t('fileType'))).toBeTruthy();
  expect(screen.getByText('ZIP', { exact: false })).toBeTruthy();
  await userEvent.press(screen.getByText(t('share')));
  expect(download.share).toHaveBeenCalled();
  expect(screen.queryByText(t('open'))).toBeNull();
  expect(screen.queryByText(t('download'))).toBeNull();
});

it('offers download on the Mac and open on Android', async () => {
  const isMac = jest.spyOn(DeviceInfo, 'isMac').mockReturnValue(true);
  jest.replaceProperty(Platform, 'OS', 'android');
  mockFile = { ...zip, description: '', size: undefined } as never;
  downloaded({ path: 'file:///a.zip' });
  await renderScreen({ id: zip.id });
  const user = userEvent.setup();
  await user.press(screen.getByText(t('download')));
  expect(download.save).toHaveBeenCalled();
  await user.press(screen.getByText(t('open')));
  expect(download.open).toHaveBeenCalled();
  expect(screen.getByText(t('noFileDescription'))).toBeTruthy();
  isMac.mockRestore();
});

it('previews Office documents on white in the web view on iOS, as they are drawn for paper', async () => {
  downloaded({ path: 'file:///a.docx' });
  await renderScreen({
    attachment: { ...zip, fileType: 'docx', downloadUrl: 'https://x' },
  });
  expect(screen.getByTestId('webview').props.style).toEqual({
    backgroundColor: 'white',
  });
  expect(screen.queryByTestId('quick-look')).toBeNull();
});

it('shows the document again after iOS ends the process drawing it', async () => {
  downloaded({ path: 'file:///a.docx' });
  await renderScreen({
    attachment: { ...zip, fileType: 'docx', downloadUrl: 'https://x' },
  });
  const mounts = mockWebViewMounts;
  await act(async () => {
    screen.getByTestId('webview').props.onContentProcessDidTerminate();
  });
  // A new web view, which loads the file again.
  expect(mockWebViewMounts).toBe(mounts + 1);
});

it('stops loading a document whose process keeps ending, and offers to try again', async () => {
  downloaded({ path: 'file:///a.docx' });
  await renderScreen({
    attachment: { ...zip, fileType: 'docx', downloadUrl: 'https://x' },
  });
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      screen.getByTestId('webview').props.onContentProcessDidTerminate();
    });
  }
  expect(screen.queryByTestId('webview')).toBeNull();
  expect(screen.getByTestId('file-preview-stopped')).toBeOnTheScreen();

  const mounts = mockWebViewMounts;
  await userEvent.setup().press(screen.getByText('Try Again'));
  expect(mockWebViewMounts).toBe(mounts + 1);
  expect(screen.getByTestId('webview')).toBeOnTheScreen();
});

it('previews Office documents with Quick Look on the Mac', async () => {
  jest.spyOn(DeviceInfo, 'isMac').mockReturnValue(true);
  jest.replaceProperty(
    jest.requireMock<typeof quickLook>('modules/quicklook'),
    'isQuickLookAvailable',
    true,
  );
  downloaded({ path: 'file:///a.pptx' });
  await renderScreen({
    attachment: { ...zip, fileType: 'pptx', downloadUrl: 'https://x' },
  });
  expect(screen.getByTestId('quick-look').props.uri).toBe('file:///a.pptx');
  expect(screen.queryByTestId('webview')).toBeNull();
  expect(jest.mocked(useFileDetailHeader).mock.lastCall![0].previewable).toBe(
    true,
  );
});

it("shows an Office document's info on a Mac without Quick Look", async () => {
  jest.spyOn(DeviceInfo, 'isMac').mockReturnValue(true);
  downloaded({ path: 'file:///a.pptx' });
  await renderScreen({
    attachment: { ...zip, fileType: 'pptx', downloadUrl: 'https://x' },
  });
  expect(screen.queryByTestId('quick-look')).toBeNull();
  expect(screen.getByText(t('fileType'))).toBeTruthy();
  expect(jest.mocked(useFileDetailHeader).mock.lastCall![0].previewable).toBe(
    false,
  );
});

it("shows an Office document's info when Quick Look has nowhere to show it", async () => {
  jest.spyOn(DeviceInfo, 'isMac').mockReturnValue(true);
  jest.replaceProperty(
    jest.requireMock<typeof quickLook>('modules/quicklook'),
    'isQuickLookAvailable',
    true,
  );
  downloaded({ path: 'file:///a.pptx' });
  await renderScreen({
    attachment: { ...zip, fileType: 'pptx', downloadUrl: 'https://x' },
  });
  await act(async () => {
    screen.getByTestId('quick-look').props.onUnavailable();
  });
  expect(screen.queryByTestId('quick-look')).toBeNull();
  expect(screen.getByText(t('fileType'))).toBeTruthy();
  expect(jest.mocked(useFileDetailHeader).mock.lastCall![0].previewable).toBe(
    false,
  );
});

it('opens Quick Look from the header and the info page on the Mac', async () => {
  jest.spyOn(DeviceInfo, 'isMac').mockReturnValue(true);
  const quickLookModule =
    jest.requireMock<typeof quickLook>('modules/quicklook');
  jest.replaceProperty(quickLookModule, 'isQuickLookAvailable', true);
  downloaded({ path: 'file:///a.zip' });
  await renderScreen({
    attachment: { ...zip, downloadUrl: 'https://x' },
  });
  jest.mocked(useFileDetailHeader).mock.lastCall![0].onQuickLook();
  expect(quickLookModule.showQuickLookPanel).toHaveBeenCalledWith(
    'file:///a.zip',
  );
  await userEvent.press(screen.getByText(t('quickLook')));
  expect(quickLookModule.showQuickLookPanel).toHaveBeenCalledTimes(2);
  // ⌘Y
  await choose('quickLook');
  expect(quickLookModule.showQuickLookPanel).toHaveBeenCalledTimes(3);
});

it('has no Quick Look row or command without its plugin', async () => {
  jest.spyOn(DeviceInfo, 'isMac').mockReturnValue(true);
  downloaded({ path: 'file:///a.zip' });
  await renderScreen({
    attachment: { ...zip, downloadUrl: 'https://x' },
  });
  expect(screen.queryByText(t('quickLook'))).toBeNull();
  await choose('quickLook');
  expect(
    jest.requireMock<typeof quickLook>('modules/quicklook').showQuickLookPanel,
  ).not.toHaveBeenCalled();
});

it('lists only what is known of a file', async () => {
  mockFile = {
    ...zip,
    fileType: '',
    category: undefined,
    courseTeacherName: '',
    uploadTime: '',
  } as never;
  downloaded({ path: 'file:///a' });
  await renderScreen({ id: zip.id });
  expect(screen.getByText(t('unknownFileType'), { exact: false })).toBeTruthy();
  expect(screen.queryByText(t('fileCategory'))).toBeNull();
  expect(screen.queryByText(t('fileTeacher'))).toBeNull();
  expect(screen.queryByText(t('fileUploadTime'))).toBeNull();
});

describe('in the Electron app', () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'web');
  });

  it('opens, saves and shows instead of sharing', async () => {
    mockFile = zip;
    downloaded({ path: 'file:///c/a.zip' });
    await renderScreen({ id: zip.id });
    expect(screen.queryByText(t('share'))).toBeNull();
    expect(screen.getByText(t('fileOpensInDefaultApp'))).toBeTruthy();
    const user = userEvent.setup();
    await user.press(screen.getByText(t('openInDefaultApp')));
    expect(download.open).toHaveBeenCalled();
    await user.press(screen.getByText(t('saveAs')));
    expect(download.save).toHaveBeenCalled();
    await user.press(screen.getByText(t('showInFolder')));
    expect(download.showInFolder).toHaveBeenCalled();
  });

  it('has no caption for a previewable file', async () => {
    downloaded({ path: 'file:///c/a.pdf' });
    await renderScreen({
      attachment: { ...pdf, downloadUrl: 'file:///c/picked/a.pdf' },
    });
    // The info of a file shown inline.
    const { onToggleInfo } = jest.mocked(useFileDetailHeader).mock.lastCall![0];
    await act(async () => onToggleInfo());
    expect(screen.queryByText(t('fileOpensInDefaultApp'))).toBeNull();
    expect(screen.getByText(t('showInFolder'))).toBeTruthy();
  });
});
