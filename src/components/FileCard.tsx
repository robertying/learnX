import { formatServerFileSize } from 'helpers/filename';
import { File } from 'data/types/state';
import { formatListTime } from 'helpers/listTime';
import { useToday } from 'hooks/useClock';
import { getTargetUrl } from 'helpers/openTarget';
import ContentCard, {
  getCardPreview,
  type ContentCardProps,
} from './ContentCard';

export interface FileCardProps extends ContentCardProps {
  data: File;
  /** Leaves out the category's name, in a list of one category's files. */
  hideCategory?: boolean;
}

const FileCard: React.FC<FileCardProps> = ({
  data: {
    id,
    title,
    description,
    courseName,
    size,
    fileType,
    markedImportant,
    isNew,
    uploadTime,
    category,
  },
  hideCourseName,
  hideCategory,
  highlight,
  ...restProps
}) => {
  // Re-renders the row at midnight, past the list's row memoization.
  const today = useToday();
  const details = [
    hideCategory ? undefined : category?.title,
    fileType?.toUpperCase(),
    size && formatServerFileSize(size),
  ]
    .filter(Boolean)
    .join(' · ');
  const strippedDescription = getCardPreview(description, highlight);
  const time = formatListTime(uploadTime, today);

  return (
    <ContentCard
      {...restProps}
      link={getTargetUrl({ type: 'file', id })}
      testID="file-card"
      overline={hideCourseName ? undefined : courseName}
      unread={!!isNew}
      title={title}
      preview={
        strippedDescription ? `${details}\n${strippedDescription}` : details
      }
      highlight={highlight}
      flags={[markedImportant && 'important']}
      trailing={time}
      status={time}
    />
  );
};

export default FileCard;
