import { removePickedCopy } from 'services/files/picked';

jest.mock('expo-file-system', () =>
  require('test-utils/mocks/memoryFileSystem'),
);
const { __fs } =
  jest.requireMock<typeof import('test-utils/mocks/memoryFileSystem')>(
    'expo-file-system',
  );

const DOCUMENTS = 'file:///app/Documents';
const CACHES = 'file:///app/Caches';

beforeEach(() => __fs.reset());

describe('removePickedCopy', () => {
  it("deletes a picked file's copy with its folder, and nothing else", () => {
    __fs.write(`${CACHES}/picked/k1/essay.docx`, '1');
    __fs.write(`${CACHES}/picked/k2/other.docx`, '2');
    __fs.write(`${CACHES}/picked/loose.docx`, '3');
    __fs.write(`${DOCUMENTS}/SubmissionDrafts/a1/essay.docx`, '4');
    __fs.write(`${CACHES}/DocumentPicker/essay.docx`, '5');

    removePickedCopy(`${CACHES}/picked/k1/essay.docx`);
    removePickedCopy(`${CACHES}/picked/loose.docx`);
    removePickedCopy(`${DOCUMENTS}/SubmissionDrafts/a1/essay.docx`);
    removePickedCopy(`${CACHES}/DocumentPicker/essay.docx`);
    // Gone already
    removePickedCopy(`${CACHES}/picked/k1/essay.docx`);

    expect(__fs.files('file:///app')).toEqual([
      'Caches/DocumentPicker/essay.docx',
      'Caches/picked/k2/other.docx',
      'Caches/picked/loose.docx',
      'Documents/SubmissionDrafts/a1/essay.docx',
    ]);
  });
});
