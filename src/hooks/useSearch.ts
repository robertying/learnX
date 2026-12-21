import { useDeferredValue, useState } from 'react';
import dayjs from 'dayjs';
import Fuse, { IFuseOptions } from 'fuse.js';
import { Assignment, File, Notice } from 'data/types/state';
import {
  hasHan,
  splitQuery,
  SearchHit,
  SearchSpec,
  SearchTier,
  searchHits,
} from 'helpers/search';
import { removeTags } from 'helpers/text';
import { useMinute } from 'hooks/useClock';

const noticeSpec: SearchSpec<Notice> = {
  fields: [
    { get: n => n.title, tier: SearchTier.Title, abbreviations: true },
    { get: n => n.courseName, tier: SearchTier.Course, abbreviations: true },
    { get: n => n.attachment?.name, tier: SearchTier.Name },
    { get: n => [n.publisher, n.courseTeacherName], tier: SearchTier.Person },
    { get: n => removeTags(n.content), tier: SearchTier.Body },
  ],
  attention: n => !n.hasRead,
};

const assignmentSpec: SearchSpec<Assignment> = {
  fields: [
    { get: a => a.title, tier: SearchTier.Title, abbreviations: true },
    { get: a => a.courseName, tier: SearchTier.Course, abbreviations: true },
    {
      get: a => [
        a.attachment?.name,
        a.submittedAttachment?.name,
        a.gradeAttachment?.name,
        a.answerAttachment?.name,
      ],
      tier: SearchTier.Name,
    },
    { get: a => [a.courseTeacherName, a.graderName], tier: SearchTier.Person },
    {
      get: a => [
        removeTags(a.description),
        removeTags(a.submittedContent),
        removeTags(a.gradeContent),
        removeTags(a.answerContent),
      ],
      tier: SearchTier.Body,
    },
  ],
  attention: (a, now) => !a.submitted && dayjs(a.deadline).valueOf() > now,
};

const fileSpec: SearchSpec<File> = {
  fields: [
    { get: f => f.title, tier: SearchTier.Title, abbreviations: true },
    { get: f => f.courseName, tier: SearchTier.Course, abbreviations: true },
    { get: f => [f.category?.title, f.fileType], tier: SearchTier.Name },
    { get: f => f.courseTeacherName, tier: SearchTier.Person },
    { get: f => removeTags(f.description), tier: SearchTier.Body },
  ],
  attention: f => f.isNew,
};

/**
 * The fuzzy pass for English typos (`deadlnie`, `assigment`), run only when
 * nothing matches exactly. Each word of the query has to match some field
 * (token search, all words), with up to one wrong letter in four, counted
 * against the closest stretch of a field. Bodies are left out: long text
 * holds a near match for almost any word.
 */
const buildFuzzyOptions = <T>(spec: SearchSpec<T>): IFuseOptions<T> => ({
  keys: spec.fields
    .filter(field => field.tier !== SearchTier.Body)
    .map((field, i) => ({
      name: String(i),
      getFn: (item: T) => {
        const value = field.get(item);
        return (Array.isArray(value) ? value : [value]).filter(
          (text): text is string => !!text,
        );
      },
    })),
  useTokenSearch: true,
  tokenMatch: 'all',
  threshold: 0.25,
});

/** Whether a query may have a typo the fuzzy pass could fix. */
const isFuzzyQuery = (query: string) =>
  !hasHan(query) && splitQuery(query).some(word => word.length >= 4);

export type SearchKind = 'notice' | 'assignment' | 'file';

/** A result of any kind, as the overview's top hits list them. */
export type TopHit =
  | { kind: 'notice'; item: Notice }
  | { kind: 'assignment'; item: Assignment }
  | { kind: 'file'; item: File };

export interface SearchResults {
  /** The query's words, for showing where results matched. */
  words: string[];
  notices: Notice[];
  assignments: Assignment[];
  files: File[];
  /**
   * The best results of every kind, at most `topHitCount`: those where every
   * word matched a title or a course name. Empty for a fuzzy match.
   */
  topHits: TopHit[];
}

export const topHitCount = 3;

const noResults: SearchResults = {
  words: [],
  notices: [],
  assignments: [],
  files: [],
  topHits: [],
};

const getItems = <T>(hits: SearchHit<T>[]) => hits.map(({ item }) => item);

/** The ids of the items needing attention, of each kind, for one query. */
interface Attention {
  query: string;
  notice: Set<string>;
  assignment: Set<string>;
  file: Set<string>;
}

const findIdsNeedingAttention = <T extends { id: string }>(
  list: readonly T[],
  spec: SearchSpec<T>,
  now: number,
) =>
  new Set(list.filter(item => spec.attention(item, now)).map(item => item.id));

/**
 * `spec` with attention read from `ids`; an item that came in after them
 * (a refresh during the search) doesn't need it.
 */
const withAttention = <T extends { id: string }>(
  spec: SearchSpec<T>,
  ids: Set<string>,
): SearchSpec<T> => ({ ...spec, attention: item => ids.has(item.id) });

/**
 * The notices, assignments and files that match `query`, best first (see
 * `helpers/search`; what needs attention as of when the query was made), and
 * the best of them all. The search follows typing at
 * a lower priority (`useDeferredValue`), so a keystroke shows before the
 * search finishes.
 */
export default function useSearch(
  notices: Notice[],
  assignments: Assignment[],
  files: File[],
  query: string,
): SearchResults {
  const deferredQuery = useDeferredValue(query);
  const now = useMinute();

  // What needs attention as the query was made: opening a result marks it
  // read (or seen), and ranking by the live state would move it down the
  // list behind the one coming back to it. A new query ranks afresh.
  const getAttention = (): Attention => ({
    query: deferredQuery,
    notice: findIdsNeedingAttention(notices, noticeSpec, now),
    assignment: findIdsNeedingAttention(assignments, assignmentSpec, now),
    file: findIdsNeedingAttention(files, fileSpec, now),
  });
  const [savedAttention, setSavedAttention] = useState(getAttention);
  let attention = savedAttention;
  if (attention.query !== deferredQuery) {
    attention = getAttention();
    setSavedAttention(attention);
  }

  const words = splitQuery(deferredQuery);
  if (!words.length) {
    return noResults;
  }
  const hits = {
    notice: searchHits(
      notices,
      deferredQuery,
      withAttention(noticeSpec, attention.notice),
      now,
    ),
    assignment: searchHits(
      assignments,
      deferredQuery,
      withAttention(assignmentSpec, attention.assignment),
      now,
    ),
    file: searchHits(
      files,
      deferredQuery,
      withAttention(fileSpec, attention.file),
      now,
    ),
  };
  const found = hits.notice.length + hits.assignment.length + hits.file.length;
  if (found) {
    // Every word in a title or course name (an abbreviation of one counts).
    const topScore = words.length * SearchTier.Course * 10;
    const topHits = (['assignment', 'notice', 'file'] as const)
      .flatMap(kind =>
        hits[kind]
          .filter(hit => hit.score >= topScore)
          .map(hit => ({ ...hit, kind })),
      )
      .sort((a, b) => b.score - a.score)
      .slice(0, topHitCount)
      .map(({ kind, item }) => ({ kind, item }) as TopHit);
    return {
      words,
      notices: getItems(hits.notice),
      assignments: getItems(hits.assignment),
      files: getItems(hits.file),
      topHits,
    };
  }
  if (!isFuzzyQuery(deferredQuery)) {
    return { ...noResults, words };
  }
  const searchFuzzily = <T>(list: T[], spec: SearchSpec<T>) =>
    new Fuse(list, buildFuzzyOptions(spec))
      .search(deferredQuery)
      .map(result => result.item);
  return {
    words,
    notices: searchFuzzily(notices, noticeSpec),
    assignments: searchFuzzily(assignments, assignmentSpec),
    files: searchFuzzily(files, fileSpec),
    topHits: [],
  };
}
