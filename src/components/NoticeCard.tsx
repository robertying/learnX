import { Notice } from 'data/types/state';
import { formatListTime } from 'helpers/listTime';
import { useToday } from 'hooks/useClock';
import { getTargetUrl } from 'helpers/openTarget';
import ContentCard, {
  getCardPreview,
  type ContentCardProps,
} from './ContentCard';

export interface NoticeCardProps extends ContentCardProps {
  data: Notice;
}

const NoticeCard: React.FC<NoticeCardProps> = ({
  data: {
    id,
    title,
    content,
    courseName,
    publisher,
    publishTime,
    markedImportant,
    hasRead,
    attachment,
  },
  hideCourseName,
  highlight,
  ...restProps
}) => {
  // Re-renders the row at midnight, past the list's row memoization.
  const today = useToday();
  const time = formatListTime(publishTime, today);

  return (
    <ContentCard
      {...restProps}
      link={getTargetUrl({ type: 'notice', id })}
      testID="notice-card"
      overline={hideCourseName ? publisher : courseName}
      unread={!hasRead}
      title={title}
      preview={getCardPreview(content, highlight)}
      highlight={highlight}
      flags={[attachment && 'attachment', markedImportant && 'important']}
      trailing={time}
      status={time}
    />
  );
};

export default NoticeCard;
