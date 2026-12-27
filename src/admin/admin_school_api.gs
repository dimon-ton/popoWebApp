// US-004: School info, classes, and subjects CRUD

var DEFAULT_WEIGHTS = {
  '1': { coursework_max: 70, final_max: 30, pre_mid_max: 25, mid_max: 20, post_mid_max: 25, final_exam_max: 30 },
  '2': { coursework_max: 80, final_max: 20, pre_mid_max: 30, mid_max: 20, post_mid_max: 30, final_exam_max: 20 }
};

var SCHOOL_INFO_COLUMNS = [
  'semester_start_date', 'required_attendance_days', 'semester', 'school_address',
  'phone_number', 'education_area', 'school_logo', 'measurement_head_name',
  'academic_head_name', 'director_name'
];
var CLASS_EXTRA_COLUMNS = ['homeroom_teacher_user_ids'];
var HOLIDAY_HEADERS = ['holiday_id', 'start_date', 'end_date', 'name', 'type', 'description', 'created_by', 'updated_at'];
var SUBJECT_GROUP_HEAD_HEADERS = ['subject_group', 'head_user_id', 'updated_by', 'updated_at'];
var ACADEMIC_TERM_HEADERS = ['academic_year', 'semester', 'start_date', 'end_date', 'required_attendance_days', 'updated_by', 'updated_at'];

// ── School Info ───────────────────────────────────────────────────────────────

function getSchoolInfo() {
  ensureSchoolInfoSchema();
  var sheet = getSheet('SchoolInfo');
  if (sheet.getLastRow() < 2) {
    return emptySchoolInfo();
  }
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var values = sheet.getRange(2, 1, 1, headers.length).getValues()[0];
  var info = {};
  headers.forEach(function(header, index) {
    info[header] = values[index];
  });
  if (!Object.keys(info).length) {
    info = emptySchoolInfo();
  }
  info.semester_start_date = normalizeSchoolDateValue(info.semester_start_date);
  return info;
}

function serverSaveSchoolInfo(token, school_name, district, province, academic_year, semester_start_date, required_attendance_days, extra) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  ensureSchoolInfoSchema();
  extra = extra || {};
  // The single school-wide calendar was replaced by per-semester calendars.
  // Keep callers that still submit the legacy values working, while callers
  // that pass null preserve existing values for backward-compatible fallback.
  var preserveLegacyStartDate = semester_start_date === null || semester_start_date === undefined;
  var preserveLegacyAttendanceDays = required_attendance_days === null || required_attendance_days === undefined;
  var normalizedStartDate = preserveLegacyStartDate ? null : normalizeSchoolDateValue(semester_start_date);
  if (!preserveLegacyStartDate && semester_start_date && !normalizedStartDate) throw new Error('รูปแบบวันเปิดภาคเรียนไม่ถูกต้อง');
  var attendanceDays = preserveLegacyAttendanceDays ? null : (required_attendance_days === '' ? '' : parseInt(required_attendance_days, 10));
  if (!preserveLegacyAttendanceDays && attendanceDays !== '' && (!isFinite(attendanceDays) || attendanceDays < 1 || attendanceDays > 260)) {
    throw new Error('จำนวนวันเรียนต้องอยู่ระหว่าง 1 ถึง 260');
  }

  // SchoolInfo always has at most one data row (row 2); overwrite it directly.
  var lock = LockService.getDocumentLock() || LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Could not acquire lock');
  try {
    var sheet = getSheet('SchoolInfo');
    var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    var existing = {};
    if (sheet.getLastRow() >= 2) {
      var existingValues = sheet.getRange(2, 1, 1, headers.length).getValues()[0];
      headers.forEach(function(header, index) { existing[header] = existingValues[index]; });
    }
    var legacyStartDate = preserveLegacyStartDate ? (existing.semester_start_date || '') : normalizedStartDate;
    var legacyAttendanceDays = preserveLegacyAttendanceDays ? (existing.required_attendance_days || '') : attendanceDays;
    var rowObj = {
      school_name: school_name,
      district: district,
      province: province,
      academic_year: academic_year,
      semester_start_date: legacyStartDate,
      required_attendance_days: legacyAttendanceDays,
      semester: extra.semester || '',
      school_address: extra.school_address || '',
      phone_number: extra.phone_number || '',
      education_area: extra.education_area || '',
      school_logo: extra.school_logo || '',
      measurement_head_name: extra.measurement_head_name || '',
      academic_head_name: extra.academic_head_name || '',
      director_name: extra.director_name || ''
    };
    var values = headers.map(function(h) { return rowObj[h] !== undefined ? rowObj[h] : ''; });
    // Pad to header count
    while (values.length < headers.length) values.push('');
    if (sheet.getLastRow() >= 2) {
      sheet.getRange(2, 1, 1, headers.length).setValues([values]);
    } else {
      sheet.appendRow(values);
    }
    var startDateCol = headers.indexOf('semester_start_date');
    if (startDateCol !== -1) {
      var startDateCell = sheet.getRange(2, startDateCol + 1);
      startDateCell.setNumberFormat('@');
      startDateCell.setValue(legacyStartDate);
    }
  } finally {
    lock.releaseLock();
  }
  try { CacheService.getScriptCache().remove('school_name'); } catch(e) {}
  return { ok: true };
}

function emptySchoolInfo() {
  return {
    school_name: '', district: '', province: '', academic_year: '',
    semester_start_date: '', required_attendance_days: '', semester: '',
    school_address: '', phone_number: '', education_area: '', school_logo: '',
    measurement_head_name: '', academic_head_name: '', director_name: ''
  };
}

function ensureSchoolInfoSchema() {
  ensureColumns('SchoolInfo', SCHOOL_INFO_COLUMNS);
}

function serverUploadSchoolLogo(token, dataUrl, filename) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  ensureSchoolInfoSchema();
  var value = String(dataUrl || '');
  if (!/^data:image\/(png|jpeg|jpg|gif|webp);base64,/i.test(value)) {
    throw new Error('กรุณาเลือกไฟล์รูปภาพเท่านั้น');
  }
  if (value.length > 700000) throw new Error('ไฟล์โลโก้มีขนาดใหญ่เกินไป กรุณาใช้ไฟล์ไม่เกินประมาณ 500KB');
  return { ok: true, school_logo: value, filename: filename || '' };
}

function normalizeSchoolDateValue(value) {
  if (!value) return '';
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, Session.getScriptTimeZone() || 'Asia/Bangkok', 'yyyy-MM-dd');
  }
  var s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    var parsed = new Date(s);
    return !isNaN(parsed.getTime())
      ? Utilities.formatDate(parsed, Session.getScriptTimeZone() || 'Asia/Bangkok', 'yyyy-MM-dd')
      : '';
  }
  var match = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return '';
  var year = Number(match[1]);
  var month = Number(match[2]);
  var day = Number(match[3]);
  var date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return '';
  return match[1] + '-' + match[2] + '-' + match[3];
}

// AcademicTerms is additive: legacy SchoolInfo attendance fields remain intact
// and are only used by the attendance resolver for the matching current term.
function ensureAcademicTermsSchema_() {
  var id = PropertiesService.getScriptProperties().getProperty('DB_SHEET_ID');
  var ss = SpreadsheetApp.openById(id);
  var lock = LockService.getDocumentLock() || LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Could not acquire lock');
  try {
    ensureTab(ss, 'AcademicTerms', ACADEMIC_TERM_HEADERS);
  } finally {
    lock.releaseLock();
  }
}

function normalizeAcademicTermInput_(academicYear, input) {
  input = input || {};
  var semester = String(input.semester || '').trim();
  if (semester !== '1' && semester !== '2') throw new Error('ภาคเรียนต้องเป็น 1 หรือ 2');
  var start = normalizeSchoolDateValue(input.start_date);
  var end = normalizeSchoolDateValue(input.end_date);
  var daysText = String(input.required_attendance_days === undefined ? '' : input.required_attendance_days).trim();
  if (!start && !end && !daysText) return { academic_year: academicYear, semester: semester, blank: true };
  if (!start || !end) throw new Error('กรุณากำหนดวันเริ่มต้นและวันสิ้นสุดของภาคเรียนที่ ' + semester);
  if (end < start) throw new Error('วันสิ้นสุดภาคเรียนที่ ' + semester + ' ต้องไม่ก่อนวันเริ่มต้น');
  var days = daysText === '' ? '' : Number(daysText);
  if (days !== '' && (!Number.isSafeInteger(days) || days < 1 || days > 130)) {
    throw new Error('จำนวนวันเรียนต่อภาคเรียนต้องอยู่ระหว่าง 1 ถึง 130 วัน');
  }
  return {
    academic_year: academicYear, semester: semester,
    start_date: start, end_date: end, required_attendance_days: days
  };
}

function getAcademicTermsSettings(token, academic_year) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  ensureAcademicTermsSchema_();
  var school = getSchoolInfo() || {};
  var year = String(academic_year || school.academic_year || '').trim();
  var bySemester = {};
  dbGetAll('AcademicTerms').forEach(function(row) {
    if (String(row.academic_year) !== year) return;
    var semester = String(row.semester);
    if (semester !== '1' && semester !== '2') return;
    bySemester[semester] = {
      academic_year: year,
      semester: semester,
      start_date: normalizeSchoolDateValue(row.start_date),
      end_date: normalizeSchoolDateValue(row.end_date),
      required_attendance_days: row.required_attendance_days === '' ? '' : Number(row.required_attendance_days)
    };
  });
  return {
    academic_year: year,
    terms: ['1', '2'].map(function(semester) {
      return bySemester[semester] || { academic_year: year, semester: semester, start_date: '', end_date: '', required_attendance_days: '' };
    })
  };
}

// Suggest an inclusive term end date from a requested count of school days.
// Weekends and configured Holidays are excluded, matching attendance counting.
function getAcademicTermSuggestedEndDate(token, start_date, required_attendance_days) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  var start = normalizeSchoolDateValue(start_date);
  var days = Number(required_attendance_days);
  if (!start) throw new Error('กรุณากำหนดวันเริ่มต้นก่อน');
  if (!Number.isSafeInteger(days) || days < 1 || days > 130) {
    throw new Error('จำนวนวันเรียนต่อภาคเรียนต้องอยู่ระหว่าง 1 ถึง 130 วัน');
  }
  var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(start);
  var cursor = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  var holidays = getHolidayDateSet();
  var counted = 0;
  while (counted < days) {
    var iso = cursor.getFullYear() + '-' + ('0' + (cursor.getMonth() + 1)).slice(-2) + '-' + ('0' + cursor.getDate()).slice(-2);
    var weekday = cursor.getDay();
    if (weekday !== 0 && weekday !== 6 && !holidays[iso]) counted++;
    if (counted === days) return iso;
    cursor.setDate(cursor.getDate() + 1);
  }
  return '';
}

// Count inclusive school days for a selected term boundary. This is the
// inverse of getAcademicTermSuggestedEndDate and uses the same calendar rules.
function getAcademicTermSuggestedAttendanceDays(token, start_date, end_date) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  var start = normalizeSchoolDateValue(start_date);
  var end = normalizeSchoolDateValue(end_date);
  if (!start || !end) throw new Error('กรุณากำหนดวันเริ่มต้นและวันสิ้นสุดก่อน');
  if (end < start) throw new Error('วันสิ้นสุดต้องไม่ก่อนวันเริ่มต้น');
  var startMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(start);
  var endMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(end);
  var cursor = new Date(Number(startMatch[1]), Number(startMatch[2]) - 1, Number(startMatch[3]));
  var last = new Date(Number(endMatch[1]), Number(endMatch[2]) - 1, Number(endMatch[3]));
  var holidays = getHolidayDateSet();
  var counted = 0;
  while (cursor.getTime() <= last.getTime()) {
    var iso = cursor.getFullYear() + '-' + ('0' + (cursor.getMonth() + 1)).slice(-2) + '-' + ('0' + cursor.getDate()).slice(-2);
    var weekday = cursor.getDay();
    if (weekday !== 0 && weekday !== 6 && !holidays[iso]) counted++;
    cursor.setDate(cursor.getDate() + 1);
  }
  return counted;
}

function isPrimaryLevelForTermImpact_(level) {
  return /^ป\.[1-6]$/.test(String(level || '').replace(/\s+/g, ''));
}

function buildAcademicTermDateSet_(startIso, endIso, requiredDays, holidaySet) {
  var dateSet = {};
  var startMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(startIso || ''));
  var endMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(endIso || ''));
  if (!startMatch || !endMatch) return dateSet;
  var cursor = new Date(Number(startMatch[1]), Number(startMatch[2]) - 1, Number(startMatch[3]));
  var last = new Date(Number(endMatch[1]), Number(endMatch[2]) - 1, Number(endMatch[3]));
  if (isNaN(cursor.getTime()) || isNaN(last.getTime()) || last.getTime() < cursor.getTime()) return dateSet;
  var daysText = String(requiredDays === undefined || requiredDays === null ? '' : requiredDays).trim();
  var parsedLimit = daysText === '' ? 0 : Number(daysText);
  var hasLimit = Number.isSafeInteger(parsedLimit) && parsedLimit > 0;
  var limit = hasLimit ? Math.min(parsedLimit, 130) : 0;
  var counted = 0;
  holidaySet = holidaySet || {};
  while (cursor.getTime() <= last.getTime() && (!hasLimit || counted < limit)) {
    var iso = cursor.getFullYear() + '-' + ('0' + (cursor.getMonth() + 1)).slice(-2) + '-' + ('0' + cursor.getDate()).slice(-2);
    var weekday = cursor.getDay();
    if (weekday !== 0 && weekday !== 6 && !holidaySet[iso]) {
      dateSet[iso] = true;
      counted++;
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return dateSet;
}

function normalizeTermImpactStatus_(value) {
  var status = String(value || '').trim();
  if (status === '✓' || status === '✔' || status === 'มา' || status === 'มาเรียน') return '/';
  if (status === 'ลา') return 'ล';
  if (status === 'ขาด') return 'ข';
  return status;
}

function collectAcademicTermsValidation_(academic_year, terms) {
  var year = String(academic_year || '').trim();
  if (!/^\d{4}$/.test(year)) throw new Error('กรุณาระบุปีการศึกษาเป็นตัวเลข 4 หลัก');
  if (!Array.isArray(terms)) throw new Error('ข้อมูลปฏิทินภาคเรียนไม่ถูกต้อง');
  var normalized = terms.map(function(item) { return normalizeAcademicTermInput_(year, item); });
  var bySemester = {};
  var submittedSemesters = {};
  normalized.forEach(function(item) {
    if (bySemester[item.semester]) throw new Error('ข้อมูลภาคเรียนซ้ำกัน');
    bySemester[item.semester] = item;
    submittedSemesters[item.semester] = true;
  });
  ensureAcademicTermsSchema_();
  var existingTermsForYear = [];
  dbGetAll('AcademicTerms').forEach(function(row) {
    var semester = String(row.semester);
    if (String(row.academic_year) !== year || (semester !== '1' && semester !== '2')) return;
    var existingTerm = normalizeAcademicTermInput_(year, row);
    existingTermsForYear.push(existingTerm);
    if (!bySemester[semester]) bySemester[semester] = existingTerm;
  });
  var first = bySemester['1'];
  var second = bySemester['2'];
  if (first && second && !first.blank && !second.blank && first.start_date <= second.end_date && second.start_date <= first.end_date) {
    throw new Error('ช่วงวันที่ของภาคเรียนที่ 1 และ 2 ต้องไม่ทับซ้อนกัน');
  }
  return {
    year: year,
    normalized: normalized,
    bySemester: bySemester,
    submittedSemesters: submittedSemesters,
    existingTermsForYear: existingTermsForYear
  };
}

function previewAcademicTermsImpact(token, academic_year, terms) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  var validation = collectAcademicTermsValidation_(academic_year, terms);
  var year = validation.year;
  var holidaySet = getHolidayDateSet();

  var newAllowedDates = {};
  ['1', '2'].forEach(function(semester) {
    var item = validation.bySemester[semester];
    if (!item || item.blank) return;
    var termDates = buildAcademicTermDateSet_(item.start_date, item.end_date, item.required_attendance_days, holidaySet);
    Object.keys(termDates).forEach(function(iso) { newAllowedDates[iso] = true; });
  });

  var existingTermDateSet = {};
  validation.existingTermsForYear.forEach(function(item) {
    if (!item || item.blank) return;
    var termDates = buildAcademicTermDateSet_(item.start_date, item.end_date, item.required_attendance_days, holidaySet);
    Object.keys(termDates).forEach(function(iso) { existingTermDateSet[iso] = true; });
  });

  var ceYear = Number(year) > 2500 ? Number(year) - 543 : Number(year);
  var windowStart = ceYear + '-04-01';
  var windowEnd = (ceYear + 1) + '-04-30';

  var primaryClassMap = {};
  dbGetAll('Classes').forEach(function(cls) {
    if (!isPrimaryLevelForTermImpact_(cls.level)) return;
    primaryClassMap[String(cls.class_id)] = String(cls.level || '').trim() + (cls.section ? '/' + String(cls.section).trim() : '');
  });

  var studentClassMap = {};
  dbGetAll('Students').forEach(function(student) {
    var cid = String(student.class_id || '');
    if (primaryClassMap[cid]) studentClassMap[String(student.student_id)] = cid;
  });

  var subjectMap = {};
  dbGetAll('Subjects').forEach(function(subject) {
    var sid = String(subject.subject_id || '');
    var cid = String(subject.class_id || '');
    subjectMap[sid] = {
      subject_id: sid,
      subject_name: String(subject.subject_name || sid),
      class_id: cid,
      class_label: primaryClassMap[cid] || ''
    };
  });

  var outOfRangeCount = 0;
  var inRangeCount = 0;
  var affectedBySubject = {};
  var minDate = '';
  var maxDate = '';
  var sampleDateSet = {};
  var sampleDates = [];

  dbGetAll('Attendance').forEach(function(row) {
    var status = normalizeTermImpactStatus_(row.status);
    if (status !== '/' && status !== 'ล' && status !== 'ข') return;
    var studentId = String(row.student_id || '');
    var studentClassId = studentClassMap[studentId];
    if (!studentClassId) return;
    var date = normalizeSchoolDateValue(row.date);
    if (!date) return;
    var inScope = !!existingTermDateSet[date] || (date >= windowStart && date <= windowEnd);
    if (!inScope) return;
    if (newAllowedDates[date]) {
      inRangeCount++;
      return;
    }
    outOfRangeCount++;
    if (!minDate || date < minDate) minDate = date;
    if (!maxDate || date > maxDate) maxDate = date;
    if (sampleDates.length < 5 && !sampleDateSet[date]) {
      sampleDateSet[date] = true;
      sampleDates.push(date);
    }
    var subjectId = String(row.subject_id || '');
    if (!affectedBySubject[subjectId]) {
      var info = subjectMap[subjectId] || { subject_id: subjectId, subject_name: subjectId, class_label: primaryClassMap[studentClassId] || '' };
      affectedBySubject[subjectId] = {
        subject_id: subjectId,
        subject_name: info.subject_name,
        class_label: info.class_label || primaryClassMap[studentClassId] || '',
        count: 0
      };
    }
    affectedBySubject[subjectId].count++;
  });

  sampleDates.sort();
  var affectedSubjectsAll = Object.keys(affectedBySubject).map(function(id) { return affectedBySubject[id]; });
  affectedSubjectsAll.sort(function(a, b) { return b.count - a.count || compareThaiText_(a.subject_name, b.subject_name); });

  return {
    academic_year: year,
    out_of_range_count: outOfRangeCount,
    in_range_count: inRangeCount,
    affected_subject_count: affectedSubjectsAll.length,
    affected_subjects: affectedSubjectsAll.slice(0, 10),
    min_date: minDate,
    max_date: maxDate,
    sample_dates: sampleDates
  };
}

function serverSaveAcademicTerms(token, academic_year, terms) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  var validation = collectAcademicTermsValidation_(academic_year, terms);
  var year = validation.year;
  var normalized = validation.normalized;
  var submittedSemesters = validation.submittedSemesters;

  var lock = LockService.getDocumentLock() || LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Could not acquire lock');
  try {
    var sheet = getSheet('AcademicTerms');
    var data = sheet.getDataRange().getValues();
    var headers = data[0];
    var yearCol = headers.indexOf('academic_year');
    var semesterCol = headers.indexOf('semester');
    for (var i = data.length - 1; i >= 1; i--) {
      if (String(data[i][yearCol]) === year && submittedSemesters[String(data[i][semesterCol])]) sheet.deleteRow(i + 1);
    }
    var now = new Date().toISOString();
    normalized.filter(function(item) { return !item.blank; }).forEach(function(item) {
      var record = {
        academic_year: year, semester: item.semester, start_date: item.start_date,
        end_date: item.end_date, required_attendance_days: item.required_attendance_days,
        updated_by: session.user_id, updated_at: now
      };
      var rowNumber = sheet.getLastRow() + 1;
      var values = headers.map(function(header) { return record[header] === undefined ? '' : record[header]; });
      var startCol = headers.indexOf('start_date') + 1;
      var endCol = headers.indexOf('end_date') + 1;
      if (startCol > 0) sheet.getRange(rowNumber, startCol).setNumberFormat('@');
      if (endCol > 0) sheet.getRange(rowNumber, endCol).setNumberFormat('@');
      sheet.getRange(rowNumber, 1, 1, headers.length).setValues([values]);
    });
  } finally {
    lock.releaseLock();
  }
  appendAuditLog(session.user_id, 'AcademicTerms', year, null, normalized);
  return getAcademicTermsSettings(token, year);
}

// ── Subject Group Heads ──────────────────────────────────────────────────────

function normalizeSubjectGroup_(value) {
  return String(value || '').trim();
}

function compareThaiText_(a, b) {
  return String(a || '').localeCompare(String(b || ''), 'th', { numeric: true, sensitivity: 'base' });
}

function ensureSubjectGroupHeadsSchema_() {
  var id = PropertiesService.getScriptProperties().getProperty('DB_SHEET_ID');
  var ss = SpreadsheetApp.openById(id);
  ensureTab(ss, 'SubjectGroupHeads', SUBJECT_GROUP_HEAD_HEADERS);
}

function getDistinctSubjectGroups_() {
  var groupsByName = {};
  dbGetAll('Subjects').forEach(function(subject) {
    var group = normalizeSubjectGroup_(subject.subject_group);
    if (group) groupsByName[group] = true;
  });
  return Object.keys(groupsByName).sort(compareThaiText_);
}

function getSubjectGroupHeadsSettings(token) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  ensureSubjectGroupHeadsSchema_();

  var usersById = {};
  var teachers = dbGetAll('Users').filter(function(user) {
    var userId = String(user.user_id || '').trim();
    if (userId) usersById[userId] = user;
    return userId && user.role === 'teacher';
  }).map(function(user) {
    return { user_id: String(user.user_id).trim(), full_name: String(user.full_name || '').trim() };
  }).sort(function(a, b) {
    return compareThaiText_(a.full_name || a.user_id, b.full_name || b.user_id);
  });

  var assignmentsByGroup = {};
  dbGetAll('SubjectGroupHeads').forEach(function(row) {
    var group = normalizeSubjectGroup_(row.subject_group);
    var headUserId = String(row.head_user_id || '').trim();
    if (!group || !headUserId) return;
    if (!assignmentsByGroup[group]) assignmentsByGroup[group] = headUserId;
  });

  return {
    groups: getDistinctSubjectGroups_().map(function(group) {
      var headUserId = assignmentsByGroup[group] || '';
      var head = usersById[headUserId];
      return {
        subject_group: group,
        head_user_id: headUserId,
        head_name: head ? String(head.full_name || '').trim() : ''
      };
    }),
    teachers: teachers
  };
}

function serverSaveSubjectGroupHeads(token, assignments) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  ensureSubjectGroupHeadsSchema_();

  var availableGroups = {};
  getDistinctSubjectGroups_().forEach(function(group) { availableGroups[group] = true; });
  var usersById = {};
  dbGetAll('Users').forEach(function(user) {
    var userId = String(user.user_id || '').trim();
    if (userId) usersById[userId] = user;
  });

  var requestedByGroup = {};
  (assignments || []).forEach(function(assignment) {
    var group = normalizeSubjectGroup_(assignment && assignment.subject_group);
    var headUserId = String(assignment && assignment.head_user_id || '').trim();
    if (!group) throw new Error('กรุณาระบุกลุ่มสาระการเรียนรู้');
    if (!availableGroups[group]) throw new Error('ไม่พบกลุ่มสาระการเรียนรู้: ' + group);
    if (headUserId && !usersById[headUserId]) throw new Error('ไม่พบผู้ใช้ที่เลือกสำหรับกลุ่มสาระ: ' + group);
    if (headUserId && usersById[headUserId].role !== 'teacher') throw new Error('ผู้ใช้ที่เลือกไม่ใช่ครู: ' + group);
    requestedByGroup[group] = headUserId;
  });

  var changed = 0;
  withDbLock_(function() {
    var existingRows = dbGetAll('SubjectGroupHeads');
    Object.keys(requestedByGroup).forEach(function(group) {
      var headUserId = requestedByGroup[group];
      var matches = existingRows.filter(function(row) {
        return normalizeSubjectGroup_(row.subject_group) === group;
      });
      var oldHeadUserId = '';
      matches.some(function(row) {
        oldHeadUserId = String(row.head_user_id || '').trim();
        return !!oldHeadUserId;
      });
      var alreadyCanonical = matches.length === 1 &&
        normalizeSubjectGroup_(matches[0].subject_group) === String(matches[0].subject_group || '') &&
        oldHeadUserId === headUserId;
      if (alreadyCanonical || (!matches.length && !headUserId)) return;

      matches.forEach(function(row) {
        dbDeleteUnlocked_('SubjectGroupHeads', 'subject_group', row.subject_group);
      });
      var newValue = null;
      if (headUserId) {
        newValue = {
          subject_group: group,
          head_user_id: headUserId,
          updated_by: session.user_id,
          updated_at: new Date().toISOString()
        };
        dbInsertUnlocked_('SubjectGroupHeads', newValue);
      }
      appendAuditLogUnlocked_(session.user_id, 'SubjectGroupHeads', group,
        oldHeadUserId ? { subject_group: group, head_user_id: oldHeadUserId } : null,
        newValue);
      changed++;
    });
  });
  return { ok: true, changed: changed };
}

// ── Holidays ─────────────────────────────────────────────────────────────────

function ensureHolidaysSchema() {
  var id = PropertiesService.getScriptProperties().getProperty('DB_SHEET_ID');
  var ss = SpreadsheetApp.openById(id);
  var sheet = ss.getSheetByName('Holidays');
  if (!sheet) {
    sheet = ss.insertSheet('Holidays');
    sheet.getRange(1, 1, 1, HOLIDAY_HEADERS.length).setValues([HOLIDAY_HEADERS]);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, HOLIDAY_HEADERS.length).setFontWeight('bold');
  } else {
    ensureColumns('Holidays', HOLIDAY_HEADERS);
  }
}

function getHolidaysList(token) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  ensureHolidaysSchema();
  var rows = dbGetAll('Holidays').map(function(row) {
    row.start_date = normalizeSchoolDateValue(row.start_date);
    row.end_date = normalizeSchoolDateValue(row.end_date) || row.start_date;
    return row;
  });
  rows.sort(function(a, b) { return String(a.start_date || '').localeCompare(String(b.start_date || '')); });
  return { holidays: rows };
}

function serverSaveHoliday(token, holiday) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  ensureHolidaysSchema();
  holiday = holiday || {};
  var start = normalizeSchoolDateValue(holiday.start_date);
  var end = normalizeSchoolDateValue(holiday.end_date) || start;
  if (!start) throw new Error('กรุณาระบุวันที่หยุด');
  if (end < start) throw new Error('วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มต้น');
  if (!String(holiday.name || '').trim()) throw new Error('กรุณาระบุชื่อวันหยุด');
  var id = String(holiday.holiday_id || '').trim();
  var row = {
    holiday_id: id || generateId('holiday'),
    start_date: start,
    end_date: end,
    name: String(holiday.name || '').trim(),
    type: String(holiday.type || '').trim(),
    description: String(holiday.description || '').trim(),
    created_by: session.user_id,
    updated_at: new Date().toISOString()
  };
  if (id && dbFindOne('Holidays', 'holiday_id', id)) dbUpdate('Holidays', 'holiday_id', id, row);
  else dbInsert('Holidays', row);
  appendAuditLog(session.user_id, 'Holidays', row.holiday_id, null, row);
  return { ok: true, holiday_id: row.holiday_id };
}

function serverDeleteHoliday(token, holiday_id) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  ensureHolidaysSchema();
  var old = dbFindOne('Holidays', 'holiday_id', holiday_id);
  dbDelete('Holidays', 'holiday_id', holiday_id);
  appendAuditLog(session.user_id, 'Holidays', holiday_id, old, null);
  return { ok: true };
}

function getHolidayDateSet() {
  try { ensureHolidaysSchema(); } catch (e) { return {}; }
  var set = {};
  dbGetAll('Holidays').forEach(function(row) {
    var start = parseISODate(normalizeSchoolDateValue(row.start_date));
    var end = parseISODate(normalizeSchoolDateValue(row.end_date)) || start;
    if (!start) return;
    var cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    var last = new Date(end.getFullYear(), end.getMonth(), end.getDate());
    while (cursor.getTime() <= last.getTime()) {
      set[formatDateISO(cursor)] = true;
      cursor.setDate(cursor.getDate() + 1);
    }
  });
  return set;
}

// ── Classes ───────────────────────────────────────────────────────────────────

function generateClassId(level, section) {
  return 'class_' + String(level || '').replace(/[\.\s]/g, '') + '_' + String(section || '').replace(/[\.\s]/g, '');
}

function ensureClassesSchema() {
  ensureColumns('Classes', CLASS_EXTRA_COLUMNS);
}

function parseHomeroomTeacherIds(value, fallback) {
  var ids = [];
  if (Array.isArray(value)) {
    ids = value;
  } else {
    var raw = String(value || '').trim();
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        ids = Array.isArray(parsed) ? parsed : raw.split(/[,\n;]/);
      } catch (e) {
        ids = raw.split(/[,\n;]/);
      }
    }
  }
  if ((!ids || ids.length === 0) && fallback) ids = [fallback];
  var seen = {};
  return (ids || []).map(function(id) { return String(id || '').trim(); }).filter(function(id) {
    if (!id || seen[id]) return false;
    seen[id] = true;
    return true;
  });
}

function encodeHomeroomTeacherIds(ids) {
  return JSON.stringify(parseHomeroomTeacherIds(ids, ''));
}

function enrichClassHomerooms(row, usersById) {
  var ids = parseHomeroomTeacherIds(row.homeroom_teacher_user_ids, row.homeroom_teacher_user_id);
  row.homeroom_teacher_user_ids = encodeHomeroomTeacherIds(ids);
  row.homeroom_teacher_ids = ids;
  row.homeroom_teacher_names = ids.map(function(id) {
    return usersById && usersById[id] ? usersById[id].full_name || id : id;
  }).filter(function(name) { return !!name; });
  row.homeroom_teacher_name = row.homeroom_teacher_names.join(', ');
  if (!row.homeroom_teacher_user_id && ids.length) row.homeroom_teacher_user_id = ids[0];
  return row;
}

function getClassesList(token) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  ensureClassesSchema();
  var usersById = {};
  dbGetAll('Users').forEach(function(user) { if (user.user_id) usersById[String(user.user_id).trim()] = user; });
  var classes = withClassLabels(dbGetAll('Classes')).map(function(row) { return enrichClassHomerooms(row, usersById); });
  return { classes: sortClassRows(classes) };
}

function serverAddClass(token, class_id, level, section, homeroom_teacher_user_id) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  ensureClassesSchema();
  if (!level || !section) throw new Error('กรุณาระบุระดับชั้นและห้อง');
  var autoId = generateClassId(level, section);
  var existing = dbFindOne('Classes', 'class_id', autoId);
  if (existing) throw new Error('ชั้นเรียน ' + fmtClassLabel(level, section) + ' มีอยู่แล้ว');
  var teacherIds = parseHomeroomTeacherIds(homeroom_teacher_user_id, '');
  dbInsert('Classes', {
    class_id: autoId,
    level: level,
    section: section,
    homeroom_teacher_user_id: teacherIds[0] || '',
    homeroom_teacher_user_ids: encodeHomeroomTeacherIds(teacherIds)
  });
  return { ok: true, class_id: autoId };
}

function serverUpdateClass(token, class_id, level, section, homeroom_teacher_user_id) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  ensureClassesSchema();
  var teacherIds = parseHomeroomTeacherIds(homeroom_teacher_user_id, '');
  dbUpdate('Classes', 'class_id', class_id, {
    level: level,
    section: section,
    homeroom_teacher_user_id: teacherIds[0] || '',
    homeroom_teacher_user_ids: encodeHomeroomTeacherIds(teacherIds)
  });
  return { ok: true };
}

function serverDeleteClass(token, class_id) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  dbDelete('Classes', 'class_id', class_id);
  return { ok: true };
}

function serverImportClassesCSV(token, rows) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  ensureClassesSchema();

  var users = dbGetAll('Users');
  var usersById = {};
  var usersByFullname = {};
  users.forEach(function(u) {
    if (u.user_id) usersById[String(u.user_id).trim()] = u;
    var fname = String(u.full_name || '').trim();
    if (fname) {
      if (!usersByFullname[fname]) {
        usersByFullname[fname] = u;
      } else {
        usersByFullname[fname] = '__DUPLICATE__';
      }
    }
  });

  var classes = dbGetAll('Classes');
  var byId = {};
  classes.forEach(function(c) { if (c.class_id) byId[String(c.class_id).trim()] = c; });

  var created = 0;
  var updated = 0;
  var warnings = [];

  (rows || []).forEach(function(row, idx) {
    var lineNum = idx + 1;
    var level = String(row.level || '').trim();
    var section = String(row.section || '').trim();
    var classId = String(row.class_id || '').trim();
    var teacherFullname = String(row.homeroom_teacher_fullname || '').trim();

    if (!level || !section) {
      warnings.push('แถวที่ ' + lineNum + ': ข้ามรายการเพราะไม่ได้ระบุระดับชั้นหรือห้อง');
      return;
    }
    if (!classId) classId = generateClassId(level, section);

    var teacherIds = [];
    if (teacherFullname) {
      teacherFullname.split(/[,;\n、]+/).map(function(name) { return name.trim(); }).filter(String).forEach(function(name) {
        var matched = usersByFullname[name];
        if (!matched) {
          warnings.push('แถวที่ ' + lineNum + ': ไม่พบชื่อครู "' + name + '" ในระบบ จึงเว้นว่าง');
        } else if (matched === '__DUPLICATE__') {
          warnings.push('แถวที่ ' + lineNum + ': พบชื่อครู "' + name + '" ซ้ำหลายคน กรุณาระบุให้ชัดเจน จึงเว้นว่าง');
        } else {
          teacherIds.push(matched.user_id);
        }
      });
    }
    teacherIds = parseHomeroomTeacherIds(teacherIds, '');

    if (byId[classId]) {
      var oldVal = JSON.parse(JSON.stringify(byId[classId]));
      dbUpdate('Classes', 'class_id', classId, {
        level: level,
        section: section,
        homeroom_teacher_user_id: teacherIds[0] || '',
        homeroom_teacher_user_ids: encodeHomeroomTeacherIds(teacherIds)
      });
      byId[classId].level = level;
      byId[classId].section = section;
      byId[classId].homeroom_teacher_user_id = teacherIds[0] || '';
      byId[classId].homeroom_teacher_user_ids = encodeHomeroomTeacherIds(teacherIds);
      appendAuditLog(session.user_id, 'Classes', classId, oldVal, { imported: true, action: 'update' });
      updated++;
    } else {
      var newClass = {
        class_id: classId,
        level: level,
        section: section,
        homeroom_teacher_user_id: teacherIds[0] || '',
        homeroom_teacher_user_ids: encodeHomeroomTeacherIds(teacherIds)
      };
      dbInsert('Classes', newClass);
      byId[classId] = newClass;
      appendAuditLog(session.user_id, 'Classes', classId, null, { imported: true, action: 'create' });
      created++;
    }
  });

  return { ok: true, success_count: created + updated, created_count: created, updated_count: updated, warnings: warnings };
}

// ── Subjects ──────────────────────────────────────────────────────────────────

function ensureSubjectsSchema() {
  ensureColumns('Subjects', ['class_id', 'subject_group', 'curriculum_ability_type', 'curriculum_ability_name']);
  removeColumns('Subjects', ['description']);
}

function validateSubjectAbility_(type) {
  var abilityType = String(type || '').trim();
  if (abilityType !== 'พื้นฐาน' && abilityType !== 'การประยุกต์ใช้ในชีวิตประจำวัน') {
    throw new Error('กรุณาเลือกประเภทความสามารถสำหรับรายวิชา ป.1–ป.3');
  }
  return { curriculum_ability_type: abilityType };
}

function getSubjectsList(token) {
  var session = getSession(token);
  if (!session) throw new Error('ไม่มีสิทธิ์');
  ensureSubjectsSchema();
  var classes = dbGetAll('Classes');
  var levelCounts = buildClassLevelCounts(classes);
  var classesById = {};
  classes.forEach(function(c) {
    classesById[c.class_id] = c;
  });
  var subjects = dbGetAll('Subjects');
  if (session.role !== 'admin') {
    var enrollments = dbGetAll('Enrollments').filter(function(e) {
      return e.teacher_user_id === session.user_id;
    });
    var enrolledSubjectIds = enrollments.map(function(e) { return e.subject_id; });
    subjects = subjects.filter(function(s) {
      return enrolledSubjectIds.indexOf(s.subject_id) !== -1;
    });
  }
  subjects = subjects.map(function(s) {
    var cls = classesById[s.class_id] || null;
    s.class_label = cls ? fmtClassLabelWithCounts(cls.level, cls.section, levelCounts) : '';
    s.class_level = cls ? cls.level : '';
    return s;
  });
  return { subjects: subjects };
}

function generateSubjectId(subject_code, subject_name) {
  var str = (subject_code || subject_name || '').trim().toLowerCase();
  var mapped = '';
  var thaiToAscii = {
    'ก':'g', 'ข':'k', 'ค':'k', 'ฆ':'k',
    'ง':'ng', 'จ':'j', 'ฉ':'ch', 'ช':'ch', 'ซ':'s', 'ฌ':'ch',
    'ญ':'y', 'ฎ':'d', 'ฏ':'t', 'ฐ':'th', 'ฑ':'th', 'ฒ':'th',
    'ณ':'n', 'ด':'d', 'ต':'t', 'ถ':'th', 'ท':'t', 'ธ':'t',
    'น':'n', 'บ':'b', 'ป':'p', 'ผ':'ph', 'ฝ':'f', 'พ':'p',
    'ฟ':'f', 'ภ':'p', 'ม':'m', 'ย':'y', 'ร':'r', 'ล':'l',
    'ว':'w', 'ศ':'s', 'ษ':'s', 'ส':'s', 'ห':'h', 'ฬ':'l',
    'อ':'a', 'ฮ':'h',
    'ะ':'a', 'า':'a', 'ิ':'i', 'ี':'i', 'ึ':'ue', 'ื':'ue',
    'ุ':'u', 'ู':'u', 'เ':'e', 'แ':'ae', 'โ':'o', 'ใ':'ai', 'ไ':'ai'
  };
  for (var i = 0; i < str.length; i++) {
    var char = str.charAt(i);
    if (/[a-z0-9_-]/.test(char)) {
      mapped += char;
    } else if (thaiToAscii[char]) {
      mapped += thaiToAscii[char];
    }
  }
  mapped = mapped.replace(/[^a-z0-9_]/g, '');
  if (!mapped) {
    mapped = 'subject_' + Math.random().toString(36).substring(2, 8);
  }
  return 'subj_' + mapped;
}

function normalizeClassIdSuffix(class_id) {
  return String(class_id || '').trim().toLowerCase().replace(/^class_/, '').replace(/^test_class_/, 'test_').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function generateClassSubjectId(subject_code, subject_name, class_id) {
  var base = generateSubjectId(subject_code, subject_name);
  var suffix = normalizeClassIdSuffix(class_id);
  return suffix ? base + '_' + suffix : base;
}

function insertSubjectWeightsIfMissing(subject_id, group) {
  ensureColumns('SubjectWeights', ['class_id']);
  var subject = dbFindOne('Subjects', 'subject_id', subject_id);
  var existingWeight = dbFindOne('SubjectWeights', 'subject_id', subject_id);
  if (existingWeight) return;
  var w = DEFAULT_WEIGHTS[String(group)] || DEFAULT_WEIGHTS['1'];
  dbInsert('SubjectWeights', {
    subject_id: subject_id,
    class_id: subject ? (subject.class_id || '') : '',
    coursework_max: w.coursework_max,
    final_max: w.final_max,
    pre_mid_max: w.pre_mid_max,
    mid_max: w.mid_max,
    post_mid_max: w.post_mid_max,
    final_exam_max: w.final_exam_max
  });
}

function serverAddSubject(token, subject_id, subject_name, subject_code, hours_per_year, weight_group, class_ids, subject_group, ability_type) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  ensureSubjectsSchema();

  var classIdList = String(class_ids || '').split(',').map(function(id) { return id.trim(); }).filter(Boolean);
  if (!subject_name) throw new Error('Missing subject_name');
  if (classIdList.length === 0 && !subject_id) throw new Error('กรุณาเลือกชั้นเรียนอย่างน้อย 1 รายการ');

  var grp = parseInt(weight_group) || 1;
  var classesById = {};
  dbGetAll('Classes').forEach(function(cls) { classesById[String(cls.class_id)] = cls; });
  var abilityByClass = {};
  classIdList.forEach(function(classId) {
    var cls = classesById[classId];
    if (!cls) throw new Error('ไม่พบชั้นเรียนที่เลือก');
    if (isCurriculumLevel_(cls.level)) abilityByClass[classId] = validateSubjectAbility_(ability_type);
  });

  if (classIdList.length === 0) {
    classIdList = [''];
  }

  var createdIds = [];
  classIdList.forEach(function(classId, index) {
    var newSubjectId = subject_id && index === 0 ? subject_id : generateClassSubjectId(subject_code, subject_name, classId);
    var existing = dbFindOne('Subjects', 'subject_id', newSubjectId);
    if (existing) {
      newSubjectId += '_' + Math.random().toString(36).substring(2, 5);
      existing = dbFindOne('Subjects', 'subject_id', newSubjectId);
      if (existing) throw new Error('เกิดข้อผิดพลาดในการสร้าง subject_id กรุณาลองใหม่');
    }
    var newSubject = {
      subject_id: newSubjectId,
      class_id: classId,
      subject_name: subject_name || '',
      subject_code: subject_code || '',
      hours_per_year: parseInt(hours_per_year) || 0,
      weight_group: grp,
      subject_group: subject_group || ''
    };
    if (abilityByClass[classId]) {
      newSubject.curriculum_ability_type = abilityByClass[classId].curriculum_ability_type;
    }
    dbInsert('Subjects', newSubject);
    insertSubjectWeightsIfMissing(newSubjectId, grp);
    createdIds.push(newSubjectId);
  });

  return { ok: true, subject_id: createdIds[0], subject_ids: createdIds };
}

function serverUpdateSubject(token, subject_id, subject_name, subject_code, hours_per_year, weight_group, subject_group, ability_type) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  ensureSubjectsSchema();
  
  var oldSubject = dbFindOne('Subjects', 'subject_id', subject_id);
  if (!oldSubject) throw new Error('ไม่พบรายวิชา');
  var oldGroup = oldSubject ? oldSubject.weight_group : null;
  var cls = dbFindOne('Classes', 'class_id', oldSubject.class_id);
  var ability = cls && isCurriculumLevel_(cls.level) ? validateSubjectAbility_(ability_type) : null;
  
  var newGroup = parseInt(weight_group) || 1;
  var subjectUpdates = {
    subject_name: subject_name,
    subject_code: subject_code,
    hours_per_year: parseInt(hours_per_year) || 0,
    weight_group: newGroup,
    subject_group: subject_group || ''
  };
  if (ability) {
    subjectUpdates.curriculum_ability_type = ability.curriculum_ability_type;
  }
  dbUpdate('Subjects', 'subject_id', subject_id, subjectUpdates);
  
  // If weight group changed, also sync SubjectWeights
  if (oldGroup !== null && parseInt(oldGroup) !== newGroup) {
    var w = DEFAULT_WEIGHTS[String(newGroup)] || DEFAULT_WEIGHTS['1'];
    var existingWeight = dbFindOne('SubjectWeights', 'subject_id', subject_id);
    if (existingWeight) {
      dbUpdate('SubjectWeights', 'subject_id', subject_id, {
        coursework_max: w.coursework_max,
        final_max: w.final_max,
        pre_mid_max: w.pre_mid_max,
        mid_max: w.mid_max,
        post_mid_max: w.post_mid_max,
        final_exam_max: w.final_exam_max
      });
    }
  }
  
  return { ok: true };
}

function serverDeleteSubject(token, subject_id) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  dbDelete('Subjects', 'subject_id', subject_id);
  return { ok: true };
}

function getTeachersList(token) {
  requireAdminToken_(token);
  var users = dbGetAll('Users').filter(function(user) { return user.role === 'teacher'; });
  return {
    teachers: users.map(function(user) {
      return {
        user_id: user.user_id,
        username: user.username,
        full_name: user.full_name,
        avatar: user.avatar || '',
        role: user.role
      };
    })
  };
}

// ── Subject Weights (US-010) ──────────────────────────────────────────────────

// Returns all subject weights joined with subject info for the admin/weights page.
function getWeightsList(token) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  ensureColumns('SubjectWeights', ['class_id']);
  var subjects = dbGetAll('Subjects');
  var classes = {};
  dbGetAll('Classes').forEach(function(c) { classes[c.class_id] = c; });
  var weights = dbGetAll('SubjectWeights');
  var weightMap = {};
  weights.forEach(function(w) { weightMap[w.subject_id] = w; });

  var result = subjects.map(function(s) {
    var w = weightMap[s.subject_id] || {};
    var cls = classes[s.class_id] || {};
    var classLabel = cls.class_id ? fmtClassLabel(cls.level, cls.section) : '';
    return {
      subject_id: s.subject_id,
      class_id: s.class_id || w.class_id || '',
      class_label: classLabel,
      grade_level: cls.level || '',
      subject_name: s.subject_name,
      subject_code: s.subject_code || '',
      weight_group: s.weight_group,
      coursework_max: w.coursework_max !== undefined ? w.coursework_max : '',
      final_max: w.final_max !== undefined ? w.final_max : '',
      pre_mid_max: w.pre_mid_max !== undefined ? w.pre_mid_max : '',
      mid_max: w.mid_max !== undefined ? w.mid_max : '',
      post_mid_max: w.post_mid_max !== undefined ? w.post_mid_max : '',
      final_exam_max: w.final_exam_max !== undefined ? w.final_exam_max : ''
    };
  });
  return { weights: result };
}

// Saves (upserts) weight rows for all subjects.
// rows: array of { subject_id, pre_mid_max, mid_max, post_mid_max, final_exam_max, coursework_max, final_max }
// Server-side validates pre_mid + mid + post_mid + final_exam === 100 for each row.
function serverSaveWeights(token, rows) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  if (!rows || rows.length === 0) return { ok: true };

  // Validate all rows before writing anything
  var errors = [];
  rows.forEach(function(r) {
    var total = Number(r.pre_mid_max) + Number(r.mid_max) + Number(r.post_mid_max) + Number(r.final_exam_max);
    if (total !== 100) errors.push(r.subject_id);
  });
  if (errors.length > 0) {
    return { error: 'รวมต้องเท่ากับ 100 — ' + errors.join(', ') };
  }

  ensureColumns('SubjectWeights', ['class_id']);
  var lock = LockService.getDocumentLock() || LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('ไม่สามารถบันทึกได้ กรุณาลองใหม่');
  try {
    var subjectMap = {};
    dbGetAll('Subjects').forEach(function(s) { subjectMap[s.subject_id] = s; });
    var sheet = getSheet('SubjectWeights');
    var data = sheet.getDataRange().getValues();
    var headers = data[0];
    var sidCol = headers.indexOf('subject_id');
    var clsCol = headers.indexOf('class_id');
    var cwCol = headers.indexOf('coursework_max');
    var fmCol = headers.indexOf('final_max');
    var pmCol = headers.indexOf('pre_mid_max');
    var midCol = headers.indexOf('mid_max');
    var postCol = headers.indexOf('post_mid_max');
    var feCol = headers.indexOf('final_exam_max');

    rows.forEach(function(r) {
      var found = false;
      var classId = (subjectMap[r.subject_id] && subjectMap[r.subject_id].class_id) || r.class_id || '';
      for (var i = 1; i < data.length; i++) {
        if (data[i][sidCol] === r.subject_id) {
          if (clsCol !== -1) {
            sheet.getRange(i + 1, clsCol + 1).setValue(classId);
            data[i][clsCol] = classId;
          }
          sheet.getRange(i + 1, cwCol + 1).setValue(Number(r.coursework_max));
          sheet.getRange(i + 1, fmCol + 1).setValue(Number(r.final_max));
          sheet.getRange(i + 1, pmCol + 1).setValue(Number(r.pre_mid_max));
          sheet.getRange(i + 1, midCol + 1).setValue(Number(r.mid_max));
          sheet.getRange(i + 1, postCol + 1).setValue(Number(r.post_mid_max));
          sheet.getRange(i + 1, feCol + 1).setValue(Number(r.final_exam_max));
          data[i][cwCol] = Number(r.coursework_max);
          data[i][fmCol] = Number(r.final_max);
          data[i][pmCol] = Number(r.pre_mid_max);
          data[i][midCol] = Number(r.mid_max);
          data[i][postCol] = Number(r.post_mid_max);
          data[i][feCol] = Number(r.final_exam_max);
          found = true;
          break;
        }
      }
      if (!found) {
        var newRow = headers.map(function() { return ''; });
        newRow[sidCol] = r.subject_id;
        if (clsCol !== -1) newRow[clsCol] = classId;
        newRow[cwCol] = Number(r.coursework_max);
        newRow[fmCol] = Number(r.final_max);
        newRow[pmCol] = Number(r.pre_mid_max);
        newRow[midCol] = Number(r.mid_max);
        newRow[postCol] = Number(r.post_mid_max);
        newRow[feCol] = Number(r.final_exam_max);
        sheet.appendRow(newRow);
        data.push(newRow);
      }
    });
  } finally {
    lock.releaseLock();
  }

  appendAuditLog(session.user_id, 'SubjectWeights', 'all', null, { rows_saved: rows.length });
  return { ok: true };
}

// ── US-015: Read-only reference functions (any logged-in user) ────────────────

// Returns weights + subject info for the read-only /weights_ref page.
function getWeightsForRef(token) {
  var session = getSession(token);
  if (!session) throw new Error('กรุณาเข้าสู่ระบบ');
  ensureColumns('SubjectWeights', ['class_id']);
  var subjects = dbGetAll('Subjects');
  var classes = {};
  dbGetAll('Classes').forEach(function(c) { classes[c.class_id] = c; });
  var weights = dbGetAll('SubjectWeights');
  var weightMap = {};
  weights.forEach(function(w) { weightMap[w.subject_id] = w; });
  var result = subjects.map(function(s) {
    var w = weightMap[s.subject_id] || {};
    var cls = classes[s.class_id] || {};
    var classLabel = cls.class_id ? fmtClassLabel(cls.level, cls.section) : '';
    return {
      subject_id: s.subject_id,
      class_id: s.class_id || w.class_id || '',
      class_label: classLabel,
      subject_name: s.subject_name,
      subject_code: s.subject_code || '',
      weight_group: s.weight_group,
      coursework_max: w.coursework_max !== undefined ? w.coursework_max : '',
      final_max: w.final_max !== undefined ? w.final_max : '',
      pre_mid_max: w.pre_mid_max !== undefined ? w.pre_mid_max : '',
      mid_max: w.mid_max !== undefined ? w.mid_max : '',
      post_mid_max: w.post_mid_max !== undefined ? w.post_mid_max : '',
      final_exam_max: w.final_exam_max !== undefined ? w.final_exam_max : ''
    };
  });
  return { weights: result };
}

// Returns indicators for a subject for the read-only /subject_indicators_ref page.
function getSubjectIndicatorsRef(token, subject_id) {
  var session = getSession(token);
  if (!session) throw new Error('กรุณาเข้าสู่ระบบ');
  var indicators = dbFind('Indicators', 'subject_id', subject_id);
  indicators.sort(function(a, b) { return Number(a.display_order) - Number(b.display_order); });
  var subject = dbFindOne('Subjects', 'subject_id', subject_id);
  var subject_name = subject ? subject.subject_name : subject_id;
  return { indicators: indicators, subject_name: subject_name };
}

function serverImportSubjectsCSV(token, rows) {
  var session = getSession(token);
  if (!session || session.role !== 'admin') throw new Error('ไม่มีสิทธิ์');
  ensureSubjectsSchema();

  var successCount = 0;
  var createdCount = 0;
  var updatedCount = 0;
  var warningMessages = [];
  var auditRows = [];

  // Process rows inside a transaction/lock
  var lock = LockService.getDocumentLock() || LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('ไม่สามารถล็อกระบบฐานข้อมูลได้ กรุณาลองใหม่ภายหลัง');

  try {
    var subjectSheet = getSheet('Subjects');
    var subjectData = subjectSheet.getDataRange().getValues();
    var subjectHeaders = subjectData[0];
    var subjectIdCol = subjectHeaders.indexOf('subject_id');
    var classIdCol = subjectHeaders.indexOf('class_id');
    var subjectNameCol = subjectHeaders.indexOf('subject_name');
    var subjectCodeCol = subjectHeaders.indexOf('subject_code');
    var hoursCol = subjectHeaders.indexOf('hours_per_year');
    var groupCol = subjectHeaders.indexOf('weight_group');
    var subjectGroupCol = subjectHeaders.indexOf('subject_group');
    var abilityTypeCol = subjectHeaders.indexOf('curriculum_ability_type');

    var weightsSheet = getSheet('SubjectWeights');
    var weightsData = weightsSheet.getDataRange().getValues();
    var weightsHeaders = weightsData[0];
    var weightsSubjectIdCol = weightsHeaders.indexOf('subject_id');
    var courseworkCol = weightsHeaders.indexOf('coursework_max');
    var finalMaxCol = weightsHeaders.indexOf('final_max');
    var preMidCol = weightsHeaders.indexOf('pre_mid_max');
    var midMaxCol = weightsHeaders.indexOf('mid_max');
    var postMidCol = weightsHeaders.indexOf('post_mid_max');
    var finalExamCol = weightsHeaders.indexOf('final_exam_max');

    var subjectsById = {};
    var subjectsByCodeAndClass = {};
    for (var s = 1; s < subjectData.length; s++) {
      var existingId = String(subjectData[s][subjectIdCol] || '');
      var existingCode = String(subjectData[s][subjectCodeCol] || '').trim();
      var existingClassId = classIdCol !== -1 ? String(subjectData[s][classIdCol] || '').trim() : '';
      if (existingId) subjectsById[existingId] = { rowIndex: s + 1, row: subjectData[s] };
      if (existingCode && existingClassId) subjectsByCodeAndClass[existingCode + '|' + existingClassId] = { rowIndex: s + 1, row: subjectData[s] };
    }

    var weightsBySubjectId = {};
    for (var wIdx = 1; wIdx < weightsData.length; wIdx++) {
      var weightSubjectId = String(weightsData[wIdx][weightsSubjectIdCol] || '');
      if (weightSubjectId) weightsBySubjectId[weightSubjectId] = { rowIndex: wIdx + 1, row: weightsData[wIdx] };
    }

    var classesById = {};
    var classesByLevelSection = {};
    dbGetAll('Classes').forEach(function(c) {
      if (c.class_id) classesById[String(c.class_id).trim()] = c;
      classesByLevelSection[String(c.level || '').trim() + '|' + String(c.section || '').trim()] = c;
    });

    function makeSubjectRow(subjectId, classId, name, code, hours, group, subjectGroup, ability) {
      var row = subjectHeaders.map(function() { return ''; });
      row[subjectIdCol] = subjectId;
      if (classIdCol !== -1) row[classIdCol] = classId;
      row[subjectNameCol] = name;
      row[subjectCodeCol] = code;
      row[hoursCol] = hours;
      row[groupCol] = group;
      if (subjectGroupCol !== -1) row[subjectGroupCol] = subjectGroup;
      if (ability) {
        row[abilityTypeCol] = ability.curriculum_ability_type;
      }
      return row;
    }

    function getImportWeights(row, group, lineNum) {
      var hasAny = row.pre_mid_max !== '' || row.mid_max !== '' || row.post_mid_max !== '' || row.final_exam_max !== '';
      if (!hasAny) return null;
      var pre = parseInt(row.pre_mid_max, 10) || 0;
      var mid = parseInt(row.mid_max, 10) || 0;
      var post = parseInt(row.post_mid_max, 10) || 0;
      var finalExam = parseInt(row.final_exam_max, 10) || 0;
      if (pre + mid + post + finalExam !== 100) {
        warningMessages.push('แถวที่ ' + lineNum + ': ข้ามค่าน้ำหนักคะแนนเพราะรวมไม่เท่ากับ 100');
        return null;
      }
      return {
        coursework_max: pre + mid + post,
        final_max: finalExam,
        pre_mid_max: pre,
        mid_max: mid,
        post_mid_max: post,
        final_exam_max: finalExam
      };
    }

    function ensureSubjectWeights(subjectId, group, importWeights) {
      var values = importWeights || (DEFAULT_WEIGHTS[String(group)] || DEFAULT_WEIGHTS['1']);
      var existingWeight = weightsBySubjectId[subjectId];
      if (existingWeight) {
        if (!importWeights) return;
        weightsSheet.getRange(existingWeight.rowIndex, courseworkCol + 1).setValue(values.coursework_max);
        weightsSheet.getRange(existingWeight.rowIndex, finalMaxCol + 1).setValue(values.final_max);
        weightsSheet.getRange(existingWeight.rowIndex, preMidCol + 1).setValue(values.pre_mid_max);
        weightsSheet.getRange(existingWeight.rowIndex, midMaxCol + 1).setValue(values.mid_max);
        weightsSheet.getRange(existingWeight.rowIndex, postMidCol + 1).setValue(values.post_mid_max);
        weightsSheet.getRange(existingWeight.rowIndex, finalExamCol + 1).setValue(values.final_exam_max);
        return;
      }
      var weightRow = weightsHeaders.map(function() { return ''; });
      weightRow[weightsSubjectIdCol] = subjectId;
      weightRow[courseworkCol] = values.coursework_max;
      weightRow[finalMaxCol] = values.final_max;
      weightRow[preMidCol] = values.pre_mid_max;
      weightRow[midMaxCol] = values.mid_max;
      weightRow[postMidCol] = values.post_mid_max;
      weightRow[finalExamCol] = values.final_exam_max;
      weightsSheet.appendRow(weightRow);
      weightsBySubjectId[subjectId] = { rowIndex: weightsSheet.getLastRow(), row: weightRow };
    }

    function ensureImportClass(classId, level, section, lineNum) {
      classId = String(classId || '').trim();
      level = String(level || '').trim();
      section = String(section || '').trim();
      if (!classId && (!level || !section)) {
        warningMessages.push('แถวที่ ' + lineNum + ': ข้ามรายการเพราะไม่ได้ระบุชั้นเรียนหรือห้อง');
        return '';
      }
      if (!classId) {
        classId = generateClassId(level, section);
      }
      if (!classesById[classId]) {
        if (!level || !section) {
          warningMessages.push('แถวที่ ' + lineNum + ': ไม่พบ class_id และไม่มีระดับชั้น/ห้องให้สร้างอัตโนมัติ');
          return '';
        }
        var existingByLabel = classesByLevelSection[level + '|' + section];
        if (existingByLabel) {
          classesById[existingByLabel.class_id] = existingByLabel;
          return existingByLabel.class_id;
        }
        var newClass = {
          class_id: classId,
          level: level,
          section: section,
          homeroom_teacher_user_id: '',
          homeroom_teacher_user_ids: '[]'
        };
        dbInsert('Classes', newClass);
        classesById[classId] = newClass;
        classesByLevelSection[level + '|' + section] = newClass;
        appendAuditLog(session.user_id, 'Classes', classId, null, { imported: true, action: 'create_from_subject_import' });
      }
      return classId;
    }

    rows.forEach(function(row, idx) {
      var lineNum = idx + 1;
      var subjectId = (row.subject_id || '').trim();
      var classId = (row.class_id || '').trim();
      var classLevel = (row.class_level || row.level || '').trim();
      var classSection = (row.class_section || row.section || '').trim();
      var code = (row.subject_code || '').trim();
      var name = (row.subject_name || '').trim();
      var subjectGroup = (row.subject_group || '').trim();
      var hoursStr = (row.hours || '').trim();
      var hours = parseInt(hoursStr) || 0;
      var group = parseInt(row.weight_group, 10) || 1;
      var importWeights = getImportWeights(row, group, lineNum);
      var abilityType = String(row.curriculum_ability_type || '').trim();

      if (!name) {
        warningMessages.push('แถวที่ ' + lineNum + ': ข้ามรายการเพราะไม่ได้ระบุชื่อวิชา');
        return;
      }
      // Reject an incomplete P1–P3 row before ensureImportClass can create a class.
      var matchedClass = classesById[classId] || classesByLevelSection[classLevel + '|' + classSection];
      var targetLevel = matchedClass ? matchedClass.level : classLevel;
      var targetClassId = matchedClass ? matchedClass.class_id :
        (classId || (classLevel && classSection ? generateClassId(classLevel, classSection) : ''));
      var priorSubject = subjectId && subjectsById[subjectId];
      if (!priorSubject && code && targetClassId) priorSubject = subjectsByCodeAndClass[code + '|' + targetClassId];
      if (isCurriculumLevel_(targetLevel) && (!priorSubject || abilityType)) {
        try {
          validateSubjectAbility_(abilityType);
        } catch (err) {
          warningMessages.push('แถวที่ ' + lineNum + ': ข้ามรายการเพราะ' + err.message);
          return;
        }
      }
      classId = ensureImportClass(classId, classLevel, classSection, lineNum);
      if (!classId) {
        return;
      }

      if (group < 1) {
        group = 1;
      }

      var existing = null;
      if (subjectId && subjectsById[subjectId]) {
        existing = subjectsById[subjectId];
      } else if (!subjectId && code && subjectsByCodeAndClass[code + '|' + classId]) {
        existing = subjectsByCodeAndClass[code + '|' + classId];
        subjectId = String(existing.row[subjectIdCol] || '');
      }

      if (!subjectId) {
        subjectId = generateClassSubjectId(code, name, classId);
      }

      if (!existing && subjectsById[subjectId]) {
        existing = subjectsById[subjectId];
      }

      var cls = classesById[classId];
      var ability = null;
      if (cls && isCurriculumLevel_(cls.level) && (!existing || abilityType)) {
        try {
          ability = validateSubjectAbility_(abilityType);
        } catch (err) {
          warningMessages.push('แถวที่ ' + lineNum + ': ข้ามรายการเพราะ' + err.message);
          return;
        }
      }

      if (existing) {
        var oldValue = {
          subject_name: existing.row[subjectNameCol],
          class_id: classIdCol !== -1 ? existing.row[classIdCol] : '',
          subject_code: existing.row[subjectCodeCol],
          hours_per_year: existing.row[hoursCol],
          weight_group: existing.row[groupCol],
          subject_group: subjectGroupCol !== -1 ? existing.row[subjectGroupCol] : ''
        };
        if (classIdCol !== -1) subjectSheet.getRange(existing.rowIndex, classIdCol + 1).setValue(classId);
        subjectSheet.getRange(existing.rowIndex, subjectNameCol + 1).setValue(name);
        subjectSheet.getRange(existing.rowIndex, subjectCodeCol + 1).setValue(code);
        subjectSheet.getRange(existing.rowIndex, hoursCol + 1).setValue(hours);
        subjectSheet.getRange(existing.rowIndex, groupCol + 1).setValue(group);
        if (subjectGroupCol !== -1) subjectSheet.getRange(existing.rowIndex, subjectGroupCol + 1).setValue(subjectGroup);
        if (ability) {
          subjectSheet.getRange(existing.rowIndex, abilityTypeCol + 1).setValue(ability.curriculum_ability_type);
        }
        if (classIdCol !== -1) existing.row[classIdCol] = classId;
        existing.row[subjectNameCol] = name;
        existing.row[subjectCodeCol] = code;
        existing.row[hoursCol] = hours;
        existing.row[groupCol] = group;
        if (subjectGroupCol !== -1) existing.row[subjectGroupCol] = subjectGroup;
        if (ability) {
          existing.row[abilityTypeCol] = ability.curriculum_ability_type;
        }
        ensureSubjectWeights(subjectId, group, importWeights);
        updatedCount++;
        auditRows.push({ entity_id: subjectId, old_value: oldValue, new_value: { imported: true, action: 'update' } });
      } else {
        var newRow = makeSubjectRow(subjectId, classId, name, code, hours, group, subjectGroup, ability);
        subjectSheet.appendRow(newRow);
        subjectsById[subjectId] = { rowIndex: subjectSheet.getLastRow(), row: newRow };
        if (code) subjectsByCodeAndClass[code + '|' + classId] = subjectsById[subjectId];
        ensureSubjectWeights(subjectId, group, importWeights);
        createdCount++;
        auditRows.push({ entity_id: subjectId, old_value: null, new_value: { imported: true, action: 'create' } });
      }

      successCount++;
    });
  } finally {
    lock.releaseLock();
  }

  if (auditRows.length > 0) {
    appendAuditLog(session.user_id, 'SubjectsCSVImport', 'bulk', null, {
      rows_imported: successCount,
      created: createdCount,
      updated: updatedCount,
      subjects: auditRows
    });
  }

  return {
    ok: true,
    success_count: successCount,
    created_count: createdCount,
    updated_count: updatedCount,
    warnings: warningMessages
  };
}
