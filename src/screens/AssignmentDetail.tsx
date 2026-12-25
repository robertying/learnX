import dayjs from 'dayjs';
import {
  ExcellentHomework,
  HomeworkCompletionType,
  HomeworkSubmissionType,
  RemoteFile,
} from '@robertying/thu-learn-lib';
import FormWebView from 'components/FormWebView';
import {
  AssignmentDetailParamList,
  MainStackScreenProps,
} from 'navigation/types';
import useDetailNavigator from 'hooks/useDetailNavigator';
import useHeaderButtons from 'hooks/useHeaderButtons';
import { useMinute } from 'hooks/useClock';
import { removeTags } from 'helpers/text';
import { formatServerFileSize } from 'helpers/filename';
import { toAttachmentFile } from 'helpers/attachments';
import { formatDate, formatLiteral, t } from 'helpers/i18n';
import {
  formatDeadlineBesideDate,
  deadlineTone,
  getDeadlineUrgency,
  formatGrade,
} from 'helpers/assignments';
import { Assignment } from 'data/types/state';
import {
  useAssignment,
  useAssignmentDetail,
  useExcellentHomeworkDetail,
} from 'data/content';
import { useHasSubmissionDraft } from 'data/submissionDrafts';
import NotFound from 'components/NotFound';
import useHeaderTitle from 'hooks/useHeaderTitle';
import {
  Form,
  FormEmpty,
  FormFile,
  FormLink,
  FormParagraph,
  type FormRowPosition,
  FormScreen,
  FormSection,
  FormText,
  FormTitle,
  FormView,
} from 'components/Form';
import { useItemRestoration, useWindowTitle } from 'hooks/useWindow';

type Props = MainStackScreenProps<
  AssignmentDetailParamList,
  'AssignmentDetail'
>;

const AssignmentDetail: React.FC<Props> = ({ route, navigation }) => {
  const assignment = useAssignment(route.params.id);

  useHeaderTitle(
    navigation,
    assignment?.courseName,
    assignment?.courseTeacherName,
  );
  useWindowTitle(assignment?.title);
  useItemRestoration({ type: 'assignment', id: route.params.id });

  if (!assignment) {
    return <NotFound />;
  }

  return (
    <AssignmentDetailContent assignment={assignment} navigation={navigation} />
  );
};

/** An excellent homework, its attachment fetched when it's shown. */
const ExcellentHomeworkRow: React.FC<{
  homework: ExcellentHomework;
  onFileOpen: (file?: RemoteFile) => void;
  /** Set by `FormSection` on Android, for the row's corners. */
  position?: FormRowPosition;
}> = ({ homework, onFileOpen, position }) => {
  const { gradeAttachment, submittedAttachment, author } =
    useExcellentHomeworkDetail(homework);
  const homeworkAttachment = gradeAttachment || submittedAttachment;
  // The list leaves the name out when it names no author.
  const authorName =
    author.anonymous || !author.name ? t('anonymous') : author.name;
  return (
    <FormFile
      title={homeworkAttachment?.name ?? homework.title}
      subtitle={t('excellentWorkBy', { name: authorName })}
      icon="excellent"
      disabled={!homeworkAttachment}
      onPress={() => onFileOpen(homeworkAttachment)}
      position={position}
    />
  );
};

const AssignmentDetailContent: React.FC<{
  assignment: Assignment;
  navigation: Props['navigation'];
}> = ({ assignment, navigation }) => {
  const detailNavigator = useDetailNavigator();
  const hasDraft = useHasSubmissionDraft(assignment.id);
  const missingDetail = useAssignmentDetail(assignment);

  const {
    id,
    title,
    deadline,
    lateSubmissionDeadline,
    description,
    completionType,
    submissionType,
    attachment,
    submitted,
    isLateSubmission,
    submitTime,
    submittedAttachment,
    submittedContent,
    graded,
    graderName,
    gradeTime,
    grade,
    gradeLevel,
    gradeAttachment,
    gradeContent,
    answerAttachment,
    answerContent,
    excellentHomeworkList,
  } = assignment;

  const now = useMinute();
  const urgency = getDeadlineUrgency(deadline, now, submitted);
  const closed = dayjs(now).isAfter(dayjs(deadline));
  // Past the deadline but still taking late submissions.
  const lateOpen =
    !!lateSubmissionDeadline && dayjs(now).isBefore(lateSubmissionDeadline);
  // Submissions are taken until the late submission deadline, when there is
  // one, as the late submission reminders say.
  const submittable = !closed || lateOpen;

  // An empty description shows as text, with no web view to wait for.
  const hasDescription = !!description?.trim();

  const handleFileOpen = (remoteFile?: RemoteFile) => {
    if (remoteFile) {
      navigation.push('FileDetail', {
        attachment: toAttachmentFile(assignment, remoteFile),
      });
    }
  };

  const handleSubmit = () => {
    if (detailNavigator) {
      detailNavigator.push('AssignmentSubmission', { id });
    } else {
      navigation.navigate('AssignmentSubmissionStack', {
        screen: 'AssignmentSubmission',
        params: { id },
      });
    }
  };

  useHeaderButtons(navigation, 'right', [
    submissionType !== HomeworkSubmissionType.OFFLINE && {
      id: 'submit',
      label: t('submit'),
      icon: 'upload',
      disabled: !submittable,
      onPress: handleSubmit,
    },
  ]);

  // When and how it was handed in: the status row's, or with the submission
  // once the status row shows the grade.
  const submittedTitle = isLateSubmission ? t('submittedLate') : t('submitted');
  const submittedTime = submitTime
    ? formatDate(
        submitTime,
        isLateSubmission ? 'submittedLateAtFormat' : 'submittedAtFormat',
      )
    : undefined;
  const submittedIcon = isLateSubmission ? 'submittedLate' : 'done';

  const submittedText = removeTags(submittedContent);
  const gradeText = removeTags(gradeContent);
  const answerText = removeTags(answerContent);

  return (
    <FormScreen testID="assignment-detail" collapsable={false}>
      <Form>
        <FormSection>
          <FormTitle
            title={title}
            subtitle={[
              completionType === HomeworkCompletionType.GROUP
                ? t('assignmentGroupCompletion')
                : t('assignmentIndividualCompletion'),
              submissionType === HomeworkSubmissionType.OFFLINE
                ? t('assignmentOfflineSubmission')
                : t('assignmentOnlineSubmission'),
            ].join(' · ')}
          />
        </FormSection>
        <FormSection>
          <FormText
            title={t('deadline')}
            subtitle={formatDate(deadline, 'dateTimeFormat')}
            detail={formatDeadlineBesideDate(deadline, now)}
            detailTint={urgency && deadlineTone[urgency]}
            icon="deadline"
          />
          {lateSubmissionDeadline ? (
            <FormText
              title={t('lateDeadline')}
              subtitle={formatDate(lateSubmissionDeadline, 'dateTimeFormat')}
              icon="lateSubmission"
            />
          ) : null}
          {graded ? (
            <FormText
              title={t('grade')}
              subtitle={
                graderName
                  ? formatDate(gradeTime, 'gradedByAtFormat', {
                      grader: formatLiteral(graderName),
                    })
                  : formatDate(gradeTime, 'gradedAtFormat')
              }
              detail={formatGrade({ grade, gradeLevel }) ?? t('graded')}
              detailTint="accent"
              icon="grade"
            />
          ) : (
            <FormText
              title={submitted ? submittedTitle : t('notSubmitted')}
              subtitle={submitted ? submittedTime : undefined}
              icon={
                submitted
                  ? submittedIcon
                  : !closed
                    ? 'unfinished'
                    : lateOpen
                      ? 'lateSubmission'
                      : 'missed'
              }
            />
          )}
          {hasDraft ? (
            <FormLink
              title={t('unsubmittedDraft')}
              icon="edit"
              onPress={handleSubmit}
            />
          ) : null}
        </FormSection>
        <FormSection title={t('description')}>
          {hasDescription ? (
            <FormWebView
              content={description ?? ''}
              accessibilityLabel={t('description')}
            />
          ) : missingDetail === 'loading' ? (
            <FormView loading>
              <></>
            </FormView>
          ) : missingDetail === 'failed' ? (
            <FormEmpty text={t('assignmentDescriptionFailed')} />
          ) : !attachment ? (
            <FormEmpty text={t('noAssignmentDescription')} />
          ) : null}
          {attachment ? (
            <FormFile
              title={attachment.name}
              detail={formatServerFileSize(attachment.size)}
              icon="file"
              onPress={() => handleFileOpen(attachment)}
            />
          ) : null}
        </FormSection>
        {submitted && (submittedText || submittedAttachment || graded) ? (
          <FormSection title={t('yourSubmission')}>
            {graded ? (
              <FormText
                title={submittedTitle}
                subtitle={submittedTime}
                icon={submittedIcon}
              />
            ) : null}
            {submittedText ? <FormParagraph text={submittedText} /> : null}
            {submittedAttachment ? (
              <FormFile
                title={submittedAttachment.name}
                detail={formatServerFileSize(submittedAttachment.size)}
                icon="file"
                onPress={() => handleFileOpen(submittedAttachment)}
              />
            ) : null}
          </FormSection>
        ) : null}
        {graded && (gradeText || gradeAttachment) ? (
          <FormSection title={t('graderComments')}>
            {gradeText ? <FormParagraph text={gradeText} /> : null}
            {gradeAttachment ? (
              <FormFile
                title={gradeAttachment.name}
                detail={formatServerFileSize(gradeAttachment.size)}
                icon="file"
                onPress={() => handleFileOpen(gradeAttachment)}
              />
            ) : null}
          </FormSection>
        ) : null}
        {answerText || answerAttachment ? (
          <FormSection title={t('answer')}>
            {answerText ? <FormParagraph text={answerText} /> : null}
            {answerAttachment ? (
              <FormFile
                title={answerAttachment.name}
                detail={formatServerFileSize(answerAttachment.size)}
                icon="answer"
                onPress={() => handleFileOpen(answerAttachment)}
              />
            ) : null}
          </FormSection>
        ) : null}
        {excellentHomeworkList?.length ? (
          <FormSection title={t('excellentWork')}>
            {excellentHomeworkList.map(excellentHomework => (
              <ExcellentHomeworkRow
                key={excellentHomework.id}
                homework={excellentHomework}
                onFileOpen={handleFileOpen}
              />
            ))}
          </FormSection>
        ) : null}
      </Form>
    </FormScreen>
  );
};

export default AssignmentDetail;
