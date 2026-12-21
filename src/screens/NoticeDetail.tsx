import { useEffect } from 'react';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import dayjs from 'dayjs';
import FormWebView from 'components/FormWebView';
import { NoticeDetailParamList } from 'navigation/types';
import { formatDate, t } from 'helpers/i18n';
import { formatServerFileSize } from 'helpers/filename';
import { toAttachmentFile } from 'helpers/attachments';
import { Notice } from 'data/types/state';
import { useNotice } from 'data/content';
import { openNotice } from 'data/serverActions';
import NotFound from 'components/NotFound';
import useHeaderTitle from 'hooks/useHeaderTitle';
import { useMinute } from 'hooks/useClock';
import {
  Form,
  FormFile,
  FormScreen,
  FormSection,
  FormParagraph,
  FormTitle,
} from 'components/Form';
import { useItemRestoration, useWindowTitle } from 'hooks/useWindow';

type Props = NativeStackScreenProps<NoticeDetailParamList, 'NoticeDetail'>;

const NoticeDetail: React.FC<Props> = ({ route, navigation }) => {
  const notice = useNotice(route.params.id);

  useHeaderTitle(navigation, notice?.courseName, notice?.courseTeacherName);
  useWindowTitle(notice?.title);
  useItemRestoration({ type: 'notice', id: route.params.id });

  if (!notice) {
    return <NotFound />;
  }

  return <NoticeDetailContent notice={notice} navigation={navigation} />;
};

const NoticeDetailContent: React.FC<{
  notice: Notice;
  navigation: Props['navigation'];
}> = ({ notice, navigation }) => {
  const now = useMinute();

  const {
    id,
    url,
    title,
    publisher,
    publishTime,
    expireTime,
    content,
    attachment,
  } = notice;

  // Opening the notice's page marks it read on the server (now, or once the
  // app is back online); the cached list shows it right away.
  useEffect(() => {
    openNotice(id, url);
  }, [url, id]);

  const subtitle = [
    [publisher, formatDate(publishTime, 'dateTimeFormat')]
      .filter(Boolean)
      .join(' · '),
    expireTime
      ? formatDate(
          expireTime,
          dayjs(expireTime).isAfter(now)
            ? 'noticeExpireTimeFormat'
            : 'noticeExpiredTimeFormat',
        )
      : null,
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <FormScreen testID="notice-detail" collapsable={false}>
      <Form>
        <FormSection>
          <FormTitle title={title} subtitle={subtitle} />
        </FormSection>
        {attachment ? (
          <FormSection title={t('attachment')}>
            <FormFile
              title={attachment.name}
              detail={formatServerFileSize(attachment.size)}
              icon="file"
              onPress={() =>
                navigation.push('FileDetail', {
                  attachment: toAttachmentFile(notice, attachment),
                })
              }
            />
          </FormSection>
        ) : null}
        <FormSection>
          {content?.trim() ? (
            <FormWebView content={content} accessibilityLabel={title} />
          ) : (
            <FormParagraph text={t('noNoticeContent')} />
          )}
        </FormSection>
      </Form>
    </FormScreen>
  );
};

export default NoticeDetail;
