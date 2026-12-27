/**
 * Scoring tests — US-008 (Formative indicator scoring), US-009 (Summative scoring), US-011 (Characteristics)
 * Runs against the production /exec URL using the saved auth.json session.
 * All test data uses test_ prefix and is cleaned up in afterAll.
 */
import { test, expect } from './helpers/custom-test';
import {
  seedTestClass,
  seedTestSubject,
  seedTestStudent,
  seedTestUser,
  seedTestEnrollment,
  seedTestIndicator,
  seedTestIndicatorScore,
  seedTestSubjectWeights,
  seedTestSummative,
  seedTestCharacteristics,
  seedTestReadThinkWrite,
  cleanupTestData,
} from './helpers/seed';

// ---- US-008: Formative indicator scoring (คะแนน1) ----

test.describe('US-008: Formative indicator scoring', () => {
  let classId: string;
  let subjectId: string;
  let studentId: string;
  let teacherId: string;
  let indicatorId: string;
  const url = process.env.WEB_APP_URL!;

  test.beforeAll(async () => {
    await cleanupTestData();
    classId = await seedTestClass({ suffix: 'us008_c1', level: 'ป.4', section: '1' });
    subjectId = await seedTestSubject({ suffix: 'us008_eng', name: 'ภาษาอังกฤษทดสอบ008', code: 'TST008', group: 1 });
    studentId = await seedTestStudent({ class_suffix: 'us008_c1', seq: 1, full_name: 'test_นักเรียนUS008' });
    teacherId = await seedTestUser({ suffix: 'us008_teacher', role: 'teacher', password: 'test1234', full_name: 'test_ครูUS008' });
    await seedTestEnrollment({
      suffix: 'us008_enr1',
      class_id: classId,
      subject_id: subjectId,
      teacher_user_id: teacherId,
    });
    indicatorId = await seedTestIndicator({
      suffix: 'us008_ind1',
      subject_id: subjectId,
      code: 'test_ind_001',
      max_score: 3,
      display_order: 1,
    });
  });

  test.afterAll(async () => {
    await cleanupTestData();
  });

  test('US-008: formative page loads and shows student and indicator', async ({ page }) => {
    await page.goto(`${url}?page=class_formative&class_id=${classId}&subject_id=${subjectId}`);

    await expect(page.locator('#pageHeading')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#pageHeading')).toContainText('คะแนนตัวชี้วัด', { timeout: 15_000 });
    await expect(page.locator('#formativeTable')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#formativeBody')).toContainText('test_นักเรียนUS008', { timeout: 15_000 });
    // Indicator column header should be visible
    await expect(page.locator('#formativeHead')).toContainText('test_ind_001', { timeout: 15_000 });
    // Save bar visible (admin session can edit)
    await expect(page.locator('#saveBar')).toBeVisible({ timeout: 10_000 });
  });

  test('US-008: enter score, assert live row total updates, save, reload persists', async ({ page }) => {

    await page.goto(`${url}?page=class_formative&class_id=${classId}&subject_id=${subjectId}`);

    await expect(page.locator('#formativeTable')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#formativeBody')).toContainText('test_นักเรียนUS008', { timeout: 15_000 });

    // Enter score 3 for the first indicator of the first student
    const scoreInput = page.locator('input.score-input').first();
    await scoreInput.fill('3');
    await scoreInput.dispatchEvent('input');

    // Row total should update live to 3
    const rowTotalCell = page.locator('[id^="row-total-"]').first();
    await expect(rowTotalCell).toHaveText('3', { timeout: 5_000 });

    // Save
    await page.click('#saveBtn');
    await expect(page.locator('#toast')).toContainText('บันทึกคะแนนสำเร็จ', { timeout: 20_000 });

    // Reload and assert value persists
    await page.goto(`${url}?page=class_formative&class_id=${classId}&subject_id=${subjectId}`);
    await expect(page.locator('#formativeTable')).toBeVisible({ timeout: 20_000 });

    const reloadedInput = page.locator('input.score-input').first();
    await expect(reloadedInput).toHaveValue('3', { timeout: 15_000 });
  });
});

// ---- US-009: Summative scoring and grade computation (คะแนน2) ----

test.describe('US-009: Summative scoring and grade computation', () => {
  let classId: string;
  let subjectId: string;
  let studentId: string;
  let teacherId: string;
  let firstIndicatorId: string;
  let secondIndicatorId: string;
  const url = process.env.WEB_APP_URL!;

  test.beforeAll(async () => {
    await cleanupTestData();
    classId = await seedTestClass({ suffix: 'us009_c1', level: 'ป.4', section: '1' });
    subjectId = await seedTestSubject({ suffix: 'us009_eng', name: 'ภาษาอังกฤษทดสอบ009', code: 'TST009', group: 1 });
    await seedTestSubjectWeights({
      subject_id: subjectId,
      coursework_max: 70, final_max: 30,
      pre_mid_max: 25, mid_max: 20, post_mid_max: 25, final_exam_max: 30,
    });
    studentId = await seedTestStudent({ class_suffix: 'us009_c1', seq: 1, full_name: 'test_นักเรียนUS009' });
    teacherId = await seedTestUser({ suffix: 'us009_teacher', role: 'teacher', password: 'test1234', full_name: 'test_ครูUS009' });
    await seedTestEnrollment({
      suffix: 'us009_enr1',
      class_id: classId,
      subject_id: subjectId,
      teacher_user_id: teacherId,
    });
    firstIndicatorId = await seedTestIndicator({
      suffix: 'us009_ind1', subject_id: subjectId, code: 'TST009-1', max_score: 5, display_order: 1,
    });
    secondIndicatorId = await seedTestIndicator({
      suffix: 'us009_ind2', subject_id: subjectId, code: 'TST009-2', max_score: 10, display_order: 2,
    });
    await seedTestIndicatorScore({ student_id: studentId, subject_id: subjectId, indicator_id: firstIndicatorId, score: 4 });
    await seedTestIndicatorScore({ student_id: studentId, subject_id: subjectId, indicator_id: secondIndicatorId, score: 8.6 });
    await seedTestSummative({ student_id: studentId, subject_id: subjectId, coursework: 42, total: 42 });
  });

  test.afterAll(async () => {
    await cleanupTestData();
  });

  test('US-009: summative page loads with column headers and student row', async ({ page }) => {
    await page.goto(`${url}?page=class_summative&class_id=${classId}&subject_id=${subjectId}`);

    await expect(page.locator('#pageHeading')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#pageHeading')).toContainText('คะแนนผลการเรียน', { timeout: 15_000 });
    await expect(page.locator('#summativeTable')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#summativeBody')).toContainText('test_นักเรียนUS009', { timeout: 15_000 });
    // Column headers
    await expect(page.locator('#summativeHead')).toContainText('ระหว่างเรียน', { timeout: 10_000 });
    await expect(page.locator('#summativeHead')).toContainText('สอบกลางภาค', { timeout: 10_000 });
    await expect(page.locator('#summativeHead')).toContainText('สอบปลายภาค', { timeout: 10_000 });
    await expect(page.locator('#summativeHead')).toContainText('ผลการประเมิน', { timeout: 10_000 });
    // Save bar visible (admin session can edit)
    await expect(page.locator('#saveBar')).toBeVisible({ timeout: 10_000 });
  });

  test('US-009: derived coursework=42, midterm=18, final=22 → total=82, grade=4', async ({ page }) => {
    await page.goto(`${url}?page=class_summative&class_id=${classId}&subject_id=${subjectId}`);

    await expect(page.locator('#summativeTable')).toBeVisible({ timeout: 20_000 });

    const cwInput = page.locator('input[data-col="coursework"]').first();
    const midInput = page.locator('input[data-col="midterm"]').first();
    const finInput = page.locator('input[data-col="final"]').first();

    await expect(cwInput).toHaveValue('42');
    await expect(cwInput).toBeEditable();
    await midInput.fill('18');
    await midInput.dispatchEvent('input');
    await finInput.fill('22');
    await finInput.dispatchEvent('input');

    const totalCell = page.locator('[id^="total-"]').first();
    const gradeCell = page.locator('[id^="grade-"]').first();
    await expect(totalCell).toHaveText('82', { timeout: 5_000 });
    await expect(gradeCell).toHaveText('4', { timeout: 5_000 });
  });

  test('US-009: manual coursework auto-sizes, persists, and blank resumes derivation', async ({ page }) => {
    await page.goto(`${url}?page=class_summative&class_id=${classId}&subject_id=${subjectId}`);
    await expect(page.locator('#summativeTable')).toBeVisible({ timeout: 20_000 });

    const cwInput = page.locator('input[data-col="coursework"]').first();
    const initialBox = await cwInput.boundingBox();
    await cwInput.fill('46.15');
    await cwInput.dispatchEvent('input');
    const expandedBox = await cwInput.boundingBox();
    expect(initialBox).not.toBeNull();
    expect(expandedBox).not.toBeNull();
    expect(expandedBox!.width).toBeGreaterThan(initialBox!.width);

    await page.click('#saveBtn');
    await expect(page.locator('#toast')).toContainText('บันทึกคะแนนสำเร็จ', { timeout: 20_000 });
    await page.goto(`${url}?page=class_summative&class_id=${classId}&subject_id=${subjectId}`);
    await expect(page.locator('input[data-col="coursework"]').first()).toHaveValue('46.15', { timeout: 15_000 });

    const restoredInput = page.locator('input[data-col="coursework"]').first();
    await restoredInput.fill('');
    await restoredInput.dispatchEvent('input');
    await page.click('#saveBtn');
    await expect(page.locator('#toast')).toContainText('บันทึกคะแนนสำเร็จ', { timeout: 20_000 });
    await page.goto(`${url}?page=class_summative&class_id=${classId}&subject_id=${subjectId}`);
    await expect(page.locator('input[data-col="coursework"]').first()).toHaveValue('42', { timeout: 15_000 });
  });

  test('US-009: incomplete midterm/final does not generate grade 0', async ({ page }) => {
    await page.goto(`${url}?page=class_summative&class_id=${classId}&subject_id=${subjectId}`);

    await expect(page.locator('#summativeTable')).toBeVisible({ timeout: 20_000 });

    const cwInput = page.locator('input[data-col="coursework"]').first();
    const midInput = page.locator('input[data-col="midterm"]').first();
    const finInput = page.locator('input[data-col="final"]').first();

    await expect(cwInput).toHaveValue('42');
    await midInput.fill('15');
    await midInput.dispatchEvent('input');
    await finInput.fill('');
    await finInput.dispatchEvent('input');

    const totalCell = page.locator('[id^="total-"]').first();
    const gradeCell = page.locator('[id^="grade-"]').first();
    await expect(totalCell).toHaveText('57', { timeout: 5_000 });
    await expect(gradeCell).toHaveText('', { timeout: 5_000 });
  });

  test('US-009: makeup grade overrides final_grade; save and reload persists', async ({ page }) => {
    await page.goto(`${url}?page=class_summative&class_id=${classId}&subject_id=${subjectId}`);

    await expect(page.locator('#summativeTable')).toBeVisible({ timeout: 20_000 });

    const cwInput = page.locator('input[data-col="coursework"]').first();
    const midInput = page.locator('input[data-col="midterm"]').first();
    const finInput = page.locator('input[data-col="final"]').first();
    const makeupInput = page.locator('input[data-col="makeup_grade"]').first();

    await expect(cwInput).toHaveValue('42');
    await midInput.fill('18');
    await midInput.dispatchEvent('input');
    await finInput.fill('22');
    await finInput.dispatchEvent('input');

    // Set makeup grade = 3 → final_grade should show 3, grade (computed) stays 4
    await makeupInput.fill('3');
    await makeupInput.dispatchEvent('input');

    const gradeCell = page.locator('[id^="grade-"]').first();
    const finalGradeCell = page.locator('[id^="final-grade-"]').first();
    await expect(gradeCell).toHaveText('4', { timeout: 5_000 });
    await expect(finalGradeCell).toHaveText('3', { timeout: 5_000 });

    // Save
    await page.click('#saveBtn');
    await expect(page.locator('#toast')).toContainText('บันทึกคะแนนสำเร็จ', { timeout: 20_000 });

    // Reload and assert values persist
    await page.goto(`${url}?page=class_summative&class_id=${classId}&subject_id=${subjectId}`);
    await expect(page.locator('#summativeTable')).toBeVisible({ timeout: 20_000 });

    const reloadedCw = page.locator('input[data-col="coursework"]').first();
    const reloadedMakeup = page.locator('input[data-col="makeup_grade"]').first();
    const reloadedTotal = page.locator('[id^="total-"]').first();
    const reloadedGrade = page.locator('[id^="grade-"]').first();
    const reloadedFinalGrade = page.locator('[id^="final-grade-"]').first();

    await expect(reloadedCw).toHaveValue('42', { timeout: 15_000 });
    await expect(reloadedMakeup).toHaveValue('3', { timeout: 15_000 });
    await expect(reloadedTotal).toHaveText('82', { timeout: 10_000 });
    await expect(reloadedGrade).toHaveText('4', { timeout: 10_000 });
    await expect(reloadedFinalGrade).toHaveText('3', { timeout: 10_000 });
  });

  test('US-009: out-of-range coursework override is rejected by the server', async ({ page }) => {
    await page.goto(`${url}?page=class_summative&class_id=${classId}&subject_id=${subjectId}`);
    await expect(page.locator('#summativeTable')).toBeVisible({ timeout: 20_000 });

    const result = await page.evaluate(
      ({ classId, subjectId, studentId }) => new Promise<{ ok: boolean; error?: string }>((resolve) => {
        (window as any).google.script.run
          .withSuccessHandler(() => resolve({ ok: true }))
          .withFailureHandler((error: { message?: string }) => resolve({ ok: false, error: error?.message || String(error) }))
          .serverSaveSummative((window as any).TOKEN, classId, subjectId, [{
            student_id: studentId, coursework: 999, midterm: 18, final: 22, makeup_grade: '',
          }]);
      }),
      { classId, subjectId, studentId }
    );
    expect(result.ok).toBeFalsy();
    expect(result.error).toContain('0 ถึง 50');

    await page.goto(`${url}?page=class_summative&class_id=${classId}&subject_id=${subjectId}`);
    await expect(page.locator('input[data-col="coursework"]').first()).toHaveValue('42', { timeout: 15_000 });
    await expect(page.locator('[id^="total-"]').first()).toHaveText('82');
  });
});

// ---- US-012: Read-Think-Write scoring (อ่านคิด) ----

test.describe('US-012: Read-Think-Write scoring', () => {
  let classId: string;
  let subjectId: string;
  let studentId: string;
  let teacherId: string;
  let sourceSubjectId: string;
  const url = process.env.WEB_APP_URL!;

  test.beforeAll(async () => {
    await cleanupTestData();
    classId = await seedTestClass({ suffix: 'us012_c1', level: 'ป.1', section: '1' });
    subjectId = await seedTestSubject({ suffix: 'us012_eng', name: 'ภาษาอังกฤษทดสอบ012', code: 'TST012', group: 1 });
    studentId = await seedTestStudent({ class_suffix: 'us012_c1', seq: 1, full_name: 'test_นักเรียนUS012' });
    teacherId = await seedTestUser({ suffix: 'us012_teacher', role: 'teacher', password: 'test1234', full_name: 'test_ครูUS012' });
    await seedTestEnrollment({
      suffix: 'us012_enr1',
      class_id: classId,
      subject_id: subjectId,
      teacher_user_id: teacherId,
    });
    sourceSubjectId = await seedTestSubject({ suffix: 'us012_source', name: 'ภาษาไทยต้นทาง012', code: 'TST012S', group: 1, class_id: classId });
    await seedTestEnrollment({
      suffix: 'us012_source_enr',
      class_id: classId,
      subject_id: sourceSubjectId,
      teacher_user_id: teacherId,
    });
    await seedTestReadThinkWrite({
      student_id: studentId,
      subject_id: sourceSubjectId,
      updated_by: teacherId,
      values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    });
  });

  test.afterAll(async () => {
    await cleanupTestData();
  });

  test('US-012: readthinkwrite page loads with student row and column groups', async ({ page }) => {
    await page.goto(`${url}?page=class_readthinkwrite&class_id=${classId}&subject_id=${subjectId}`);

    await expect(page.locator('#pageHeading')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#pageHeading')).toContainText('อ่าน คิดวิเคราะห์ และเขียน', { timeout: 15_000 });
    await expect(page.locator('#rtwTable')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#rtwBody')).toContainText('test_นักเรียนUS012', { timeout: 15_000 });
    // Group headers visible
    await expect(page.locator('#rtwHead')).toContainText('อ่าน', { timeout: 10_000 });
    await expect(page.locator('#rtwHead')).toContainText('คิดวิเคราะห์', { timeout: 10_000 });
    await expect(page.locator('#rtwHead')).toContainText('เขียน', { timeout: 10_000 });
    await expect(page.locator('#rtwHead')).toContainText('รวม', { timeout: 10_000 });
    await expect(page.locator('#rtwHead')).toContainText('ผล', { timeout: 10_000 });
    // Save bar visible (admin session)
    await expect(page.locator('#saveBar')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#readThinkWriteReferenceHeading')).toBeVisible();
    await expect(page.locator('.assessment-reference')).toContainText('วินิจฉัยตัดสินใจด้วยตนเองในสิ่งที่ดีและถูกต้อง');
    await expect(page.locator('.assessment-reference')).toContainText('อ่าน 1');
    await expect(page.locator('.assessment-reference')).toContainText('อ่าน 2');
    await expect(page.locator('.assessment-reference')).toContainText('อ่าน 3');
    await expect(page.locator('.assessment-reference')).toContainText('คิด 4');
    await expect(page.locator('.assessment-reference')).toContainText('เขียน 3');
    await expect(page.locator('#rtwHead .student-name-col')).toHaveCSS('text-align', 'left');
    await expect(page.locator('#rtwBody .student-name-col').first()).toHaveCSS('text-align', 'left');
    await expect(page.locator('#rtwBody td').nth(2)).toHaveCSS('text-align', 'center');
  });

  test('US-012: score header tooltip contains the reference criterion', async ({ page }) => {
    await page.goto(`${url}?page=class_readthinkwrite&class_id=${classId}&subject_id=${subjectId}`);
    await expect(page.locator('#rtwTable')).toBeVisible({ timeout: 20_000 });
    const trigger = page.locator('#rtwHead [data-assessment-tooltip]').first();
    await expect(trigger).toHaveAttribute('aria-describedby', 'assessmentTooltipPortal');
    await trigger.hover();
    await expect(page.locator('#assessmentTooltipPortal')).toContainText('อ่านได้ถูกต้อง คล่องแคล่ว');
    await trigger.focus();
    await expect(page.locator('#assessmentTooltipPortal')).toBeVisible();
  });

  test('US-012: copy data from another subject into unsaved state', async ({ page }) => {
    await page.goto(`${url}?page=class_readthinkwrite&class_id=${classId}&subject_id=${subjectId}`);
    await expect(page.locator('#rtwTable')).toBeVisible({ timeout: 20_000 });
    await page.locator('input.score-input').first().fill('9');
    await page.locator('input.score-input').first().dispatchEvent('input');
    await page.locator('#openCopyBtn').click();
    await expect(page.locator('#sourceList')).toContainText('ภาษาไทยต้นทาง012', { timeout: 20_000 });
    await page.locator(`input[name="readThinkWriteSource"][value="${sourceSubjectId}"]`).check();
    await page.locator('#confirmSourceBtn').click();
    await expect(page.locator('#replaceWarning')).toBeVisible();
    await page.locator('#confirmSourceBtn').click();
    await expect(page.locator('#sourceModal')).not.toHaveClass(/open/, { timeout: 20_000 });
    const inputs = page.locator('input.score-input');
    for (let i = 0; i < 10; i++) await expect(inputs.nth(i)).toHaveValue(String(i + 1));
    await expect(page.locator('#saveStatus')).toContainText('ยังไม่ได้บันทึก');
  });

  test('US-012: enter 10,9,9,9,9,8,9,9,9,9 → total=90, label=ดีเยี่ยม', async ({ page }) => {
    await page.goto(`${url}?page=class_readthinkwrite&class_id=${classId}&subject_id=${subjectId}`);

    await expect(page.locator('#rtwTable')).toBeVisible({ timeout: 20_000 });

    // 10 columns: r1,r2,r3, t1,t2,t3,t4, w1,w2,w3
    const scoreValues = [10, 9, 9, 9, 9, 8, 9, 9, 9, 9];
    const inputs = page.locator('input.score-input');

    for (let i = 0; i < scoreValues.length; i++) {
      await inputs.nth(i).fill(String(scoreValues[i]));
      await inputs.nth(i).dispatchEvent('input');
    }

    // Total = 90, label = ดีเยี่ยม
    const totalCell = page.locator('[id^="rtw-total-"]').first();
    const labelCell = page.locator('[id^="rtw-label-"]').first();
    await expect(totalCell).toHaveText('90', { timeout: 5_000 });
    await expect(labelCell).toHaveText('ดีเยี่ยม', { timeout: 5_000 });
  });

  test('US-012: save and reload persists', async ({ page }) => {
    await page.goto(`${url}?page=class_readthinkwrite&class_id=${classId}&subject_id=${subjectId}`);

    await expect(page.locator('#rtwTable')).toBeVisible({ timeout: 20_000 });

    const scoreValues = [10, 9, 9, 9, 9, 8, 9, 9, 9, 9];
    const inputs = page.locator('input.score-input');

    for (let i = 0; i < scoreValues.length; i++) {
      await inputs.nth(i).fill(String(scoreValues[i]));
      await inputs.nth(i).dispatchEvent('input');
    }

    // Save
    await page.click('#saveBtn');
    await expect(page.locator('#toast')).toContainText('บันทึกคะแนนสำเร็จ', { timeout: 20_000 });

    // Reload and assert values persist
    await page.goto(`${url}?page=class_readthinkwrite&class_id=${classId}&subject_id=${subjectId}`);
    await expect(page.locator('#rtwTable')).toBeVisible({ timeout: 20_000 });

    const reloadedInputs = page.locator('input.score-input');
    await expect(reloadedInputs.nth(0)).toHaveValue('10', { timeout: 15_000 });
    await expect(reloadedInputs.nth(5)).toHaveValue('8', { timeout: 15_000 });

    const reloadedTotal = page.locator('[id^="rtw-total-"]').first();
    const reloadedLabel = page.locator('[id^="rtw-label-"]').first();
    await expect(reloadedTotal).toHaveText('90', { timeout: 10_000 });
    await expect(reloadedLabel).toHaveText('ดีเยี่ยม', { timeout: 10_000 });
  });
});

// ---- US-013: Cover report aggregates (ปก) ----

test.describe('US-013: Cover report aggregates', () => {
  let classId: string;
  let subjectId: string;
  let teacherId: string;
  const url = process.env.WEB_APP_URL!;

  // We seed 5 students with specific summative totals:
  //   student 1: total=82 → grade 4
  //   student 2: total=84 → grade 4
  //   student 3: total=76 → grade 3.5
  //   student 4: total=71 → grade 3
  //   student 5: total=72 → grade 3
  // Expected grade_dist: 4→2, 3.5→1, 3→2, others→0

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    await cleanupTestData();
    classId = await seedTestClass({ suffix: 'us013_c1', level: 'ป.4', section: '1' });
    subjectId = await seedTestSubject({ suffix: 'us013_eng', name: 'ภาษาอังกฤษทดสอบ013', code: 'TST013', group: 1 });
    teacherId = await seedTestUser({ suffix: 'us013_teacher', role: 'teacher', password: 'test1234', full_name: 'test_ครูUS013' });
    await seedTestEnrollment({
      suffix: 'us013_enr1',
      class_id: classId,
      subject_id: subjectId,
      teacher_user_id: teacherId,
    });
    // Seed 5 students
    for (let i = 1; i <= 5; i++) {
      await seedTestStudent({ class_suffix: 'us013_c1', seq: i, full_name: `test_นักเรียนUS013_${i}` });
    }
    // Seed summative scores: grades 4,4,3.5,3,3
    const totals = [82, 84, 76, 71, 72];
    for (let i = 1; i <= 5; i++) {
      await seedTestSummative({
        student_id: `test_student_us013_c1_${i}`,
        subject_id: subjectId,
        total: totals[i - 1],
      });
    }
    await seedTestCharacteristics({
      student_id: 'test_student_us013_c1_1',
      subject_id: subjectId,
      updated_by: teacherId,
      values: [7, 7, 6, 6, 6, 6, 6, 6],
    });
    await seedTestReadThinkWrite({
      student_id: 'test_student_us013_c1_1',
      subject_id: subjectId,
      updated_by: teacherId,
      values: [7, 7, 7, 7, 7, 7, 7, 7, 7, 7],
    });
  });

  test.afterAll(async () => {
    await cleanupTestData();
  });

  test('US-013: report page loads with A4 report book and section tables', async ({ page }) => {
    await page.goto(`${url}?page=class_report&class_id=${classId}&subject_id=${subjectId}`);

    await expect(page.locator('#pageHeading')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#pageHeading')).toContainText('ป.พ.5', { timeout: 15_000 });
    await expect(page.locator('#reportContent')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.a4-report-book')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.a4-page')).toHaveCount(9, { timeout: 15_000 });
    await expect(page.locator('.form-summary-table')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.form-grid-table')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.a4-page[data-page="4"] .form-title')).toHaveText('บันทึกผลการประเมิน');
    await expect(page.locator('.a4-page[data-page="5"] .form-title')).toHaveText('สรุปผลการประเมิน');
    await expect(page.locator('.a4-page[data-page="7"] .form-title')).toHaveText('รายงานผลการอ่าน วิเคราะห์และเขียน');
    await expect(page.locator('.a4-page[data-page="8"] .form-title')).toHaveText('รายงานคุณลักษณะอันพึงประสงค์');
    await expect(page.locator('.rubric-grid-table')).toHaveCount(2);
    await expect(page.locator('#reportBook')).not.toContainText('คะแนนสรุปผลการประเมิน');
    await expect(page.locator('#reportBook')).not.toContainText('ภาคผนวกและรายการตรวจสอบ');
    await expect(page.locator('#devActivityCard')).toHaveCount(0);
  });

  test('US-013: grade distribution counts match seeded summative scores', async ({ page }) => {
    await page.goto(`${url}?page=class_report&class_id=${classId}&subject_id=${subjectId}`);

    await expect(page.locator('#reportContent')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.form-summary-table')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.form-summary-table')).toContainText('5', { timeout: 10_000 });
    await expect(page.locator('.form-summary-table')).toContainText('2', { timeout: 10_000 });
    await expect(page.locator('.form-summary-table')).toContainText('1', { timeout: 10_000 });
  });

  test('US-013: dev activity editor is removed from report page', async ({ page }) => {
    await page.goto(`${url}?page=class_report&class_id=${classId}&subject_id=${subjectId}`);

    await expect(page.locator('#reportContent')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#devActivityCard')).toHaveCount(0);
    await expect(page.locator('select.dev-result-select')).toHaveCount(0);
  });

  test('US-013: rubric report rows keep normal values on one line', async ({ page }) => {
    await page.goto(`${url}?page=class_report&class_id=${classId}&subject_id=${subjectId}`);

    await expect(page.locator('#reportContent')).toBeVisible({ timeout: 20_000 });
    const rubricTables = page.locator('.rubric-grid-table');
    await expect(rubricTables).toHaveCount(2, { timeout: 15_000 });

    const firstResult = rubricTables.first().locator('tbody .rubric-result-column').first();
    await expect(firstResult).toHaveText('ผ่านเกณฑ์');
    const layout = await firstResult.evaluate((cell: HTMLElement) => ({
      whiteSpace: getComputedStyle(cell).whiteSpace,
      width: cell.getBoundingClientRect().width,
      rowHeight: cell.parentElement?.getBoundingClientRect().height || 0,
    }));

    expect(layout.whiteSpace).toBe('nowrap');
    expect(layout.width).toBeGreaterThanOrEqual(75);
    expect(layout.rowHeight).toBeLessThanOrEqual(24);
  });
});

// ---- US-014: PDF export of cover report ----

test.describe('US-014: PDF export of cover report', () => {
  let classId: string;
  let subjectId: string;
  let teacherId: string;
  const url = process.env.WEB_APP_URL!;

  test.beforeAll(async () => {
    await cleanupTestData();
    classId = await seedTestClass({ suffix: 'us014_c1', level: 'ป.4', section: '1' });
    subjectId = await seedTestSubject({ suffix: 'us014_eng', name: 'ภาษาอังกฤษทดสอบ014', code: 'TST014', group: 1 });
    teacherId = await seedTestUser({ suffix: 'us014_teacher', role: 'teacher', password: 'test1234', full_name: 'test_ครูUS014' });
    await seedTestEnrollment({
      suffix: 'us014_enr1',
      class_id: classId,
      subject_id: subjectId,
      teacher_user_id: teacherId,
    });
    // Seed one student with summative data so the report is non-empty
    await seedTestStudent({ class_suffix: 'us014_c1', seq: 1, full_name: 'test_นักเรียนUS014' });
    await seedTestSummative({
      student_id: 'test_student_us014_c1_1',
      subject_id: subjectId,
      total: 82,
    });
  });

  test.afterAll(async () => {
    await cleanupTestData();
  });

  test('US-014: Export PDF button visible after report loads', async ({ page }) => {
    await page.goto(`${url}?page=class_report&class_id=${classId}&subject_id=${subjectId}`);

    await expect(page.locator('#reportContent')).toBeVisible({ timeout: 20_000 });
    // Export PDF button should appear after report renders
    await expect(page.locator('#exportPdfBtn')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#exportPdfBtn')).toHaveText('Export PDF', { timeout: 5_000 });
  });

  test('US-014: clicking Export PDF opens browser print flow and shows success toast', async ({ page }) => {
    await page.goto(`${url}?page=class_report&class_id=${classId}&subject_id=${subjectId}`);

    await expect(page.locator('#reportContent')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#exportPdfBtn')).toBeVisible({ timeout: 10_000 });

    await page.evaluate(() => {
      window.print = () => {};
    });
    await page.click('#exportPdfBtn');
    await expect(page.locator('#toast')).toContainText('ดาวน์โหลด PDF สำเร็จ', { timeout: 60_000 });
  });
});

// ---- US-011: Characteristics scoring (คุณลักษณะ) ----

test.describe('US-011: Characteristics scoring', () => {
  let classId: string;
  let subjectId: string;
  let studentId: string;
  let teacherId: string;
  let sourceSubjectId: string;
  const url = process.env.WEB_APP_URL!;

  test.beforeAll(async () => {
    await cleanupTestData();
    classId = await seedTestClass({ suffix: 'us011_c1', level: 'ป.1', section: '1' });
    subjectId = await seedTestSubject({ suffix: 'us011_eng', name: 'ภาษาอังกฤษทดสอบ011', code: 'TST011', group: 1 });
    studentId = await seedTestStudent({ class_suffix: 'us011_c1', seq: 1, full_name: 'test_นักเรียนUS011' });
    teacherId = await seedTestUser({ suffix: 'us011_teacher', role: 'teacher', password: 'test1234', full_name: 'test_ครูUS011' });
    await seedTestEnrollment({
      suffix: 'us011_enr1',
      class_id: classId,
      subject_id: subjectId,
      teacher_user_id: teacherId,
    });
    sourceSubjectId = await seedTestSubject({ suffix: 'us011_source', name: 'คณิตศาสตร์ต้นทาง011', code: 'TST011S', group: 1, class_id: classId });
    await seedTestEnrollment({
      suffix: 'us011_source_enr',
      class_id: classId,
      subject_id: sourceSubjectId,
      teacher_user_id: teacherId,
    });
    await seedTestCharacteristics({
      student_id: studentId,
      subject_id: sourceSubjectId,
      updated_by: teacherId,
      values: [1, 2, 3, 4, 5, 6, 7, 8],
    });
    const incompleteSubjectId = await seedTestSubject({ suffix: 'us011_incomplete', name: 'วิชายังไม่ครบ011', code: 'TST011I', group: 1, class_id: classId });
    await seedTestEnrollment({
      suffix: 'us011_incomplete_enr',
      class_id: classId,
      subject_id: incompleteSubjectId,
      teacher_user_id: teacherId,
    });
  });

  test.afterAll(async () => {
    await cleanupTestData();
  });

  test('US-011: characteristics page loads with student row and trait columns', async ({ page }) => {
    await page.goto(`${url}?page=class_characteristics&class_id=${classId}&subject_id=${subjectId}`);

    await expect(page.locator('#pageHeading')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#pageHeading')).toContainText('คุณลักษณะอันพึงประสงค์', { timeout: 15_000 });
    await expect(page.locator('#charTable')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#charBody')).toContainText('test_นักเรียนUS011', { timeout: 15_000 });
    // 8 trait columns visible in header
    await expect(page.locator('#charHead')).toContainText('ที่ 1', { timeout: 10_000 });
    await expect(page.locator('#charHead')).toContainText('ที่ 8', { timeout: 10_000 });
    await expect(page.locator('#charHead')).toContainText('รวม', { timeout: 10_000 });
    await expect(page.locator('#charHead')).toContainText('ผล', { timeout: 10_000 });
    // Save bar visible (admin session)
    await expect(page.locator('#saveBar')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#characteristicsReferenceHeading')).toBeVisible();
    await expect(page.locator('#characteristicsReferenceHeading')).toContainText('8 ประการ');
    await expect(page.locator('#charHead .student-name-col')).toHaveCSS('text-align', 'left');
    await expect(page.locator('#charBody .student-name-col').first()).toHaveCSS('text-align', 'left');
    await expect(page.locator('#charBody td').nth(2)).toHaveCSS('text-align', 'center');
  });

  test('US-011: trait tooltip is accessible on hover and focus', async ({ page }) => {
    await page.goto(`${url}?page=class_characteristics&class_id=${classId}&subject_id=${subjectId}`);
    await expect(page.locator('#charTable')).toBeVisible({ timeout: 20_000 });
    const trigger = page.locator('#charHead [data-assessment-tooltip]').first();
    await expect(trigger).toHaveAttribute('aria-describedby', 'assessmentTooltipPortal');
    await trigger.hover();
    await expect(page.locator('#assessmentTooltipPortal')).toContainText('รักชาติ ศาสน์ กษัตริย์');
    await trigger.focus();
    await expect(page.locator('#assessmentTooltipPortal')).toBeVisible();
  });

  test('US-011: copy source by student ID and require explicit overwrite confirmation', async ({ page }) => {
    await page.goto(`${url}?page=class_characteristics&class_id=${classId}&subject_id=${subjectId}`);
    await expect(page.locator('#charTable')).toBeVisible({ timeout: 20_000 });
    await page.locator('input.score-input').first().fill('9');
    await page.locator('input.score-input').first().dispatchEvent('input');

    await page.locator('#openCopyBtn').click();
    await expect(page.locator('#sourceModal')).toHaveClass(/open/);
    await expect(page.locator('#sourceList')).toContainText('คณิตศาสตร์ต้นทาง011', { timeout: 20_000 });
    await expect(page.locator('#sourceList')).not.toContainText('วิชายังไม่ครบ011');
    await expect(page.locator('#sourceList')).not.toContainText('ภาษาอังกฤษทดสอบ011');
    await page.locator(`input[name="characteristicSource"][value="${sourceSubjectId}"]`).check();
    await page.locator('#confirmSourceBtn').click();
    await expect(page.locator('#replaceWarning')).toBeVisible();
    await expect(page.locator('#confirmSourceBtn')).toHaveText('ยืนยันและแทนที่ข้อมูล');
    await page.locator('#confirmSourceBtn').click();

    await expect(page.locator('#sourceModal')).not.toHaveClass(/open/, { timeout: 20_000 });
    const inputs = page.locator('input.score-input');
    for (let i = 0; i < 8; i++) await expect(inputs.nth(i)).toHaveValue(String(i + 1));
    await expect(page.locator('#saveStatus')).toContainText('ยังไม่ได้บันทึก');
  });

  test('US-011: backend rejects a source ID that is not eligible', async ({ page }) => {
    await page.goto(`${url}?page=class_characteristics&class_id=${classId}&subject_id=${subjectId}`);
    await expect(page.locator('#charTable')).toBeVisible({ timeout: 20_000 });
    const result = await page.evaluate(() => new Promise<{ error?: string }>((resolve) => {
      (window as any).google.script.run
        .withSuccessHandler((value: unknown) => resolve({ error: `unexpected success: ${JSON.stringify(value)}` }))
        .withFailureHandler((error: { message?: string }) => resolve({ error: error.message || String(error) }))
        .getCharacteristicsSourceValues((window as any).TOKEN, (window as any).CLASS_ID, (window as any).SUBJECT_ID, 'test_subject_not_eligible');
    }));
    expect(result.error).toContain('ไม่สามารถนำมาใช้');
  });

  test('US-011: enter 10,10,10,9,9,10,10,10 → total=78, label=ดีเยี่ยม', async ({ page }) => {
    await page.goto(`${url}?page=class_characteristics&class_id=${classId}&subject_id=${subjectId}`);

    await expect(page.locator('#charTable')).toBeVisible({ timeout: 20_000 });

    const traitValues = [10, 10, 10, 9, 9, 10, 10, 10];
    const inputs = page.locator('input.score-input');

    for (let i = 0; i < traitValues.length; i++) {
      await inputs.nth(i).fill(String(traitValues[i]));
      await inputs.nth(i).dispatchEvent('input');
    }

    // Total = 78, label = ดีเยี่ยม
    const totalCell = page.locator('[id^="char-total-"]').first();
    const labelCell = page.locator('[id^="char-label-"]').first();
    await expect(totalCell).toHaveText('78', { timeout: 5_000 });
    await expect(labelCell).toHaveText('ดีเยี่ยม', { timeout: 5_000 });
  });

  test('US-011: enter 8,8,8,9,9,8,9,8 → total=67, label=ดี; save and reload persists', async ({ page }) => {
    await page.goto(`${url}?page=class_characteristics&class_id=${classId}&subject_id=${subjectId}`);

    await expect(page.locator('#charTable')).toBeVisible({ timeout: 20_000 });

    const traitValues = [8, 8, 8, 9, 9, 8, 9, 8];
    const inputs = page.locator('input.score-input');

    for (let i = 0; i < traitValues.length; i++) {
      await inputs.nth(i).fill(String(traitValues[i]));
      await inputs.nth(i).dispatchEvent('input');
    }

    // Total = 67, label = ดี
    const totalCell = page.locator('[id^="char-total-"]').first();
    const labelCell = page.locator('[id^="char-label-"]').first();
    await expect(totalCell).toHaveText('67', { timeout: 5_000 });
    await expect(labelCell).toHaveText('ดี', { timeout: 5_000 });

    // Save
    await page.click('#saveBtn');
    await expect(page.locator('#toast')).toContainText('บันทึกคะแนนสำเร็จ', { timeout: 20_000 });

    // Reload and assert values persist
    await page.goto(`${url}?page=class_characteristics&class_id=${classId}&subject_id=${subjectId}`);
    await expect(page.locator('#charTable')).toBeVisible({ timeout: 20_000 });

    const reloadedInputs = page.locator('input.score-input');
    await expect(reloadedInputs.nth(0)).toHaveValue('8', { timeout: 15_000 });
    await expect(reloadedInputs.nth(3)).toHaveValue('9', { timeout: 15_000 });

    const reloadedTotal = page.locator('[id^="char-total-"]').first();
    const reloadedLabel = page.locator('[id^="char-label-"]').first();
    await expect(reloadedTotal).toHaveText('67', { timeout: 10_000 });
    await expect(reloadedLabel).toHaveText('ดี', { timeout: 10_000 });
  });
});
