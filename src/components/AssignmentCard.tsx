import { Assignment } from 'data/types/state';
import {
  formatDeadline,
  deadlineTone,
  getDeadlineUrgency,
  formatGrade,
} from 'helpers/assignments';
import { t } from 'helpers/i18n';
import { useMinute } from 'hooks/useClock';
import { CardPill } from './CardRow';
import { getTargetUrl } from 'helpers/openTarget';
import ContentCard, {
  getCardPreview,
  type ContentCardProps,
} from './ContentCard';

export interface AssignmentCardProps extends ContentCardProps {
  data: Assignment;
}

const AssignmentCard: React.FC<AssignmentCardProps> = ({
  data: {
    id,
    courseName,
    courseTeacherName,
    title,
    description,
    deadline,
    attachment,
    submitted,
    graded,
    grade,
    gradeLevel,
    answerContent,
    answerAttachment,
    isLateSubmission,
  },
  hideCourseName,
  highlight,
  ...restProps
}) => {
  const now = useMinute();
  const dueText = formatDeadline(deadline, now);
  const urgency = getDeadlineUrgency(deadline, now, submitted);

  const gradeText = formatGrade({ grade, gradeLevel }) ?? t('graded');
  const submittedText = isLateSubmission ? t('submittedLate') : t('submitted');
  const statusText = graded ? gradeText : submitted ? submittedText : dueText;
  const overline = hideCourseName ? courseTeacherName : courseName;
  const hasAnswer = !!(answerContent || answerAttachment);

  const status = graded ? (
    <CardPill testID="grade" tone="primary">
      {gradeText}
    </CardPill>
  ) : submitted ? (
    <CardPill testID="submitted" tone={isLateSubmission ? 'orange' : 'green'}>
      {submittedText}
    </CardPill>
  ) : urgency ? (
    <CardPill testID="due-soon" tone={deadlineTone[urgency]} icon="deadline">
      {dueText}
    </CardPill>
  ) : (
    dueText
  );

  return (
    <ContentCard
      {...restProps}
      link={getTargetUrl({ type: 'assignment', id })}
      testID="assignment-card"
      overline={overline}
      title={title}
      preview={getCardPreview(description, highlight)}
      highlight={highlight}
      flags={[attachment && 'attachment', hasAnswer && 'answer']}
      trailing={status}
      status={statusText}
    />
  );
};

export default AssignmentCard;
