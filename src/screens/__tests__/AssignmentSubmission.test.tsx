import dayjs from 'dayjs';
import { Alert, Keyboard, Platform } from 'react-native';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import { usePreventRemove } from '@react-navigation/native';
import * as Updates from 'expo-updates';
import { showChoices } from 'components/choiceSheet';
import { mockAssignments } from 'data/mock';
import { getSubmissionDraft, saveSubmissionDraft } from 'data/submissionDrafts';
import type { Assignment } from 'data/types/state';
import { formatDate, t } from 'helpers/i18n';
import {
  useAttachmentPicker,
  useSubmitAssignment,
} from 'hooks/useAssignmentSubmission';
import useHeaderTitle from 'hooks/useHeaderTitle';
import useSaveSubmissionDraft from 'hooks/useSaveSubmissionDraft';
import AssignmentSubmission from 'screens/AssignmentSubmission';
import { OTA_AWAY_MS, updateOnReturn } from 'services/ota';
import { resetReloadHolds } from 'services/reload';
import { getInitialSubmissionContent } from 'services/submission';
import { buildScreenProps } from 'test-utils/screenProps';

jest.mock('components/choiceSheet', () => ({ showChoices: jest.fn() }));
// The navigator's own (`useBackKeys`' tests hold a page with it).
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  usePreventRemove: jest.fn(),
}));
let mockAssignment: Assignment | undefined;
jest.mock('data/content', () => ({ useAssignment: () => mockAssignment }));
jest.mock('hooks/useAssignmentSubmission', () => ({
  useAttachmentPicker: jest.fn(),
  useSubmitAssignment: jest.fn(),
}));
jest.mock('hooks/useSaveSubmissionDraft', () => jest.fn());
jest.mock('hooks/useHeaderTitle', () => jest.fn());

const picker = {
  picked: null as null | { uri: string; type: string; name: string },
  isShared: false,
  pickDocument: jest.fn(),
  pickPhoto: jest.fn(),
  removePicked: jest.fn(),
};
const stop = jest.fn();
const submit = {
  uploading: false,
  progress: 0,
  confirmSubmit: jest.fn(),
};

const unsubmitted = mockAssignments.find(
  a => !a.submitted && !a.submittedAttachment,
)!;
const withUpload = mockAssignments.find(a => !!a.submittedAttachment)!;

const navigation = {
  setOptions: jest.fn(),
  push: jest.fn(),
  goBack: jest.fn(),
};

const renderScreen = (assignment: Assignment | undefined = unsubmitted) => {
  mockAssignment = assignment;
  return render(
    <AssignmentSubmission
      {...buildScreenProps({
        navigation,
        route: { params: { id: assignment?.id ?? 'gone' } },
      })}
    />,
  );
};

/** The header's submit button, as a native item. */
const submitItem = () =>
  navigation.setOptions.mock.calls
    .findLast(([o]) => o.unstable_headerRightItems)![0]
    .unstable_headerRightItems()[0] as {
    disabled: boolean;
    onPress: () => void;
  };

beforeEach(() => {
  resetReloadHolds();
  picker.picked = null;
  picker.isShared = false;
  jest
    .mocked(useAttachmentPicker)
    .mockImplementation(() => ({ ...picker }) as never);
  jest.mocked(useSaveSubmissionDraft).mockReturnValue({ stop } as never);
  jest
    .mocked(useSubmitAssignment)
    .mockImplementation(() => ({ ...submit }) as never);
});

afterEach(() => {
  saveSubmissionDraft(unsubmitted.id, null);
  saveSubmissionDraft(withUpload.id, null);
});

it('shows Not Found for an assignment no longer listed', async () => {
  await renderScreen(null as never);
  expect(screen.getByText(t('itemNotFound'))).toBeTruthy();
});

it('names the assignment and its deadline at the top', async () => {
  const deadline = dayjs().add(3, 'day');
  await renderScreen({
    ...unsubmitted,
    deadline: deadline.toISOString(),
    lateSubmissionDeadline: undefined,
  });
  expect(screen.getByText(unsubmitted.title)).toBeTruthy();
  expect(
    screen.getByText(formatDate(deadline, 'dateTimeFormat'), {
      exact: false,
    }),
  ).toBeTruthy();
  expect(screen.queryByText(t('lateDeadline'), { exact: false })).toBeNull();
});

it('gives a deadline over a year away as its date once', async () => {
  const deadline = dayjs('2099-09-30T08:59:00+08:00');
  await renderScreen({
    ...unsubmitted,
    deadline: deadline.toISOString(),
    lateSubmissionDeadline: undefined,
  });
  expect(screen.getByText(formatDate(deadline, 'dateTimeFormat'))).toBeTruthy();
});

it('keeps the Draft Saved footer in place, hidden, until there is a draft', async () => {
  await renderScreen();
  // Hidden: transparent and left out for VoiceOver
  expect(screen.getByText(t('draftSaved')).props.modifiers).toHaveLength(2);
});

it("can't be left while uploading", async () => {
  await renderScreen();
  expect(usePreventRemove).toHaveBeenLastCalledWith(
    false,
    expect.any(Function),
  );
  expect(navigation.setOptions).toHaveBeenCalledWith({ gestureEnabled: true });
  jest.mocked(useSubmitAssignment).mockReturnValue({
    ...submit,
    uploading: true,
  } as never);
  await renderScreen();
  expect(usePreventRemove).toHaveBeenLastCalledWith(true, expect.any(Function));
  expect(navigation.setOptions).toHaveBeenCalledWith({ gestureEnabled: false });
});

it('lets no update start on return while uploading', async () => {
  jest.replaceProperty(Updates, 'isEnabled', true);
  jest.mocked(useSubmitAssignment).mockReturnValue({
    ...submit,
    uploading: true,
  } as never);
  const uploading = await renderScreen();
  await expect(updateOnReturn(OTA_AWAY_MS, true)).resolves.toBe(false);

  // The upload done, the page goes back.
  await act(() => uploading.unmount());
  await expect(updateOnReturn(OTA_AWAY_MS, true)).resolves.toBe(true);
});

it('adds the late deadline once the deadline has passed', async () => {
  const late = dayjs().add(2, 'day');
  await renderScreen({
    ...unsubmitted,
    deadline: dayjs().subtract(1, 'day').toISOString(),
    lateSubmissionDeadline: late.toISOString(),
  });
  expect(
    screen.getByText(formatDate(late, 'lateDeadlineFormat'), { exact: false }),
  ).toBeTruthy();
});

it('submits only once there is something to send', async () => {
  const user = userEvent.setup();
  await renderScreen();
  expect(submitItem().disabled).toBe(true);
  await user.type(screen.getByTestId('submissionContent'), 'My answer');
  expect(submitItem().disabled).toBe(false);
  submitItem().onPress();
  expect(submit.confirmSubmit).toHaveBeenCalled();
});

it('stops saving the draft and goes back once submitted', async () => {
  jest.mocked(useSubmitAssignment).mockReturnValue({
    ...submit,
    uploading: true,
  } as never);
  await renderScreen();
  const onDone = jest.mocked(useSubmitAssignment).mock.lastCall![2];
  // Gone back only once the upload no longer holds the page.
  let heldOnGoBack: boolean | undefined;
  navigation.goBack.mockImplementationOnce(() => {
    heldOnGoBack = jest.mocked(usePreventRemove).mock.lastCall![0];
  });
  jest.mocked(useSubmitAssignment).mockReturnValue({ ...submit } as never);
  await act(() => onDone());
  expect(stop).toHaveBeenCalled();
  expect(navigation.goBack).toHaveBeenCalledTimes(1);
  expect(heldOnGoBack).toBe(false);
});

it('picks from documents or photos, with the keyboard down', async () => {
  const dismiss = jest.spyOn(Keyboard, 'dismiss');
  await renderScreen();
  await userEvent.press(screen.getByTestId('pickAttachment'));
  expect(dismiss).toHaveBeenCalled();
  const { title, choices } = jest.mocked(showChoices).mock.calls[0][0];
  expect(title).toBe(t('pickAttachment'));
  expect(choices.map(choice => choice.label)).toEqual([
    t('chooseFile'),
    t('photoLibrary'),
  ]);
  choices[0].onPress();
  expect(picker.pickDocument).toHaveBeenCalled();
  choices[1].onPress();
  expect(picker.pickPhoto).toHaveBeenCalled();
});

it('goes straight to the open dialog in the Electron app', async () => {
  await renderScreen();
  jest.replaceProperty(Platform, 'OS', 'web');
  await userEvent.press(screen.getByTestId('pickAttachment'));
  expect(showChoices).not.toHaveBeenCalled();
  expect(picker.pickDocument).toHaveBeenCalled();
});

it('shows a picked file, which can be renamed, opened or removed', async () => {
  picker.picked = {
    uri: 'file:///a.pdf',
    type: 'application/pdf',
    name: 'a.pdf',
  };
  picker.isShared = true;
  const user = userEvent.setup();
  await renderScreen();
  expect(screen.getByText(t('chooseAnotherAttachment'))).toBeTruthy();
  expect(
    screen.getByText(t('previouslyShared'), { exact: false }),
  ).toBeTruthy();
  expect(submitItem().disabled).toBe(false);

  await user.press(screen.getByText('a.pdf', { exact: false }));
  expect(navigation.push).toHaveBeenCalledWith('FileDetail', {
    attachment: expect.objectContaining({ title: 'a', fileType: 'pdf' }),
  });
  await user.press(screen.getByText(t('removePickedAttachment')));
  expect(picker.removePicked).toHaveBeenCalled();
});

it('opens the uploaded file under its own id', async () => {
  const user = userEvent.setup();
  await renderScreen(withUpload);
  await user.press(screen.getByText(withUpload.submittedAttachment!.name));
  expect(navigation.push).toHaveBeenCalledWith('FileDetail', {
    attachment: expect.objectContaining({
      id: withUpload.submittedAttachment!.id,
      courseId: withUpload.courseId,
    }),
  });
});

it('removes the uploaded file, and undoes that', async () => {
  const user = userEvent.setup();
  await renderScreen(withUpload);
  expect(screen.getByText(t('replaceUploadedAttachment'))).toBeTruthy();
  await user.press(screen.getByText(t('removeUploadedAttachment')));
  expect(screen.queryByTestId('pickAttachment')).toBeNull();
  expect(submitItem().disabled).toBe(false);
  await user.press(screen.getByText(t('cancelRemoval')));
  expect(screen.getByTestId('pickAttachment')).toBeTruthy();
});

it('offers only to cancel a replacement of the uploaded file', async () => {
  picker.picked = {
    uri: 'file:///a.pdf',
    type: 'application/pdf',
    name: 'a.pdf',
  };
  await renderScreen(withUpload);
  expect(screen.queryByText(t('removeUploadedAttachment'))).toBeNull();
  expect(screen.queryByText(t('removePickedAttachment'))).toBeNull();
  await userEvent.press(screen.getByText(t('cancelReplacement')));
  expect(picker.removePicked).toHaveBeenCalled();
});

it('submits a picked file rather than an earlier removal', async () => {
  saveSubmissionDraft(withUpload.id, {
    content: '',
    customAttachmentName: '',
    removeAttachment: true,
    picked: null,
  } as never);
  picker.picked = {
    uri: 'file:///a.pdf',
    type: 'application/pdf',
    name: 'a.pdf',
  };
  picker.removePicked.mockImplementationOnce(() => {
    picker.picked = null;
  });
  await renderScreen(withUpload);
  expect(screen.getByText('a.pdf', { exact: false })).toBeTruthy();
  expect(jest.mocked(useSubmitAssignment).mock.lastCall![1]).toMatchObject({
    picked: picker.picked,
    removeAttachment: false,
  });

  // Cancelled, the uploaded file stays.
  await userEvent.press(screen.getByText(t('cancelReplacement')));
  expect(screen.getByText(t('removeUploadedAttachment'))).toBeTruthy();
  expect(screen.queryByText(t('cancelRemoval'))).toBeNull();
});

it('locks the submitted answer while removing the uploaded file, and says why', async () => {
  const user = userEvent.setup();
  await renderScreen(withUpload);
  const submittedAnswer = getInitialSubmissionContent(
    withUpload.submittedContent,
  );
  await user.press(screen.getByText(t('removeUploadedAttachment')));
  expect(screen.getByText(t('contentLockedByRemoval'))).toBeTruthy();
  expect(screen.getByDisplayValue(submittedAnswer)).toBeTruthy();

  await user.press(screen.getByText(t('cancelRemoval')));
  expect(screen.queryByText(t('contentLockedByRemoval'))).toBeNull();
});

it('keeps an edited answer as a draft past removing the uploaded file', async () => {
  const user = userEvent.setup();
  await renderScreen(withUpload);
  const submittedAnswer = getInitialSubmissionContent(
    withUpload.submittedContent,
  );
  await user.type(screen.getByTestId('submissionContent'), ' More');
  const edited = submittedAnswer + ' More';
  await user.press(screen.getByText(t('removeUploadedAttachment')));
  // Not sent with the removal, so not shown as if it were.
  expect(screen.queryByDisplayValue(edited)).toBeNull();
  expect(screen.getByDisplayValue(submittedAnswer)).toBeTruthy();
  expect(screen.getByText(t('contentWaitsForRemoval'))).toBeTruthy();

  await user.press(screen.getByText(t('cancelRemoval')));
  expect(screen.getByDisplayValue(edited)).toBeTruthy();

  await user.press(screen.getByText(t('removeUploadedAttachment')));
  const [, submission, onDone] =
    jest.mocked(useSubmitAssignment).mock.lastCall!;
  expect(submission).toMatchObject({
    content: submittedAnswer,
    removeAttachment: true,
  });
  await act(() => onDone());
  expect(getSubmissionDraft(withUpload.id)).toMatchObject({
    content: edited,
    removeAttachment: false,
    picked: null,
  });
});

it('shows progress while uploading', async () => {
  jest
    .mocked(useSubmitAssignment)
    .mockImplementation(
      () => ({ ...submit, uploading: true, progress: 0.5 }) as never,
    );
  await renderScreen();
  // In the header, with the bar under it, wherever the form is scrolled
  expect(jest.mocked(useHeaderTitle).mock.lastCall).toEqual([
    navigation,
    t('assignmentSubmission'),
    t('uploadingSubmission'),
  ]);
  expect(screen.getByTestId('uploadProgress')).toBeTruthy();
  expect(submitItem().disabled).toBe(true);
});

it('restores a draft and discards it once confirmed', async () => {
  saveSubmissionDraft(unsubmitted.id, {
    content: 'Saved answer',
    customAttachmentName: '',
    removeAttachment: false,
    picked: null,
  } as never);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await renderScreen();
  expect(screen.getByDisplayValue('Saved answer')).toBeTruthy();
  expect(screen.getByText(t('draftSaved')).props.modifiers).toBeUndefined();

  await userEvent.press(screen.getByText(t('discardDraftEllipsis')));
  await act(() => alert.mock.calls[0][2]![1].onPress!());
  expect(screen.queryByDisplayValue('Saved answer')).toBeNull();
  expect(picker.removePicked).toHaveBeenCalled();
});

describe('when a newer answer arrives', () => {
  const show = (submittedContent: string, id = unsubmitted.id) => {
    mockAssignment = { ...unsubmitted, id, submittedContent };
    return (
      <AssignmentSubmission
        {...buildScreenProps({ navigation, route: { params: { id } } })}
      />
    );
  };
  const answer = () => screen.getByTestId('submissionContent').props.value;
  const type = (text: string) =>
    userEvent.setup().type(screen.getByTestId('submissionContent'), text);
  const savedContent = () =>
    jest.mocked(useSaveSubmissionDraft).mock.lastCall![1].content;

  it('tracks the latest answer until the student edits it', async () => {
    const view = await render(show('old'));
    await view.rerender(show('new'));
    expect(answer()).toBe('new');
    expect(savedContent()).toBeUndefined();

    await type('!');
    await view.rerender(show('server'));
    expect(answer()).toBe('new!');
    expect(savedContent()).toBe('new!');
  });

  it('tracks it again once the edit is undone', async () => {
    const view = await render(show('old'));
    await type('!');
    await act(() =>
      screen.getByTestId('submissionContent').props.onChangeText('old'),
    );
    await view.rerender(show('new'));
    expect(answer()).toBe('new');
  });

  it('keeps a restored draft, and tracks it again once discarded', async () => {
    saveSubmissionDraft(unsubmitted.id, {
      content: 'mine',
      customAttachmentName: '',
      removeAttachment: false,
      picked: null,
    });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const view = await render(show('old'));
    await view.rerender(show('new'));
    expect(answer()).toBe('mine');

    await userEvent.press(screen.getByText(t('discardDraftEllipsis')));
    await act(() => alert.mock.lastCall![2]![1].onPress!());
    await view.rerender(show('newer'));
    expect(answer()).toBe('newer');
  });

  it('tracks it in a draft kept without an edited answer', async () => {
    saveSubmissionDraft(unsubmitted.id, {
      content: undefined,
      customAttachmentName: '',
      removeAttachment: true,
      picked: null,
    });
    const view = await render(show('old'));
    await view.rerender(show('new'));
    expect(answer()).toBe('new');
    expect(savedContent()).toBeUndefined();
  });

  it("doesn't carry an edit over to another assignment", async () => {
    const view = await render(show('old'));
    await type('!');
    await view.rerender(show('theirs', withUpload.id));
    expect(answer()).toBe('theirs');
  });
});
