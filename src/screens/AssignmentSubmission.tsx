import { useEffect, useLayoutEffect, useState } from 'react';
import { usePreventRemove } from '@react-navigation/native';
import useHeaderButtons from 'hooks/useHeaderButtons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Alert, Keyboard } from 'react-native';
import { showChoices } from 'components/choiceSheet';
import {
  Form,
  FormButton,
  FormFile,
  FormScreen,
  FormSection,
  FormTextField,
  FormTitle,
} from 'components/Form';
import dayjs from 'dayjs';
import { RemoteFile } from '@robertying/thu-learn-lib';
import { toAttachmentFile } from 'helpers/attachments';
import { formatDate, t } from 'helpers/i18n';
import { formatDeadlineBesideDate } from 'helpers/assignments';
import { useMinute } from 'hooks/useClock';
import {
  canSubmit,
  getInitialSubmissionContent,
  toRemoteFile,
  sanitizeCustomAttachmentName,
} from 'services/submission';
import { Assignment } from 'data/types/state';
import { useAssignment } from 'data/content';
import {
  getSubmissionDraft,
  saveSubmissionDraft,
  useHasSubmissionDraft,
} from 'data/submissionDrafts';
import NotFound from 'components/NotFound';
import PageProgressBar from 'components/PageProgressBar';
import FileDropTarget from 'components/FileDropTarget';
import { toast } from 'components/Toast';
import useHeaderTitle from 'hooks/useHeaderTitle';
import {
  useAttachmentPicker,
  useSubmitAssignment,
} from 'hooks/useAssignmentSubmission';
import useSaveSubmissionDraft from 'hooks/useSaveSubmissionDraft';
import useReloadHold from 'hooks/useReloadHold';
import { AssignmentSubmissionParamList } from 'navigation/types';
import { isAndroid, isElectron } from 'helpers/platform';

type Props = NativeStackScreenProps<
  AssignmentSubmissionParamList,
  'AssignmentSubmission'
>;

const AssignmentSubmission: React.FC<Props> = ({ navigation, route }) => {
  const assignment = useAssignment(route.params.id);

  if (!assignment) {
    return <Missing navigation={navigation} />;
  }

  return (
    <AssignmentSubmissionContent
      key={assignment.id}
      assignment={assignment}
      navigation={navigation}
    />
  );
};

const Missing: React.FC<{ navigation: Props['navigation'] }> = ({
  navigation,
}) => {
  useHeaderTitle(navigation, t('assignmentSubmission'));
  return <NotFound />;
};

const AssignmentSubmissionContent: React.FC<{
  assignment: Assignment;
  navigation: Props['navigation'];
}> = ({ assignment, navigation }) => {
  const {
    title,
    deadline,
    lateSubmissionDeadline,
    submitTime,
    submittedAttachment,
    submittedContent,
  } = assignment;

  // What is being submitted and until when, as on the assignment's page.
  const now = useMinute();
  const deadlineSubtitle = [
    [
      formatDate(deadline, 'dateTimeFormat'),
      formatDeadlineBesideDate(deadline, now),
    ]
      .filter(Boolean)
      .join(' · '),
    lateSubmissionDeadline && !dayjs(now).isBefore(deadline)
      ? formatDate(lateSubmissionDeadline, 'lateDeadlineFormat')
      : null,
  ]
    .filter(Boolean)
    .join('\n');

  const initialContent = getInitialSubmissionContent(submittedContent);
  // An unsent submission left from before, read once.
  const [draft] = useState(() => getSubmissionDraft(assignment.id));
  const hasDraft = useHasSubmissionDraft(assignment.id);

  // Follow late detail responses until the user edits the answer.
  const [edited, setEdited] = useState(draft?.content);
  const content = edited ?? initialContent;
  const [customAttachmentName, setCustomAttachmentName] = useState(
    draft?.customAttachmentName ?? '',
  );
  const [removeRequested, setRemoveRequested] = useState(
    draft?.removeAttachment ?? false,
  );
  const [submitted, setSubmitted] = useState(false);

  const {
    picked: attachmentResult,
    isShared,
    pickDocument: handleDocumentPick,
    pickPhoto: handlePhotoPick,
    removePicked: handlePickedAttachmentRemove,
    pickDropped: handleFileDrop,
  } = useAttachmentPicker(title, draft?.picked);
  // A picked file replaces the uploaded one, so there is nothing to remove
  // beside it, also when it was shared to the app after asking to.
  const removeAttachment = removeRequested && !attachmentResult;
  // The server ignores the answer sent with a removal, so the submitted one
  // shows meanwhile, and an edited one waits as a draft.
  const isContentWaiting = removeAttachment && content !== initialContent;

  const { stop: stopSavingDraft } = useSaveSubmissionDraft(assignment.id, {
    // Left out while it's the submitted answer: a draft kept for its file
    // or a removal would otherwise hold on to that answer once it changes.
    content: content === initialContent ? undefined : content,
    customAttachmentName,
    removeAttachment,
    picked: attachmentResult,
  });

  const { uploading, progress, confirmSubmit } = useSubmitAssignment(
    assignment,
    {
      content: removeAttachment ? initialContent : content,
      picked: attachmentResult,
      customAttachmentName,
      removeAttachment,
    },
    () => {
      stopSavingDraft();
      if (isContentWaiting) {
        saveSubmissionDraft(assignment.id, {
          content,
          customAttachmentName: '',
          removeAttachment: false,
          picked: null,
        });
      }
      setSubmitted(true);
    },
  );

  // The upload's progress stays in sight however far the form is scrolled:
  // in the header's subtitle and a bar right below it.
  useHeaderTitle(
    navigation,
    t('assignmentSubmission'),
    uploading ? t('uploadingSubmission') : assignment.courseName,
  );

  // Not left while uploading, whichever way: the back or close button, the
  // sheet swiped down (its route is held too), Android's Back or the Electron
  // app's back keys.
  usePreventRemove(uploading, () => {});
  // Nor cut off by an update starting when the app comes back.
  useReloadHold(uploading);
  // Left once submitted, a render later: the upload's hold is still on when
  // it reports back.
  useEffect(() => {
    if (submitted) {
      navigation.goBack();
    }
  }, [navigation, submitted]);
  // A swipe back is turned off rather than undone: UIKit would take the page
  // away before React Navigation put it back.
  useLayoutEffect(() => {
    navigation.setOptions({ gestureEnabled: !uploading });
  }, [navigation, uploading]);

  const handleDraftDiscard = () => {
    Alert.alert(
      t('discardDraft'),
      t('discardDraftConfirmation'),
      [
        { text: t('cancel'), style: 'cancel' },
        {
          text: t('discard'),
          style: 'destructive',
          onPress: () => {
            setEdited(undefined);
            setCustomAttachmentName('');
            setRemoveRequested(false);
            handlePickedAttachmentRemove();
          },
        },
      ],
      { cancelable: true },
    );
  };

  const handlePickerOpen = () => {
    Keyboard.dismiss();
    // Windows and Linux have no photo library apart from their files: the
    // open dialog it is, as a desktop app's Attach does.
    if (isElectron()) {
      void handleDocumentPick();
      return;
    }
    showChoices({
      title: t('pickAttachment'),
      choices: [
        {
          label: t('chooseFile'),
          onPress: () => {
            void handleDocumentPick();
          },
        },
        {
          // Android's photo picker is "Photos"; Photo Library is Apple's.
          label: isAndroid() ? t('photos') : t('photoLibrary'),
          onPress: () => {
            void handlePhotoPick();
          },
        },
      ],
    });
  };

  const handleReplacementCancel = () => {
    setCustomAttachmentName('');
    setRemoveRequested(false);
    handlePickedAttachmentRemove();
  };

  const handleFileOpen = (
    attachment?: RemoteFile & { type?: string | null },
  ) => {
    if (attachment) {
      navigation.push('FileDetail', {
        attachment: toAttachmentFile(assignment, attachment),
      });
    }
  };

  const submitDisabled = !canSubmit({
    uploading,
    removeAttachment,
    content,
    picked: attachmentResult,
  });

  useHeaderButtons(navigation, 'right', [
    {
      id: 'submit',
      label: t('submit'),
      icon: 'upload',
      text: true,
      disabled: submitDisabled,
      onPress: confirmSubmit,
    },
  ]);

  const pickLabel = attachmentResult
    ? t('chooseAnotherAttachment')
    : submittedAttachment
      ? t('replaceUploadedAttachment')
      : t('pickAttachment');

  return (
    // A file dragged in from the file manager becomes the attachment
    // (Electron).
    <FileDropTarget
      onDrop={handleFileDrop}
      onDropFailed={() => toast(t('dropFailed'), 'error')}
      disabled={uploading || removeAttachment}
    >
      <FormScreen>
        <Form testID="assignmentSubmission">
          <FormSection>
            <FormTitle
              title={title}
              subtitle={deadlineSubtitle}
              testID="submissionTitle"
            />
          </FormSection>
          <FormSection
            title={t('submissionContent')}
            footer={
              isContentWaiting
                ? t('contentWaitsForRemoval')
                : removeAttachment
                  ? t('contentLockedByRemoval')
                  : t('draftSaved')
            }
            footerHidden={!hasDraft && !removeAttachment}
          >
            {removeAttachment ? (
              // A field of its own: one field would report the submitted
              // answer back as typed, over the edited one.
              <FormTextField
                key="submitted"
                multiline
                disabled
                label={t('submissionContent')}
                value={initialContent}
                onChangeText={() => {}}
                testID="submissionContent"
              />
            ) : (
              <FormTextField
                key="edited"
                multiline
                disabled={uploading}
                placeholder={t('assignmentSubmissionContentPlaceholder')}
                label={t('submissionContent')}
                value={content}
                onChangeText={text =>
                  setEdited(text === initialContent ? undefined : text)
                }
                testID="submissionContent"
              />
            )}
          </FormSection>
          <FormSection
            title={t('submissionAttachment')}
            footer={
              submitTime
                ? formatDate(submitTime, 'lastSubmittedAtFormat')
                : undefined
            }
          >
            {submittedAttachment ? (
              <FormFile
                title={submittedAttachment.name}
                icon="file"
                struck={!!attachmentResult || removeAttachment}
                disabled={uploading}
                onPress={() => handleFileOpen(submittedAttachment)}
              />
            ) : null}
            {attachmentResult ? (
              <FormFile
                title={attachmentResult.name}
                icon="file"
                detail={isShared ? t('previouslyShared') : undefined}
                disabled={uploading}
                onPress={() => handleFileOpen(toRemoteFile(attachmentResult))}
              />
            ) : null}
            {attachmentResult ? (
              <FormTextField
                plain
                disabled={uploading}
                placeholder={t('assignmentSubmissionFilenamePlaceholder')}
                label={t('assignmentSubmissionFilenamePlaceholder')}
                value={customAttachmentName}
                onChangeText={setCustomAttachmentName}
                format={sanitizeCustomAttachmentName}
                testID="submissionFilename"
              />
            ) : null}
            {!removeAttachment ? (
              <FormButton
                title={pickLabel}
                icon="addFile"
                disabled={uploading}
                onPress={handlePickerOpen}
                testID="pickAttachment"
              />
            ) : null}
            {attachmentResult ? (
              <FormButton
                title={
                  submittedAttachment
                    ? t('cancelReplacement')
                    : t('removePickedAttachment')
                }
                icon={submittedAttachment ? 'undo' : 'remove'}
                disabled={uploading}
                onPress={
                  submittedAttachment
                    ? handleReplacementCancel
                    : handlePickedAttachmentRemove
                }
              />
            ) : null}
            {submittedAttachment && !attachmentResult ? (
              <FormButton
                title={
                  removeAttachment
                    ? t('cancelRemoval')
                    : t('removeUploadedAttachment')
                }
                icon={removeAttachment ? 'undo' : 'delete'}
                disabled={uploading}
                onPress={() => setRemoveRequested(!removeAttachment)}
              />
            ) : null}
          </FormSection>
          {hasDraft ? (
            <FormSection>
              <FormButton
                title={t('discardDraftEllipsis')}
                icon="delete"
                disabled={uploading}
                onPress={handleDraftDiscard}
              />
            </FormSection>
          ) : null}
        </Form>
        {uploading ? (
          <PageProgressBar
            progress={progress}
            accessibilityLabel={t('uploadingSubmission')}
            testID="uploadProgress"
          />
        ) : null}
      </FormScreen>
    </FileDropTarget>
  );
};

export default AssignmentSubmission;
