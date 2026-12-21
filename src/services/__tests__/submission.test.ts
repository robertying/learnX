import { dataSource } from 'data/source';
import type { PickedAttachment } from 'data/submissionDrafts';
import {
  canSubmit,
  getDefaultAttachmentName,
  getInitialSubmissionContent,
  toRemoteFile,
  sanitizeCustomAttachmentName,
  sendSubmission,
  toSubmissionHtml,
  uploadAttachment,
} from 'services/submission';

jest.mock('data/source', () => ({
  dataSource: { submitAssignment: jest.fn() },
}));

const picked: PickedAttachment = {
  uri: 'file:///tmp/scan.pdf',
  type: 'application/pdf',
  name: 'scan.pdf',
  size: 2048,
};

describe('getInitialSubmissionContent', () => {
  it('keeps paragraphs and blank lines when an answer is edited and resubmitted', () => {
    const submitted = '<p>First</p><p>&nbsp;</p><p>Second</p>';
    const text = getInitialSubmissionContent(submitted);
    expect(text).toBe('First\n\nSecond');
    expect(toSubmissionHtml(text + '!', submitted)).toBe(
      '<p>First</p><p>&nbsp;</p><p>Second!</p>',
    );
  });

  it('keeps explicit breaks without splitting hidden text or changing unedited HTML', () => {
    const submitted =
      '<p>A<br />B</p>\n<p class="answer"><b>C</b> &amp; D</p><script>x<br>y</script><!-- hidden<br>comment -->';
    const text = getInitialSubmissionContent(submitted);
    expect(text).toBe('A\nB\nC & D');
    expect(toSubmissionHtml(text, submitted)).toBe(submitted);
  });

  it('strips tags and the stray comment end', () => {
    expect(getInitialSubmissionContent('<p>My <b>answer</b></p>-->')).toBe(
      'My answer',
    );
    expect(getInitialSubmissionContent(undefined)).toBe('');
  });
});

describe('getDefaultAttachmentName', () => {
  it('names the file after the assignment, by locale', () => {
    expect(getDefaultAttachmentName('HW1', 'image/jpeg', false)).toBe(
      'HW1 Submission.jpg',
    );
    expect(getDefaultAttachmentName('HW1', 'image/png', true)).toBe(
      'HW1-提交.png',
    );
  });

  it('falls back to a binary extension', () => {
    expect(getDefaultAttachmentName('HW1', null, false)).toBe(
      'HW1 Submission.bin',
    );
  });
});

describe('sanitizeCustomAttachmentName', () => {
  it('drops every dot', () => {
    expect(sanitizeCustomAttachmentName('final.v2.pdf')).toBe('finalv2pdf');
  });
});

describe('uploadAttachment', () => {
  it('is undefined without a picked file', () => {
    expect(uploadAttachment(null, 'name')).toBeUndefined();
  });

  it('keeps the picked name when no custom name is given', () => {
    expect(uploadAttachment(picked, '  ')).toEqual({
      uri: picked.uri,
      name: 'scan.pdf',
    });
  });

  it('renames with the picked extension', () => {
    expect(uploadAttachment(picked, ' Final ')).toEqual({
      uri: picked.uri,
      name: 'Final.pdf',
    });
  });
});

describe('canSubmit', () => {
  const base = {
    uploading: false,
    removeAttachment: false,
    content: '',
    picked: null,
  };

  it('needs content, a file or a removal', () => {
    expect(canSubmit(base)).toBe(false);
    expect(canSubmit({ ...base, content: 'x' })).toBe(true);
    expect(canSubmit({ ...base, picked })).toBe(true);
    expect(canSubmit({ ...base, removeAttachment: true })).toBe(true);
  });

  it('is off while uploading', () => {
    expect(canSubmit({ ...base, content: 'x', uploading: true })).toBe(false);
  });
});

describe('sendSubmission', () => {
  const onProgress = jest.fn();
  const attachment = { uri: picked.uri, name: 'scan.pdf' };

  it('keeps the answer when removing the attachment, as the website does', async () => {
    await sendSubmission({
      studentHomeworkId: 'hw',
      content: 'my answer',
      submittedContent: '<p>my answer</p>',
      removeAttachment: true,
      onProgress,
    });
    expect(dataSource.submitAssignment).toHaveBeenCalledWith('hw', {
      content: '<p>my answer</p>',
      attachment: undefined,
      onProgress,
      remove: true,
    });
  });

  it('does not upload a hidden replacement when removing the old file', async () => {
    await sendSubmission({
      studentHomeworkId: 'hw',
      content: '',
      attachment,
      removeAttachment: true,
      onProgress,
    });
    expect(dataSource.submitAssignment).toHaveBeenCalledWith('hw', {
      content: '',
      attachment: undefined,
      onProgress,
      remove: true,
    });
  });

  it('sends content and the attachment', async () => {
    await sendSubmission({
      studentHomeworkId: 'hw',
      content: 'answer',
      attachment,
      removeAttachment: false,
      onProgress,
    });
    expect(dataSource.submitAssignment).toHaveBeenCalledWith('hw', {
      content: '<p>answer</p>',
      attachment: attachment,
      onProgress,
      remove: false,
    });
  });

  it('sends nothing when there is nothing to send', async () => {
    await sendSubmission({
      studentHomeworkId: 'hw',
      content: '',
      removeAttachment: false,
      onProgress,
    });
    expect(dataSource.submitAssignment).not.toHaveBeenCalled();
  });

  it('passes failures on', async () => {
    jest
      .mocked(dataSource.submitAssignment)
      .mockRejectedValueOnce(new Error('Network'));
    await expect(
      sendSubmission({
        studentHomeworkId: 'hw',
        content: 'answer',
        removeAttachment: false,
        onProgress,
      }),
    ).rejects.toThrow('Network');
  });
});

describe('toRemoteFile', () => {
  it('shapes a picked file like a remote one', () => {
    expect(toRemoteFile(picked)).toEqual({
      id: '0000',
      name: 'scan.pdf',
      downloadUrl: picked.uri,
      previewUrl: picked.uri,
      size: '2048B',
      type: 'application/pdf',
    });
    expect(toRemoteFile({ ...picked, size: 0 }).size).toBe('');
  });
});

describe('toSubmissionHtml', () => {
  it('sends an edited answer as HTML, one paragraph per line', () => {
    expect(toSubmissionHtml('first line\n\n<b> & "quotes"')).toBe(
      '<p>first line</p><p>&nbsp;</p><p>&lt;b&gt; &amp; &quot;quotes&quot;</p>',
    );
  });

  it('sends the submitted HTML back as it is when the answer was not edited', () => {
    const submitted = '<p>Answer with <strong>bold</strong> text</p>';
    expect(toSubmissionHtml('Answer with bold text', submitted)).toBe(
      submitted,
    );
    expect(toSubmissionHtml('Changed', submitted)).toBe('<p>Changed</p>');
  });

  it('sends nothing for an empty answer', () => {
    expect(toSubmissionHtml('  ')).toBe('');
    expect(toSubmissionHtml('')).toBe('');
  });
});
