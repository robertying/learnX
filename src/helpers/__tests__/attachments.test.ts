import { toAttachmentFile } from 'helpers/attachments';

const course = { courseId: 'c1', courseName: 'Calculus' };
const remote = {
  id: 'f1',
  name: 'report.docx',
  downloadUrl: 'https://learn.tsinghua.edu.cn/f1',
  previewUrl: '',
  size: '1 MB',
};

describe('toAttachmentFile', () => {
  it('keys the download by the attachment, not the notice or assignment', () => {
    expect(toAttachmentFile(course, remote)).toEqual({
      id: 'f1',
      courseId: 'c1',
      courseName: 'Calculus',
      title: 'report',
      downloadUrl: 'https://learn.tsinghua.edu.cn/f1',
      fileType: 'docx',
      size: '1 MB',
    });
  });

  it('leaves the size out when the attachment has none', () => {
    expect(
      toAttachmentFile(course, { ...remote, size: '' }),
    ).not.toHaveProperty('size');
  });

  it('takes the extension from the MIME type when there is one', () => {
    expect(
      toAttachmentFile(course, {
        ...remote,
        name: 'scan',
        type: 'application/pdf',
      }).fileType,
    ).toBe('pdf');
  });

  it('leaves the type empty when neither gives one', () => {
    expect(
      toAttachmentFile(course, {
        ...remote,
        name: 'scan',
        type: 'application/x-unknown-thing',
      }).fileType,
    ).toBe('');
  });
});
