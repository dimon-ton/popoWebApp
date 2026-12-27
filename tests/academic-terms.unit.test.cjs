const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function context() {
  const sandbox = vm.createContext({ Date, String, Number, Object, Array, JSON, Math, isFinite });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'admin', 'admin_school_api.gs'), 'utf8'), sandbox);
  return sandbox;
}

test('academic term input requires explicit valid boundaries and a semester-sized optional cap', () => {
  const ctx = context();
  const term = ctx.normalizeAcademicTermInput_('2569', {
    semester: '2', start_date: '2026-11-02', end_date: '2027-03-31', required_attendance_days: '',
  });
  assert.equal(term.start_date, '2026-11-02');
  assert.equal(term.end_date, '2027-03-31');
  assert.equal(term.required_attendance_days, '');
  assert.throws(() => ctx.normalizeAcademicTermInput_('2569', {
    semester: '1', start_date: '2026-06-01', end_date: '2026-05-01', required_attendance_days: 100,
  }), /วันสิ้นสุด/);
  assert.throws(() => ctx.normalizeAcademicTermInput_('2569', {
    semester: '1', start_date: '2026-05-01', end_date: '2026-09-30', required_attendance_days: 200,
  }), /1 ถึง 130/);
});

test('saving one term rejects overlap with the other persisted term', () => {
  const ctx = context();
  ctx.getSession = () => ({ role: 'admin', user_id: 'admin' });
  ctx.ensureAcademicTermsSchema_ = () => {};
  ctx.dbGetAll = () => [{
    academic_year: '2569', semester: '2', start_date: '2026-10-15', end_date: '2027-03-31', required_attendance_days: '',
  }];
  assert.throws(() => ctx.serverSaveAcademicTerms('token', '2569', [{
    semester: '1', start_date: '2026-05-01', end_date: '2026-10-31', required_attendance_days: 100,
  }]), /ไม่ทับซ้อน/);
});

test('suggested term end date counts weekdays and skips configured holidays', () => {
  const ctx = context();
  ctx.getSession = () => ({ role: 'admin', user_id: 'admin' });
  ctx.getHolidayDateSet = () => ({ '2026-05-20': true });
  assert.equal(
    ctx.getAcademicTermSuggestedEndDate('token', '2026-05-18', 4),
    '2026-05-22'
  );
});

test('suggested attendance days counts weekdays and skips configured holidays', () => {
  const ctx = context();
  ctx.getSession = () => ({ role: 'admin', user_id: 'admin' });
  ctx.getHolidayDateSet = () => ({ '2026-05-20': true });
  assert.equal(
    ctx.getAcademicTermSuggestedAttendanceDays('token', '2026-05-18', '2026-05-22'),
    4
  );
});

test('previewAcademicTermsImpact counts out-of-range primary rows and ignores secondary/other years', () => {
  const ctx = context();
  ctx.getSession = () => ({ role: 'admin', user_id: 'admin' });
  ctx.ensureAcademicTermsSchema_ = () => {};
  ctx.getHolidayDateSet = () => ({ '2026-05-20': true });
  const tables = {
    AcademicTerms: [
      { academic_year: '2569', semester: '1', start_date: '2026-05-18', end_date: '2026-10-09', required_attendance_days: '' },
      { academic_year: '2569', semester: '2', start_date: '2026-11-02', end_date: '2027-03-31', required_attendance_days: '' },
    ],
    Classes: [
      { class_id: 'c_p4', level: 'ป.4', section: '1' },
      { class_id: 'c_m1', level: 'ม.1', section: '1' },
    ],
    Students: [
      { student_id: 's_p4', class_id: 'c_p4', full_name: 'ด.ช. ประถม' },
      { student_id: 's_m1', class_id: 'c_m1', full_name: 'ด.ช. มัธยม' },
    ],
    Subjects: [
      { subject_id: 'sub_math', class_id: 'c_p4', subject_name: 'คณิตศาสตร์' },
      { subject_id: 'sub_sec', class_id: 'c_m1', subject_name: 'วิทยาศาสตร์' },
    ],
    Attendance: [
      { student_id: 's_p4', subject_id: 'sub_math', date: '2026-05-18', period: 1, status: '/' },
      { student_id: 's_p4', subject_id: 'sub_math', date: '2027-03-30', period: 1, status: 'ล' },
      { student_id: 's_p4', subject_id: 'sub_math', date: '2026-05-20', period: 1, status: 'ข' }, // holiday -> out of range
      { student_id: 's_p4', subject_id: 'sub_math', date: '2027-03-31', period: 1, status: '/' }, // dropped by shorter term 2
      { student_id: 's_m1', subject_id: 'sub_sec', date: '2027-03-31', period: 1, status: '/' }, // secondary ignored
      { student_id: 's_p4', subject_id: 'sub_math', date: '2025-12-01', period: 1, status: '/' }, // other year ignored
      { student_id: 's_p4', subject_id: 'sub_math', date: '2027-03-31', period: 2, status: '' }, // blank ignored
    ],
  };
  ctx.dbGetAll = tab => tables[tab] || [];

  const impact = ctx.previewAcademicTermsImpact('token', '2569', [
    { semester: '1', start_date: '2026-05-18', end_date: '2026-10-09', required_attendance_days: '' },
    { semester: '2', start_date: '2026-11-02', end_date: '2027-03-30', required_attendance_days: '' },
  ]);
  assert.equal(impact.in_range_count, 2);
  assert.equal(impact.out_of_range_count, 2);
  assert.equal(impact.affected_subject_count, 1);
  assert.equal(impact.affected_subjects[0].subject_id, 'sub_math');
  assert.equal(impact.affected_subjects[0].count, 2);
  assert.equal(impact.min_date, '2026-05-20');
  assert.equal(impact.max_date, '2027-03-31');

  const safeImpact = ctx.previewAcademicTermsImpact('token', '2569', [
    { semester: '1', start_date: '2026-05-18', end_date: '2026-10-09', required_attendance_days: '' },
    { semester: '2', start_date: '2026-11-02', end_date: '2027-03-31', required_attendance_days: '' },
  ]);
  assert.equal(safeImpact.out_of_range_count, 1); // only holiday row

  assert.throws(() => ctx.previewAcademicTermsImpact('token', '2569', [
    { semester: '1', start_date: '2026-05-18', end_date: '2026-11-05', required_attendance_days: '' },
    { semester: '2', start_date: '2026-11-02', end_date: '2027-03-31', required_attendance_days: '' },
  ]), /ไม่ทับซ้อน/);
});

test('admin_school preserves manual term end date on hydrate/change and previews impact before saving', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'admin', 'admin_school.html'), 'utf8');
  const script = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].at(-1)[1]
    .replace(/<\?[\s\S]*?\?>/g, 'tok')
    .replace(/loadSchoolInfo\(\);\s*$/, '');

  const elements = {};
  function makeEl(id) {
    const listeners = {};
    const classSet = new Set();
    return {
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      disabled: false,
      style: {},
      classList: {
        add: c => classSet.add(c),
        remove: c => classSet.delete(c),
        contains: c => classSet.has(c),
      },
      addEventListener: (ev, fn) => {
        if (!listeners[ev]) listeners[ev] = [];
        listeners[ev].push(fn);
      },
      dispatchEvent: ev => {
        (listeners[ev.type || ev] || []).forEach(fn => fn(ev));
      },
      listeners,
    };
  }
  const ids = [
    'academicTermsRows', 'academicTermsCard', 'academicYear', 'saveTermsBtn', 'confirmSaveTermsBtn',
    'termStart1', 'termEnd1', 'termDays1', 'termCalcDays1',
    'termStart2', 'termEnd2', 'termDays2', 'termCalcDays2',
    'termImpactModal', 'termImpactSummary', 'schoolLogoFile', 'toast',
  ];
  ids.forEach(id => { elements[id] = makeEl(id); });

  const calls = [];
  let previewResponse = { out_of_range_count: 0 };
  const makeRunner = () => {
    let ok, fail;
    const runner = {
      withSuccessHandler(fn) { ok = fn; return runner; },
      withFailureHandler(fn) { fail = fn; return runner; },
      getAcademicTermsSettings(_t, year) {
        calls.push({ fn: 'getAcademicTermsSettings', year });
        ok({
          academic_year: year,
          terms: [
            { semester: '1', start_date: '2026-05-18', end_date: '2026-10-09', required_attendance_days: 100 },
            { semester: '2', start_date: '2026-11-02', end_date: '2027-03-31', required_attendance_days: 99 },
          ],
        });
      },
      getAcademicTermSuggestedEndDate(_t, start, days) {
        calls.push({ fn: 'getAcademicTermSuggestedEndDate', start, days });
        ok('2099-01-01');
      },
      getAcademicTermSuggestedAttendanceDays(_t, start, end) {
        calls.push({ fn: 'getAcademicTermSuggestedAttendanceDays', start, end });
        ok(98);
      },
      previewAcademicTermsImpact(_t, year, terms) {
        calls.push({ fn: 'previewAcademicTermsImpact', year, terms });
        ok(previewResponse);
      },
      serverSaveAcademicTerms(_t, year, terms) {
        calls.push({ fn: 'serverSaveAcademicTerms', year, terms });
        ok({ academic_year: year, terms });
      },
    };
    return runner;
  };

  const sandbox = vm.createContext({
    Date, String, Number, Object, Array, JSON, Math, isFinite, setTimeout: () => {},
    google: { script: { run: null } },
    setThaiDatePickerValue: (input, val) => {
      input.value = val;
      input.dispatchEvent({ type: 'change' });
    },
    formatThaiDateValue: iso => iso,
    initThaiDatePickers: () => {},
    document: {
      getElementById: id => elements[id] || (elements[id] = makeEl(id)),
      addEventListener: () => {},
    },
  });
  Object.defineProperty(sandbox.google.script, 'run', { get: () => makeRunner() });
  vm.runInContext(script, sandbox);

  elements.academicYear.value = '2569';
  sandbox.loadAcademicTerms('2569');
  assert.equal(elements.termEnd2.value, '2027-03-31');
  assert.equal(elements.termDays2.value, 99);
  assert.equal(calls.some(c => c.fn === 'getAcademicTermSuggestedEndDate'), false);
  assert.match(elements.termCalcDays2.textContent, /98 วัน/);

  // Changing start when end is already chosen must NOT overwrite end date
  elements.termStart2.value = '2026-11-03';
  elements.termStart2.dispatchEvent({ type: 'change' });
  assert.equal(elements.termEnd2.value, '2027-03-31');
  assert.equal(calls.some(c => c.fn === 'getAcademicTermSuggestedEndDate'), false);

  // Changing end updates calculated readout without overwriting termDays2 or termEnd2
  elements.termEnd2.value = '2027-03-30';
  elements.termEnd2.dispatchEvent({ type: 'change' });
  assert.equal(elements.termEnd2.value, '2027-03-30');
  assert.equal(elements.termDays2.value, 99);

  // Saving with out-of-range impact opens modal and defers save until confirmed
  previewResponse = {
    out_of_range_count: 5,
    affected_subject_count: 1,
    affected_subjects: [{ subject_id: 'm1', subject_name: 'คณิตศาสตร์', class_label: 'ป.4/1', count: 5 }],
    min_date: '2027-03-31',
    max_date: '2027-03-31',
  };
  sandbox.saveAcademicTerms();
  assert.equal(elements.termImpactModal.classList.contains('open'), true);
  assert.match(elements.termImpactSummary.innerHTML, /5/);
  assert.equal(calls.some(c => c.fn === 'serverSaveAcademicTerms'), false);

  sandbox.confirmSaveAcademicTerms();
  assert.equal(calls.filter(c => c.fn === 'serverSaveAcademicTerms').length, 1);
  assert.equal(elements.termImpactModal.classList.contains('open'), false);
});

