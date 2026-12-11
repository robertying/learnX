import { useEffect, useEffectEvent } from 'react';
import Share, { type SharedItem } from '../../modules/share';
import { t } from 'helpers/i18n';
import { copyFileToCache } from 'services/files/share';
import { toast } from 'components/Toast';
import {
  setPendingAssignmentData,
  usePendingAssignmentStore,
} from 'data/pendingAssignment';
import { holdUpdateStart } from 'services/ota';
import { isAndroid } from 'helpers/platform';

/**
 * Keeps a file shared to learnX, at launch or while running, so that it can be
 * attached to an assignment submission. The file only waits in this run of
 * the JS, and sharing it is what brings the app back, so from then until a
 * submission takes it no over-the-air update starts (`services/ota`).
 */
const useShareHandler = () => {
  const handleShare = useEffectEvent(async (item: SharedItem) => {
    if (item.kind === 'unsupported') {
      toast(t('shareUnsupported'), 'error', { duration: 3 * 1000 });
      return;
    }

    const letUpdateStart = holdUpdateStart();
    let uri = item.uri;
    // Android hands over a content URI that may stop working once the sharing
    // app is done; iOS's share extension already copied the file to the app
    // group.
    if (isAndroid()) {
      try {
        uri = await copyFileToCache(uri);
      } catch {
        letUpdateStart();
        toast(t('shareError'), 'error', { duration: 3 * 1000 });
        return;
      }
    }

    setPendingAssignmentData({ data: uri, mimeType: item.mimeType });
    const unsubscribe = usePendingAssignmentStore.subscribe(({ data }) => {
      if (!data) {
        unsubscribe();
        letUpdateStart();
      }
    });
    toast(t('shareReceived'), 'success', { duration: 5 * 1000 });
  });

  useEffect(() => {
    if (!Share) {
      return;
    }
    const initial = Share.takeSharedItem();
    if (initial) {
      void handleShare(initial);
    }
    const sub = Share.addListener('onShare', item => {
      void handleShare(item);
    });
    return () => sub.remove();
  }, []);
};

export default useShareHandler;
