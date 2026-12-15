/**
 * My Space's course gallery: the courses published in Training LMS ->
 * Training Path -> All Courses (paths saved with isAlwaysAvailable), each with
 * where the signed-in person stands in it (from My Training).
 *
 * Pure: the catalogue's paths and My Training's rows (legacyAllocation shape)
 * come in, cards' data comes out.
 */

/** The path column that holds the points a course gives when finished (0 to 100). */
export const COURSE_POINTS_FIELD = 'CompletionPoints';
export const COURSE_POINTS_MAX = 100;

/** A course's completion points, 0..100, or null when the course has none set. */
export function coursePoints(path) {
  const raw = path?.[COURSE_POINTS_FIELD];
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return null;
  return Math.min(COURSE_POINTS_MAX, Math.max(0, n));
}

/** Published, not deleted, and made in All Courses (not a campaign's learning path). */
export function isPublishedCourse(path) {
  if (!path || !path.isAlwaysAvailable || path.deletedAt) return false;
  return path.status === 'Published' || path.status === undefined;
}

/** Where a person stands in a course, from their My Training row (or none). */
export function courseStatus(row) {
  if (!row) return 'NOT_STARTED';
  if (row.evalutionStatus === 'passed') return 'COMPLETED';
  if (row.trainingStatus === 'ongoing' || row.trainingStatus === 'failed') return 'IN_PROGRESS';
  return 'NOT_STARTED';
}

const has = (list) => Array.isArray(list) && list.length > 0;

/** The gallery's cards, in the catalogue's order. */
export function myCourses(paths, trainings) {
  const rows = new Map((trainings || []).map((t) => [t.TrainingPathID, t]));
  return (paths || []).filter(isPublishedCourse).map((p) => {
    const isPackage = Boolean(p.isZipPath);
    return {
      id: p.TrainingPathID,
      name: p.TrainingPathName || 'Untitled course',
      description: p.Description || '',
      cover: p['Thumbnail(CoverImage)'] || '',
      isPackage,
      hasVideos: !isPackage && has(p.TrainingVideoAttached),
      hasQuiz: !isPackage && has(p.TrainingQuizAttached),
      hasCertificate: has(p.TrainingCertificateAttached),
      points: coursePoints(p),
      status: courseStatus(rows.get(p.TrainingPathID)),
    };
  });
}

/** The steps a card lists, in order (the points line is drawn separately). */
export function courseSteps(course) {
  const steps = [];
  if (course.isPackage) {
    steps.push({ id: 'course', label: 'Complete the course.' });
  } else {
    if (course.hasVideos) steps.push({ id: 'videos', label: 'Complete Watching Training Videos.' });
    if (course.hasQuiz) steps.push({ id: 'quiz', label: 'Pass the Evaluation Round Successfully.' });
  }
  if (course.hasCertificate) steps.push({ id: 'certificate', label: 'Download Certificate.' });
  return steps;
}
