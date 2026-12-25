import { ContentType, FailReason, Language } from '@robertying/thu-learn-lib';
import { AppState } from 'react-native';
import {
  defaultMockNetworkConfig,
  getMockNetworkConfig,
  MOCK_TIMEOUT_MS,
  mockSource,
  mockSubmitAssignment,
  setMockClassStartsIn,
  setMockNetworkConfig,
  setMockNewNotice,
  setMockScale,
} from 'data/mockSource';
import { largeMockSize } from 'data/mockScale';
import {
  mockAssignments,
  mockCourses,
  mockCurrentSemester,
  mockFavorites,
  mockFiles,
  mockNewNotice,
  mockNotices,
  mockSemesterStart,
  mockSemesters,
} from 'data/mock';

beforeEach(() => {
  setMockNetworkConfig({ ...defaultMockNetworkConfig, latency: 'none' });
});

describe('mockSource', () => {
  it('answers with the mock data, minus the fields the app adds', async () => {
    const all = (
      await Promise.all(
        [...new Set(mockNotices.map(n => n.courseId))].map(courseId =>
          mockSource.getNotificationList(courseId),
        ),
      )
    ).flat();
    expect(all.map(n => n.id).sort()).toEqual(
      mockNotices.map(n => n.id).sort(),
    );
    expect(all[0]).not.toHaveProperty('courseId');
    expect(all[0]).not.toHaveProperty('courseName');
  });

  it('names notice attachments, and fetches them only when asked', async () => {
    const withAttachment = mockNotices.find(n => n.attachment)!;
    const listed = (
      await mockSource.getNotificationList(withAttachment.courseId)
    ).find(n => n.id === withAttachment.id)!;
    expect(listed.attachment).toBeUndefined();
    expect(listed.attachmentName).toBe(withAttachment.attachment!.name);

    const selected = (
      await mockSource.getNotificationList(withAttachment.courseId, {
        attachments: n => n.id === withAttachment.id,
      })
    ).find(n => n.id === withAttachment.id)!;
    expect(selected.attachment).toEqual(withAttachment.attachment);
  });

  it('leaves out assignment details unless asked', async () => {
    const assignment = mockAssignments.find(a => a.description)!;
    const listed = (await mockSource.getHomeworkList(assignment.courseId)).find(
      a => a.id === assignment.id,
    )!;
    expect(listed).not.toHaveProperty('description');

    const detailed = (
      await mockSource.getHomeworkList(assignment.courseId, {
        details: 'all',
      })
    ).find(a => a.id === assignment.id)!;
    expect(detailed.description).toBe(assignment.description);
    // Or on its own, with nothing the list has.
    const detail = await mockSource.getHomeworkDetail(detailed);
    expect(detail.description).toBe(assignment.description);
    expect(detail).not.toHaveProperty('title');
  });

  it('lists excellent homework without details', async () => {
    const assignment = mockAssignments.find(a => a.excellentHomeworkList)!;
    const listed = (
      await mockSource.getHomeworkList(assignment.courseId, {
        details: 'all',
      })
    ).find(a => a.id === assignment.id)!;
    const [excellent] = listed.excellentHomeworkList!;
    expect(excellent).not.toHaveProperty('submittedAttachment');
    await expect(
      mockSource.getExcellentHomeworkDetail(excellent),
    ).resolves.toMatchObject({
      submittedAttachment:
        assignment.excellentHomeworkList![0].submittedAttachment,
    });
  });

  it('fetches course times only when asked', async () => {
    const [course] = await mockSource.getCourseList(mockCurrentSemester);
    expect(course).not.toHaveProperty('timeAndLocation');
    const [withTimes] = await mockSource.getCourseList(mockCurrentSemester, {
      timeAndLocation: true,
    });
    expect(withTimes.timeAndLocation).toEqual(
      mockCourses.find(c => c.id === withTimes.id)!.timeAndLocation,
    );
  });

  it('names courses in the language asked for', async () => {
    const [chinese] = await mockSource.getCourseList(mockCurrentSemester, {
      lang: Language.ZH,
    });
    const [english] = await mockSource.getCourseList(mockCurrentSemester, {
      lang: Language.EN,
    });
    const course = mockCourses.find(c => c.id === chinese.id)!;
    expect(chinese.name).toBe(course.chineseName);
    expect(english.name).toBe(course.englishName);
  });

  it('returns a fresh copy for every response', async () => {
    const [course] = await mockSource.getCourseList(mockCurrentSemester);
    expect(course).not.toHaveProperty('semesterId');
    course.name = 'changed';
    const [again] = await mockSource.getCourseList(mockCurrentSemester);
    expect(again.name).not.toBe('changed');
  });

  it('lists courses only for the semester they belong to', async () => {
    expect(await mockSource.getCourseList('2000-2001-1')).toEqual([]);
  });

  it('answers per course', async () => {
    const courseId = mockAssignments[0].courseId;
    const assignments = await mockSource.getHomeworkList(courseId);
    expect(assignments.length).toBe(
      mockAssignments.filter(a => a.courseId === courseId).length,
    );
  });

  it('describes the current semester', async () => {
    const semester = await mockSource.getCurrentSemester();
    expect(semester.id).toBe(mockCurrentSemester);
  });

  it('waits like a network round trip', async () => {
    jest.useFakeTimers();
    jest.spyOn(Math, 'random').mockReturnValue(0.5);
    setMockNetworkConfig({ latency: 'slow' });

    let done = false;
    const pending = mockSource.getSemesterIdList().then(() => (done = true));
    await jest.advanceTimersByTimeAsync(4000);
    expect(done).toBe(false);
    await jest.advanceTimersByTimeAsync(1000);
    await pending;
    expect(done).toBe(true);
    jest.mocked(Math.random).mockRestore();
  });

  it('fails like a device without a connection', async () => {
    setMockNetworkConfig({ failure: 'offline' });
    const offline = {
      reason: FailReason.NETWORK_ERROR,
      extra: new TypeError('Network request failed'),
    };
    await expect(mockSource.getUserInfo()).rejects.toEqual(offline);
    await expect(mockSource.login()).rejects.toEqual(offline);
  });

  it('fails like a server error', async () => {
    setMockNetworkConfig({ failure: 'serverError' });
    await expect(mockSource.getSemesterIdList()).rejects.toEqual({
      reason: FailReason.UNEXPECTED_STATUS,
    });
    await expect(mockSource.login()).rejects.toEqual({
      reason: FailReason.ERROR_FETCH_FROM_ID,
    });
  });

  it('refuses logins from a device the SSO server no longer trusts, and only logins', async () => {
    setMockNetworkConfig({ failure: 'untrustedDevice' });
    await expect(mockSource.getSemesterIdList()).resolves.toBeDefined();
    await expect(mockSource.login()).rejects.toEqual({
      reason: FailReason.DEVICE_NOT_TRUSTED,
    });
  });

  it('times out', async () => {
    jest.useFakeTimers();
    setMockNetworkConfig({ failure: 'timeout' });
    const pending = mockSource.getSemesterIdList().catch((e: unknown) => e);
    await jest.advanceTimersByTimeAsync(MOCK_TIMEOUT_MS);
    expect(await pending).toEqual({ reason: FailReason.REQUEST_TIMEOUT });
  });

  it('times out after a fifth of the time with quickTimeout', async () => {
    jest.useFakeTimers();
    setMockNetworkConfig({ failure: 'quickTimeout' });
    let settled = false;
    const pending = mockSource
      .getSemesterIdList()
      .catch((e: unknown) => e)
      .finally(() => (settled = true));
    await jest.advanceTimersByTimeAsync(MOCK_TIMEOUT_MS / 5 - 1);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ reason: FailReason.REQUEST_TIMEOUT });
  });

  it('rejects logins only when asked to', async () => {
    await expect(mockSource.login()).resolves.toBeUndefined();
    setMockNetworkConfig({ loginFails: true });
    await expect(mockSource.login()).rejects.toEqual({
      reason: FailReason.BAD_CREDENTIAL,
    });
    await expect(mockSource.getSemesterIdList()).resolves.toEqual(
      mockSemesters,
    );
  });

  describe('session expiry', () => {
    it('renews a session that ran out after a login, with one login first', async () => {
      setMockNetworkConfig({ sessionExpiry: 'renews' });
      await mockSource.login();
      expect(getMockNetworkConfig()).toMatchObject({
        sessionExpired: true,
        sessionExpiry: 'none',
      });
      await expect(mockSource.getSemesterIdList()).resolves.toEqual(
        mockSemesters,
      );
      expect(getMockNetworkConfig().sessionExpired).toBe(false);
    });

    it('rejects every request, and later logins, after a password change', async () => {
      setMockNetworkConfig({ sessionExpiry: 'passwordChanged' });
      await mockSource.login();
      for (const call of [
        () => mockSource.getSemesterIdList(),
        () => mockSource.getSemesterIdList(),
        () => mockSource.login(),
      ]) {
        await expect(call()).rejects.toEqual({
          reason: FailReason.BAD_CREDENTIAL,
        });
      }
      expect(getMockNetworkConfig().sessionExpired).toBe(true);
    });
  });

  it('rejects only the next so many logins when given a count', async () => {
    setMockNetworkConfig({ loginFails: 2 });
    await expect(mockSource.getSemesterIdList()).resolves.toEqual(
      mockSemesters,
    );
    for (const left of [1, 0]) {
      await expect(mockSource.login()).rejects.toEqual({
        reason: FailReason.BAD_CREDENTIAL,
      });
      expect(getMockNetworkConfig().loginFails).toBe(left);
    }
    await expect(mockSource.login()).resolves.toBeUndefined();
  });

  it('reports upload progress when submitting', async () => {
    const progress: number[] = [];
    await mockSubmitAssignment(p => progress.push(p));
    expect(progress).toEqual([0.25, 0.5, 0.75, 1]);
  });

  it('applies the emulation to file downloads, then checks the answer as thu-learn-lib does', async () => {
    const file = { status: 200, size: 4, text: async () => 'file' };
    const transport = jest.fn(() => Promise.resolve(file));
    await expect(mockSource.download('https://x/a', transport)).resolves.toBe(
      file,
    );
    expect(transport).toHaveBeenCalledWith({ url: 'https://x/a', headers: {} });
    setMockNetworkConfig({ failure: 'offline' });
    await expect(
      mockSource.download('https://x/a', transport),
    ).rejects.toMatchObject({
      reason: FailReason.NETWORK_ERROR,
    });
    setMockNetworkConfig({ failure: 'serverError' });
    await expect(mockSource.download('https://x/a', transport)).rejects.toEqual(
      {
        reason: FailReason.UNEXPECTED_STATUS,
      },
    );
    expect(transport).toHaveBeenCalledTimes(1);

    // The client's own failures are classified as a real download's.
    setMockNetworkConfig({ failure: 'none' });
    await expect(
      mockSource.download('https://x/a', () =>
        Promise.reject(new Error('Unable to download a file')),
      ),
    ).rejects.toMatchObject({ reason: FailReason.NETWORK_ERROR });
    const discard = jest.fn();
    await expect(
      mockSource.download('https://x/a', () =>
        Promise.resolve({
          status: 404,
          size: 0,
          text: async () => '',
          discard,
        }),
      ),
    ).rejects.toMatchObject({
      reason: FailReason.UNEXPECTED_STATUS,
      extra: { code: 404 },
    });
    expect(discard).toHaveBeenCalled();
  });

  describe('favorites', () => {
    const favoriteIds = async (courseId: string) =>
      (
        await mockSource.getFileList(courseId, {
          favorites: true,
        } as never)
      )
        .filter(file => (file as { isFavorite?: boolean }).isFavorite)
        .map(file => file.id);
    const file = mockFiles.find(f => !mockFavorites.file.includes(f.id))!;

    it('marks the seeded favorites, and adds and removes them', async () => {
      const favorite = mockFiles.find(f => f.id === mockFavorites.file[0])!;
      expect(await favoriteIds(favorite.courseId)).toContain(favorite.id);
      expect(await favoriteIds(file.courseId)).not.toContain(file.id);

      await mockSource.addToFavorites(ContentType.FILE, file.id);
      await mockSource.addToFavorites(ContentType.FILE, file.id);
      expect(
        (await favoriteIds(file.courseId)).filter(id => id === file.id),
      ).toHaveLength(1);

      await mockSource.removeFromFavorites(file.id);
      await mockSource.removeFromFavorites(file.id);
      expect(await favoriteIds(file.courseId)).not.toContain(file.id);
    });

    it("answers HTTP 500 for an item it doesn't know, or of another type", async () => {
      await expect(
        mockSource.addToFavorites(ContentType.FILE, 'unknown'),
      ).rejects.toMatchObject({ reason: FailReason.UNEXPECTED_STATUS });
      await expect(
        mockSource.addToFavorites(ContentType.NOTIFICATION, file.id),
      ).rejects.toMatchObject({ reason: FailReason.UNEXPECTED_STATUS });
      await expect(
        mockSource.addToFavorites(ContentType.HOMEWORK, mockAssignments[0].id),
      ).resolves.toBeUndefined();
      await mockSource.removeFromFavorites(mockAssignments[0].id);
    });

    it('lists the favorites of every course, of one type or one course', async () => {
      const files = await mockSource.getFavorites({ type: ContentType.FILE });
      expect(files.map(f => f.id).sort()).toEqual(
        [...mockFavorites.file].sort(),
      );
      expect(files.every(f => f.type === ContentType.FILE)).toBe(true);

      const all = await mockSource.getFavorites();
      expect(all).toHaveLength(
        mockFavorites.file.length +
          mockFavorites.notice.length +
          mockFavorites.assignment.length,
      );

      const { courseId } = mockFiles.find(f => f.id === mockFavorites.file[0])!;
      const ofCourse = await mockSource.getFavorites({
        type: ContentType.FILE,
        courseID: courseId,
      });
      expect(ofCourse.length).toBeGreaterThan(0);
      expect(ofCourse.every(f => f.courseId === courseId)).toBe(true);
    });

    it('marks the favorites passed to the file list, not its own', async () => {
      const favorite = mockFiles.find(f => f.id === mockFavorites.file[0])!;
      const other = mockFiles.find(
        f =>
          f.courseId === favorite.courseId &&
          !mockFavorites.file.includes(f.id),
      )!;
      const given = [
        ...(await mockSource.getFavorites({ type: ContentType.FILE })).filter(
          f => f.id !== favorite.id,
        ),
        // Only file favorites count.
        {
          ...(await mockSource.getFavorites())[0],
          id: other.id,
          type: ContentType.NOTIFICATION,
        },
      ];
      const marked = (
        await mockSource.getFileList(favorite.courseId, { favorites: given })
      )
        .filter(f => (f as { isFavorite?: boolean }).isFavorite)
        .map(f => f.id);
      expect(marked).not.toContain(favorite.id);
      expect(marked).not.toContain(other.id);
      expect(other).toBeDefined();
    });
  });

  it("works the registrar's calendar out from the courses, in Beijing time", async () => {
    const monday = mockSemesterStart.add(1, 'week');
    const { events, failedRanges } = await mockSource.getCalendar(
      monday.format('YYYYMMDD'),
      monday.add(6, 'day').format('YYYYMMDD'),
    );
    expect(failedRanges).toEqual([]);
    expect(events.length).toBeGreaterThan(0);
    const names = new Set(
      mockCourses
        .filter(course => course.semesterId === mockCurrentSemester)
        .map(course => course.name),
    );
    for (const event of events) {
      expect(names).toContain(event.courseName);
      expect(event.start).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+08:00$/);
      const day = event.start!.slice(0, 10);
      expect(day >= monday.format('YYYY-MM-DD')).toBe(true);
      expect(day <= monday.add(6, 'day').format('YYYY-MM-DD')).toBe(true);
    }
  });

  it('marks notices read with a round trip', async () => {
    await expect(mockSource.markNoticeRead('n')).resolves.toBeUndefined();
    const onProgress = jest.fn();
    await mockSource.submitAssignment('a', { onProgress } as never);
    expect(onProgress).toHaveBeenCalled();
    setMockNetworkConfig({ failure: 'offline' });
    await expect(mockSource.markNoticeRead('n')).rejects.toBeTruthy();
  });
});

describe('the class that starts soon', () => {
  const [course] = mockCourses;
  // The Monday of the mock semester's second week, a week with classes.
  const monday = mockSemesterStart.add(1, 'week');
  const at = (day: number, time: string) =>
    Date.parse(`${monday.add(day, 'day').format('YYYY-MM-DD')}T${time}+08:00`);
  const getWeek = async (week = 0) =>
    (
      await mockSource.getCalendar(
        monday.add(week, 'week').format('YYYYMMDD'),
        monday.add(week, 'week').add(6, 'day').format('YYYYMMDD'),
      )
    ).events;

  afterEach(() => {
    setMockClassStartsIn(null);
  });

  it('is the first course at the next whole minute, in its usual room', async () => {
    jest.useFakeTimers({ now: at(1, '02:10:20') });
    const before = await getWeek();
    setMockClassStartsIn(4);
    const added = (await getWeek()).filter(
      event => !before.some(e => e.start === event.start),
    );
    const day = monday.add(1, 'day').format('YYYY-MM-DD');
    expect(added).toEqual([
      expect.objectContaining({
        courseName: course.name,
        location: '六教6A118',
        start: `${day}T02:15:00+08:00`,
        end: `${day}T03:00:00+08:00`,
      }),
    ]);

    // Another window asks for it a minute later.
    jest.setSystemTime(at(1, '02:11:20'));
    setMockClassStartsIn(4);
    expect(await getWeek()).toEqual(expect.arrayContaining(added));
    expect(await getWeek()).toHaveLength(before.length + 1);

    setMockClassStartsIn(null);
    expect(await getWeek()).toEqual(before);
  });

  it('takes the place of the classes on until it ends', async () => {
    // Monday's first class, which runs from 8:00, is on.
    jest.useFakeTimers({ now: at(0, '08:30:00') });
    const before = await getWeek();
    setMockClassStartsIn(4);
    const week = await getWeek();
    const own = week.find(e => Date.parse(e.start!) === at(0, '08:34:00'))!;
    const others = week.filter(e => e !== own);
    expect(others.length).toBeLessThan(before.length);
    for (const e of others) {
      expect(
        Date.parse(e.end!) <= at(0, '08:30:00') ||
          Date.parse(e.start!) >= Date.parse(own.end!),
      ).toBe(true);
    }
  });

  it('starts together with as many more as asked for, which end later', async () => {
    jest.useFakeTimers({ now: at(1, '02:10:20') });
    setMockClassStartsIn(4, 2);
    const added = (await getWeek()).filter(
      e => Date.parse(e.start!) === at(1, '02:15:00'),
    );
    expect(new Set(added.map(e => e.courseName)).size).toBe(2);
    expect(added.map(e => Date.parse(e.end!))).toEqual([
      at(1, '03:00:00'),
      at(1, '03:45:00'),
    ]);
  });

  it("goes over midnight into the next day's week", async () => {
    jest.useFakeTimers({ now: at(6, '23:58:00') });
    setMockClassStartsIn(4);
    const start = `${monday.add(7, 'day').format('YYYY-MM-DD')}T00:02:00+08:00`;
    expect((await getWeek()).map(e => e.start)).not.toContain(start);
    expect((await getWeek(1)).map(e => e.start)).toContain(start);

    // One that starts before midnight ends on the next day.
    setMockClassStartsIn(null);
    jest.setSystemTime(at(6, '23:40:00'));
    setMockClassStartsIn(4);
    const last = (await getWeek()).find(
      e => Date.parse(e.start!) === at(6, '23:44:00'),
    );
    expect(Date.parse(last!.end!)).toBe(at(7, '00:29:00'));
  });
});

describe('the new notice', () => {
  afterEach(() => {
    setMockNewNotice(false);
  });

  /** The new notice in course `courseId`'s notices, if it's there. */
  const newNotice = async (courseId: string) =>
    (await mockSource.getNotificationList(courseId)).find(
      n => n.title === mockNewNotice.title,
    );

  /** Moves the app to `state`, as React Native tells the latest listener. */
  const moveApp = (state: string) =>
    (
      jest.mocked(AppState.addEventListener).mock.calls.at(-1)![1] as (
        state: string,
      ) => void
    )(state);

  it('is published once the app has left the foreground', async () => {
    setMockNewNotice(true);
    expect(await newNotice(mockNewNotice.courseId)).toBeUndefined();
    expect(await newNotice(mockNewNotice.courseId)).toBeUndefined();
    moveApp('active');
    expect(await newNotice(mockNewNotice.courseId)).toBeUndefined();
    moveApp('background');
    const published = await newNotice(mockNewNotice.courseId);
    expect(published).toBeDefined();
    moveApp('active');
    expect(await newNotice(mockNewNotice.courseId)).toEqual(published);
  });

  it('carries on when asked for again, as each window asks', async () => {
    setMockNewNotice(true);
    setMockNewNotice(true);
    moveApp('background');
    const published = await newNotice(mockNewNotice.courseId);
    expect(published).toBeDefined();
    setMockNewNotice(true);
    expect(await newNotice(mockNewNotice.courseId)).toEqual(published);
  });

  it('is published when the Mac app goes behind another app', async () => {
    setMockNewNotice(true);
    moveApp('inactive');
    expect(await newNotice(mockNewNotice.courseId)).toBeDefined();
  });

  it('has a new id each time it is published', async () => {
    jest.useFakeTimers({ now: Date.parse('2026-03-02T08:00:00Z') });
    setMockNewNotice(true);
    moveApp('background');
    const first = (await newNotice(mockNewNotice.courseId))!.id;
    jest.advanceTimersByTime(1000);
    setMockNewNotice(false);
    setMockNewNotice(true);
    moveApp('background');
    const second = (await newNotice(mockNewNotice.courseId))!.id;
    expect(second).not.toBe(first);
    expect(second).toMatch(/^[0-9a-f]{32}$/);
    const ids = new Set(mockNotices.map(n => n.id));
    expect(ids.has(first) || ids.has(second)).toBe(false);
  });

  it('is only in its own course, and only when asked for', async () => {
    const other = mockCourses.find(c => c.id !== mockNewNotice.courseId)!;
    setMockNewNotice(true);
    moveApp('background');
    expect(
      (await mockSource.getNotificationList(other.id)).map(n => n.title),
    ).not.toContain(mockNewNotice.title);

    setMockNewNotice(false);
    expect(await newNotice(mockNewNotice.courseId)).toBeUndefined();
  });

  it('stops waiting for the app when it is no longer asked for', async () => {
    setMockNewNotice(true);
    const wait = jest.mocked(AppState.addEventListener).mock.results.at(-1)!
      .value as { remove: jest.Mock };
    setMockNewNotice(false);
    expect(wait.remove).toHaveBeenCalled();
    moveApp('background');
    expect(await newNotice(mockNewNotice.courseId)).toBeUndefined();
  });

  it('is in English when the app asks for English', async () => {
    setMockNewNotice(true);
    moveApp('background');
    await mockSource.setLanguage(Language.EN);
    const [late] = await mockSource.getNotificationList(mockNewNotice.courseId);
    await mockSource.setLanguage(Language.ZH);
    expect(late.title).not.toMatch(/[一-鿿]/);
  });
});

describe('mockSource in English', () => {
  afterEach(async () => {
    await mockSource.setLanguage(Language.ZH);
  });

  const han = /[一-鿿]/;
  const listAll = async () => {
    const courseIds = mockCourses.map(c => c.id);
    const lists = await Promise.all(
      courseIds.map(async id => ({
        notices: await mockSource.getNotificationList(id, {
          attachments: 'all',
        }),
        assignments: await mockSource.getHomeworkList(id, {
          details: 'all',
        }),
        files: await mockSource.getFileList(id),
      })),
    );
    return lists.flatMap(l => [...l.notices, ...l.assignments, ...l.files]);
  };

  it('answers in Chinese until English is asked for', async () => {
    expect(JSON.stringify(await listAll())).toMatch(han);
    expect((await mockSource.getUserInfo()).name).toMatch(han);
  });

  it('has no Chinese text left in the items (ids aside), people or account', async () => {
    await mockSource.setLanguage(Language.EN);
    for (const item of await listAll()) {
      expect(
        JSON.stringify(item, (key, v) => (key === 'id' ? undefined : v)),
      ).not.toMatch(han);
    }
    const user = await mockSource.getUserInfo();
    expect(JSON.stringify(user)).not.toMatch(han);
    const courses = await mockSource.getCourseList(mockCurrentSemester, {
      lang: Language.EN,
    });
    expect(
      JSON.stringify(courses.map(c => [c.name, c.teacherName])),
    ).not.toMatch(han);
  });

  it('keeps the same items, ids and states', async () => {
    const zh = await listAll();
    await mockSource.setLanguage(Language.EN);
    const en = await listAll();
    expect(en.map(i => i.id)).toEqual(zh.map(i => i.id));
    expect(en.map(i => (i as any).hasRead)).toEqual(
      zh.map(i => (i as any).hasRead),
    );
  });
});

describe('mockSource at the large scale', () => {
  afterEach(async () => {
    setMockScale('normal');
    await mockSource.setLanguage(Language.ZH);
  });

  const listAll = async () => {
    const courses = await mockSource.getCourseList(mockCurrentSemester);
    const lists = await Promise.all(
      courses.map(async c => ({
        notices: await mockSource.getNotificationList(c.id),
        assignments: await mockSource.getHomeworkList(c.id),
        files: await mockSource.getFileList(c.id),
      })),
    );
    return {
      courses,
      notices: lists.flatMap(l => l.notices),
      assignments: lists.flatMap(l => l.assignments),
      files: lists.flatMap(l => l.files),
    };
  };

  it('answers with the large semester once asked for', async () => {
    const normal = await listAll();
    setMockScale('large');
    const large = await listAll();
    expect(large.courses.length).toBe(normal.courses.length + 2);
    // Every added item is in a course of the current semester.
    expect(large.notices.length - normal.notices.length).toBe(
      largeMockSize.notices - mockNotices.length,
    );
    expect(large.assignments.length - normal.assignments.length).toBe(
      largeMockSize.assignments - mockAssignments.length,
    );
    expect(large.files.length - normal.files.length).toBe(
      largeMockSize.files - mockFiles.length,
    );
  });

  it('keeps English free of Chinese text (ids aside)', async () => {
    setMockScale('large');
    await mockSource.setLanguage(Language.EN);
    const { notices, assignments, files } = await listAll();
    const han = /[一-鿿]/;
    for (const item of [...notices, ...assignments, ...files]) {
      expect(
        JSON.stringify(item, (key, v) => (key === 'id' ? undefined : v)),
      ).not.toMatch(han);
    }
  });
});
