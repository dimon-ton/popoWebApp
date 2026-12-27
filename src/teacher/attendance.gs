// US-007: Attendance grid view and edit

var ATTENDANCE_STATUSES = ['/', 'ล', 'ข'];

function isPrimaryAttendanceLevel_(level) {
  return /^ป\.[1-6]$/.test(String(level || '').replace(/\s+/g, ''));
}

function resolveAttendanceTerm_(semester, academicYear, classLevel) {
  var school = getSchoolInfo() || {};
  var primary = isPrimaryAttendanceLevel_(classLevel);
  var term = primary ? String(semester || school.semester || '').trim() : String(school.semester || '').trim();
  var year = primary ? String(academicYear || school.academic_year || '').trim() : String(school.academic_year || '').trim();
  if (term !== '1' && term !== '2') throw new Error('ภาคเรียนต้องเป็น 1 หรือ 2');
  if (!/^\d{4}$/.test(year)) throw new Error('ปีการศึกษาไม่ถูกต้อง');
  if (primary && String(school.academic_year || '') && year !== String(school.academic_year)) {
    throw new Error('เลือกได้เฉพาะปีการศึกษาปัจจุบัน');
  }

  var configured = null;
  try {
    configured = dbGetAll('AcademicTerms').filter(function(row) {
      return String(row.semester) === term && String(row.academic_year) === year;
    })[0] || null;
  } catch (e) {}
  if (configured) {
    var startRaw = typeof normalizeSchoolDateValue === 'function' ? normalizeSchoolDateValue(configured.start_date) : configured.start_date;
    var endRaw = typeof normalizeSchoolDateValue === 'function' ? normalizeSchoolDateValue(configured.end_date) : configured.end_date;
    var start = parseISODate(startRaw);
    var end = parseISODate(endRaw);
    if (start && end && end.getTime() >= start.getTime()) {
      var cap = String(configured.required_attendance_days || '').trim();
      return {
        semester: term, academic_year: year, configured: true, legacy: false,
        start_date: start, end_date: end,
        required_days: cap === '' ? '' : Math.max(1, Math.min(Number(cap), 130))
      };
    }
  }

  // Backward compatibility is deliberately narrow: only the SchoolInfo current
  // term/year may use its legacy start date and day count.
  if (term === String(school.semester || '') && year === String(school.academic_year || '') && parseISODate(school.semester_start_date)) {
    var legacyDays = Math.max(1, Math.min(parseInt(school.required_attendance_days, 10) || 200, 260));
    return {
      semester: term, academic_year: year, configured: true, legacy: true,
      start_date: parseISODate(school.semester_start_date), end_date: null, required_days: legacyDays
    };
  }
  if (!primary) {
    var oldConfig = getAttendanceConfig();
    return {
      semester: term, academic_year: year, configured: true, legacy: true,
      start_date: oldConfig.start_date, end_date: null, required_days: oldConfig.required_days
    };
  }
  return { semester: term, academic_year: year, configured: false, legacy: false, start_date: null, end_date: null, required_days: '' };
}

function attendanceWeeksForTerm_(term, holidaySet) {
  if (!term || !term.configured || !term.start_date) return [];
  return buildAttendanceWeeks(term.start_date, term.required_days, holidaySet, term.end_date);
}

function subjectAttendanceWeeksForTerm_(term, holidaySet, schedule) {
  if (!term || !term.configured || !term.start_date) return [];
  return buildSubjectAttendanceSessions(term.start_date, term.required_days, holidaySet, schedule, term.end_date);
}

function normalizeAttendanceStatusForAudit_(value) {
  if (typeof reportNormalizeAttendanceStatus === 'function') return reportNormalizeAttendanceStatus(value);
  var status = String(value || '').trim();
  if (status === '✓' || status === '✔' || status === 'มา' || status === 'มาเรียน') return '/';
  if (status === 'ลา') return 'ล';
  if (status === 'ขาด') return 'ข';
  return status;
}

// Read-only inspector for historical attendance rows that do not match the
// active calendar/schedule or appear duplicated for the same student/date/period.
// Never mutates or deletes any database row.
function inspectSubjectAttendanceAnomalies_(allAttendance, subjectId, studentMap, matchedSessionSet, termRanges, academicYear) {
  var ranges = (termRanges || []).filter(function(r) { return r && r.start_date && r.end_date; });
  var yearText = String(academicYear || '').trim();
  var hasYearWindow = /^\d{4}$/.test(yearText);
  var ceYear = hasYearWindow ? (Number(yearText) > 2500 ? Number(yearText) - 543 : Number(yearText)) : 0;
  var windowStart = hasYearWindow ? ceYear + '-04-01' : '';
  var windowEnd = hasYearWindow ? (ceYear + 1) + '-04-30' : '';

  function inConfiguredRange(dateStr) {
    return ranges.some(function(r) { return dateStr >= r.start_date && dateStr <= r.end_date; });
  }
  function inScope(dateStr) {
    if (!dateStr) return false;
    if (inConfiguredRange(dateStr)) return true;
    if (!hasYearWindow) return true;
    return dateStr >= windowStart && dateStr <= windowEnd;
  }

  var occurrencesByKey = {};
  var unmatchedAll = [];
  var outsideCalendarCount = 0;
  var unscheduledPeriodCount = 0;
  var invalidPeriodCount = 0;

  (allAttendance || []).forEach(function(row) {
    if (String(row.subject_id) !== String(subjectId)) return;
    var sid = String(row.student_id || '');
    var student = studentMap && studentMap[sid];
    if (!student) return;
    var status = normalizeAttendanceStatusForAudit_(row.status);
    if (ATTENDANCE_STATUSES.indexOf(status) === -1) return;
    var dateStr = normalizeISODate(row.date);
    if (!dateStr) {
      var parsed = new Date(row.date);
      dateStr = parsed && !isNaN(parsed.getTime()) ? formatDateISO(parsed) : '';
    }
    var period = Number(row.period);
    var validPeriod = Number.isSafeInteger(period) && period >= 1;
    var sessionKey = dateStr + '|' + period;
    var matched = validPeriod && matchedSessionSet && !!matchedSessionSet[sessionKey];

    if (!matched && !inScope(dateStr)) return;

    var occKey = sid + '|' + dateStr + '|' + (validPeriod ? period : String(row.period || ''));
    if (!occurrencesByKey[occKey]) {
      occurrencesByKey[occKey] = {
        student_id: sid,
        full_name: student.full_name || sid,
        seq_no: student.seq_no,
        date: dateStr,
        period: validPeriod ? period : row.period,
        statuses: []
      };
    }
    occurrencesByKey[occKey].statuses.push(status);

    if (!matched) {
      var reason = !validPeriod ? 'invalid_period'
        : inConfiguredRange(dateStr) ? 'unscheduled_period'
        : 'outside_calendar';
      if (reason === 'invalid_period') invalidPeriodCount++;
      else if (reason === 'unscheduled_period') unscheduledPeriodCount++;
      else outsideCalendarCount++;
      unmatchedAll.push({
        student_id: sid,
        full_name: student.full_name || sid,
        seq_no: student.seq_no,
        date: dateStr,
        period: validPeriod ? period : String(row.period || ''),
        status: status,
        reason: reason
      });
    }
  });

  var duplicateAll = [];
  var duplicateExtraRows = 0;
  Object.keys(occurrencesByKey).forEach(function(key) {
    var entry = occurrencesByKey[key];
    if (entry.statuses.length > 1) {
      duplicateExtraRows += entry.statuses.length - 1;
      duplicateAll.push({
        student_id: entry.student_id,
        full_name: entry.full_name,
        seq_no: entry.seq_no,
        date: entry.date,
        period: entry.period,
        statuses: entry.statuses,
        count: entry.statuses.length
      });
    }
  });

  unmatchedAll.sort(function(a, b) {
    return String(a.date || '').localeCompare(String(b.date || '')) ||
      (Number(a.seq_no) - Number(b.seq_no)) ||
      (Number(a.period) - Number(b.period));
  });
  duplicateAll.sort(function(a, b) {
    return String(a.date || '').localeCompare(String(b.date || '')) ||
      (Number(a.seq_no) - Number(b.seq_no)) ||
      (Number(a.period) - Number(b.period));
  });

  return {
    unmatched_count: unmatchedAll.length,
    outside_calendar_count: outsideCalendarCount,
    unscheduled_period_count: unscheduledPeriodCount,
    invalid_period_count: invalidPeriodCount,
    duplicate_count: duplicateAll.length,
    duplicate_extra_rows: duplicateExtraRows,
    unmatched_items: unmatchedAll.slice(0, 50),
    duplicate_items: duplicateAll.slice(0, 50)
  };
}

// Returns attendance data for a given class/subject/week.
// week: 1–N integer. Week 1 starts on SchoolInfo.semester_start_date exactly.
// If no opening date is configured, the academic-year fallback starts on the
// first Monday on or after May 13.
//
// Returns:
//   { students, week, weekStart, sessions, attendance, subject_info, class_info, can_edit }
function getAttendanceData(token, class_id, subject_id, week, semester, academic_year) {
  if (typeof ensureAcademicTermsSchema_ === 'function') ensureAcademicTermsSchema_();
  var session = requireSession_(token);
  var access = requireSubjectAccess_(session, class_id, subject_id);
  var cls = access.class_info;
  var subj = access.subject_info;
  var can_edit = true;

  var weekNum = parseInt(week) || 1;
  if (weekNum < 1) weekNum = 1;
  var holidaySet = getHolidayDateSet();
  var term = resolveAttendanceTerm_(semester, academic_year, cls.level);
  var schedule = subjectScheduleRows_(class_id, subject_id, term);
  var calendarWeeks = attendanceWeeksForTerm_(term, holidaySet);
  var attendanceWeeks = subjectAttendanceWeeksForTerm_(term, holidaySet, schedule);
  var maxWeeks = Math.max(1, attendanceWeeks.length);
  if (weekNum > maxWeeks) weekNum = maxWeeks;
  var sessions = attendanceWeeks[weekNum - 1] || [];
  var weekDates = calendarWeeks[weekNum - 1] || [];
  var weekStart = weekDates[0] || term.start_date;

  // Get students ordered by seq_no
  var students = dbFind('Students', 'class_id', class_id);
  students.sort(function(a, b) { return Number(a.seq_no) - Number(b.seq_no); });

  // Get all attendance rows for this subject + date range
  var allAttendance = dbGetAll('Attendance');
  var sessionSet = {};
  sessions.forEach(function(item) { sessionSet[item.date + '|' + item.period] = true; });
  var yearSessionSet = {};
  attendanceWeeks.forEach(function(weekSessions) {
    weekSessions.forEach(function(item) { yearSessionSet[item.date + '|' + item.period] = true; });
  });
  var classStudentSet = {};
  var studentMap = {};
  students.forEach(function(student) {
    var sid = String(student.student_id);
    classStudentSet[sid] = true;
    studentMap[sid] = { seq_no: student.seq_no, full_name: student.full_name || sid };
  });

  // Build period-aware weekly lookup and full-year totals in one pass.
  // Deduplicate exact student/date/period duplicates in totals while surfacing
  // them in attendance_audit so no row is double-counted or silently deleted.
  var attMap = {};
  var yearlyMap = {};
  var seenYearlyKeys = {};
  allAttendance.forEach(function(row) {
    if (String(row.subject_id) !== String(subject_id) || !Number.isSafeInteger(Number(row.period)) || Number(row.period) < 1) return;
    var sid = String(row.student_id);
    if (!classStudentSet[sid]) return;
    var ds = normalizeISODate(row.date);
    var sessionKey = ds + '|' + Number(row.period);
    if (!yearSessionSet[sessionKey]) return;
    var s = String(row.status);
    if (ATTENDANCE_STATUSES.indexOf(s) === -1) return;
    var dedupeKey = sid + '|' + sessionKey;
    if (!seenYearlyKeys[dedupeKey]) {
      seenYearlyKeys[dedupeKey] = true;
      if (!yearlyMap[sid]) yearlyMap[sid] = { present: 0, leave: 0, absent: 0 };
      if (s === '/') yearlyMap[sid].present++;
      else if (s === 'ล') yearlyMap[sid].leave++;
      else if (s === 'ข') yearlyMap[sid].absent++;
    }
    if (sessionSet[sessionKey]) {
      if (!attMap[sid]) attMap[sid] = {};
      if (attMap[sid][sessionKey] === undefined) attMap[sid][sessionKey] = s;
    }
  });

  // Include both primary terms when inspecting anomalies so valid Term 2
  // records are not flagged as unmatched while viewing Term 1 (and vice versa).
  var auditSessionSet = {};
  Object.keys(yearSessionSet).forEach(function(key) { auditSessionSet[key] = true; });
  var auditTermRanges = [];
  if (term.configured && term.start_date && term.end_date) {
    auditTermRanges.push({
      semester: term.semester,
      start_date: formatDateISO(term.start_date),
      end_date: formatDateISO(term.end_date)
    });
  }
  if (isPrimaryAttendanceLevel_(cls.level)) {
    try {
      var otherSemester = term.semester === '1' ? '2' : '1';
      var otherTerm = resolveAttendanceTerm_(otherSemester, term.academic_year, cls.level);
      if (otherTerm && otherTerm.configured && otherTerm.start_date) {
        if (otherTerm.end_date) {
          auditTermRanges.push({
            semester: otherTerm.semester,
            start_date: formatDateISO(otherTerm.start_date),
            end_date: formatDateISO(otherTerm.end_date)
          });
        }
        var otherSchedule = subjectScheduleRows_(class_id, subject_id, otherTerm);
        subjectAttendanceWeeksForTerm_(otherTerm, holidaySet, otherSchedule).forEach(function(weekSessions) {
          weekSessions.forEach(function(item) { auditSessionSet[item.date + '|' + item.period] = true; });
        });
      }
    } catch (e) {}
  }
  var attendance_audit = inspectSubjectAttendanceAnomalies_(
    allAttendance, subject_id, studentMap, auditSessionSet, auditTermRanges, term.academic_year
  );

  return {
    students: students,
    week: weekNum,
    max_weeks: maxWeeks,
    required_attendance_days: term.required_days,
    weekStart: formatDateISO(weekStart),
    sessions: sessions,
    schedule_entries: normalizeScheduleEntries_(schedule),
    attendance: attMap,
    yearly: yearlyMap,
    attendance_audit: attendance_audit,
    subject_info: subj,
    class_info: withClassLabel(cls),
    can_edit: can_edit && term.configured,
    term_configured: term.configured,
    semester: term.semester,
    academic_year: term.academic_year,
    term_start_date: formatDateISO(term.start_date),
    term_end_date: formatDateISO(term.end_date),
    term_legacy: !!term.legacy
  };
}

// Save attendance for a week.
// cells: array of { student_id, date, period, status }
// status: '/' | 'ล' | 'ข' | ''
function serverSaveAttendance(token, class_id, subject_id, cells, semester, academic_year) {
  if (typeof ensureAcademicTermsSchema_ === 'function') ensureAcademicTermsSchema_();
  var session = getSession(token);
  if (!session) throw new Error('กรุณาเข้าสู่ระบบ');
  if (!Array.isArray(cells)) throw new Error('ข้อมูลการเข้าเรียนไม่ถูกต้อง');

  var access = requireSubjectAccess_(session, class_id, subject_id);
  var term = resolveAttendanceTerm_(semester, academic_year, access.class_info.level);
  if (!term.configured) throw new Error('ยังไม่ได้กำหนดปฏิทินภาคเรียนที่ ' + term.semester);
  var schedule = subjectScheduleRows_(class_id, subject_id, term);
  var allowedSessions = {};
  subjectAttendanceWeeksForTerm_(term, getHolidayDateSet(), schedule).forEach(function(weekSessions) {
    weekSessions.forEach(function(item) { allowedSessions[item.date + '|' + item.period] = true; });
  });

  var classStudentIds = {};
  dbFind('Students', 'class_id', class_id).forEach(function(student) {
    classStudentIds[String(student.student_id)] = true;
  });
  var invalidDates = [];
  var invalidStudents = [];
  var invalidStatuses = [];
  var invalidPeriods = [];
  var normalizedByKey = {};
  (cells || []).forEach(function(cell) {
    if (!cell || typeof cell !== 'object') throw new Error('ข้อมูลการเข้าเรียนไม่ถูกต้อง');
    var dateStr = normalizeISODate(cell.date);
    var period;
    try { period = schedulePeriod_(cell.period); } catch (e) { invalidPeriods.push(String(cell.period || '')); }
    if (!dateStr || (period && !allowedSessions[dateStr + '|' + period])) invalidDates.push(String(cell.date || ''));
    var studentId = String(cell.student_id || '');
    if (!classStudentIds[studentId]) invalidStudents.push(studentId);
    var status = String(cell.status || '');
    if (ATTENDANCE_STATUSES.indexOf(status) === -1 && status !== '') invalidStatuses.push(status);
    if (dateStr && period && allowedSessions[dateStr + '|' + period] && classStudentIds[studentId] &&
        (ATTENDANCE_STATUSES.indexOf(status) !== -1 || status === '')) {
      normalizedByKey[studentId + '|' + dateStr + '|' + period] = {
        student_id: studentId,
        date: dateStr,
        period: period,
        status: status
      };
    }
  });
  if (invalidPeriods.length > 0) throw new Error('คาบเรียนต้องเป็นจำนวนเต็มมากกว่า 0');
  if (invalidDates.length > 0) {
    throw new Error('วันหรือคาบเรียนไม่ตรงกับตารางเรียนของวิชานี้: ' + invalidDates.join(', '));
  }
  if (invalidStudents.length > 0) throw new Error('พบนักเรียนที่ไม่ได้อยู่ในชั้นเรียนนี้');
  if (invalidStatuses.length > 0) throw new Error('พบสถานะการเข้าเรียนที่ไม่ถูกต้อง');

  var normalizedCells = Object.keys(normalizedByKey).map(function(key) { return normalizedByKey[key]; });
  if (!normalizedCells.length) return { ok: true, saved: 0 };

  var lock = LockService.getDocumentLock() || LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('ไม่สามารถบันทึกได้ กรุณาลองใหม่');
  try {
    var liveAccess = requireSubjectAccess_(session, class_id, subject_id);
    var liveTerm = resolveAttendanceTerm_(term.semester, term.academic_year, liveAccess.class_info.level);
    if (!liveTerm.configured) throw new Error('ยังไม่ได้กำหนดปฏิทินภาคเรียนที่ ' + liveTerm.semester);
    var liveSessions = {};
    subjectAttendanceWeeksForTerm_(liveTerm, getHolidayDateSet(),
      subjectScheduleRows_(class_id, subject_id, liveTerm)).forEach(function(weekSessions) {
        weekSessions.forEach(function(item) { liveSessions[item.date + '|' + item.period] = true; });
      });
    normalizedCells.forEach(function(cell) {
      if (!liveSessions[cell.date + '|' + cell.period]) throw new Error('วันหรือคาบเรียนไม่ตรงกับตารางเรียนของวิชานี้');
    });
    var sheet = getSheet('Attendance');
    var data = sheet.getDataRange().getValues();
    var headers = data[0];
    var sidCol = headers.indexOf('student_id');
    var subjCol = headers.indexOf('subject_id');
    var dateCol = headers.indexOf('date');
    var periodCol = headers.indexOf('period');
    var statusCol = headers.indexOf('status');
    var updByCol = headers.indexOf('updated_by');
    var updAtCol = headers.indexOf('updated_at');
    var idCol = headers.indexOf('attendance_id');

    var now = new Date().toISOString();
    var existingByKey = {};
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][subjCol]) !== String(subject_id)) continue;
      var existingDate = normalizeISODate(data[i][dateCol]);
      existingByKey[String(data[i][sidCol]) + '|' + existingDate + '|' + Number(data[i][periodCol])] = i;
    }

    var modifiedRows = {};
    var appendedRows = [];
    normalizedCells.forEach(function(cell) {
      var key = cell.student_id + '|' + cell.date + '|' + cell.period;
      var existingIndex = existingByKey[key];
      if (existingIndex !== undefined) {
        data[existingIndex][statusCol] = cell.status;
        data[existingIndex][updByCol] = session.user_id;
        data[existingIndex][updAtCol] = now;
        modifiedRows[existingIndex] = data[existingIndex];
      } else if (cell.status !== '') {
        var newId = generateId('att');
        var newRow = headers.map(function(h) { return ''; });
        newRow[idCol] = newId;
        newRow[sidCol] = cell.student_id;
        newRow[subjCol] = subject_id;
        newRow[dateCol] = cell.date;
        newRow[periodCol] = cell.period;
        newRow[statusCol] = cell.status;
        newRow[updByCol] = session.user_id;
        newRow[updAtCol] = now;
        appendedRows.push(newRow);
      }
    });

    var modifiedIndexes = Object.keys(modifiedRows).map(function(index) { return Number(index); });
    modifiedIndexes.sort(function(a, b) { return a - b; });
    var runStart = null;
    var runRows = [];
    function flushModifiedRun() {
      if (runStart === null || !runRows.length) return;
      sheet.getRange(runStart + 1, 1, runRows.length, headers.length).setValues(runRows);
      runStart = null;
      runRows = [];
    }
    modifiedIndexes.forEach(function(index) {
      if (runStart === null) {
        runStart = index;
      } else if (index !== runStart + runRows.length) {
        flushModifiedRun();
        runStart = index;
      }
      runRows.push(modifiedRows[index]);
    });
    flushModifiedRun();

    if (appendedRows.length) {
      var appendStart = sheet.getLastRow() + 1;
      sheet.getRange(appendStart, dateCol + 1, appendedRows.length, 1).setNumberFormat('@');
      sheet.getRange(appendStart, 1, appendedRows.length, headers.length).setValues(appendedRows);
    }
  } finally {
    lock.releaseLock();
  }

  appendAuditLog(session.user_id, 'Attendance', subject_id, null,
    { class_id: class_id, subject_id: subject_id, semester: term.semester,
      academic_year: term.academic_year, cells_saved: normalizedCells.length });

  return { ok: true, saved: normalizedCells.length };
}

// Mark every blank scheduled period in the current semester as present.
// Existing present, leave, and absent values are never overwritten.
function serverMarkSemesterPresent(token, class_id, subject_id, semester, academic_year) {
  if (typeof ensureAcademicTermsSchema_ === 'function') ensureAcademicTermsSchema_();
  var session = requireSession_(token);
  var access = requireSubjectAccess_(session, class_id, subject_id);
  var requestedTerm = resolveAttendanceTerm_(semester, academic_year, access.class_info.level);
  if (!requestedTerm.configured) throw new Error('ยังไม่ได้กำหนดปฏิทินภาคเรียนที่ ' + requestedTerm.semester);
  var holidaySet = getHolidayDateSet();
  var lock = LockService.getDocumentLock() || LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('ไม่สามารถบันทึกได้ กรุณาลองใหม่');

  var result;
  try {
    var liveAccess = requireSubjectAccess_(session, class_id, subject_id);
    var term = resolveAttendanceTerm_(requestedTerm.semester, requestedTerm.academic_year, liveAccess.class_info.level);
    if (!term.configured) throw new Error('ยังไม่ได้กำหนดปฏิทินภาคเรียนที่ ' + term.semester);
    var schedule = subjectScheduleRows_(class_id, subject_id, term);
    var sessions = [];
    subjectAttendanceWeeksForTerm_(term, holidaySet, schedule)
      .forEach(function(weekSessions) {
        weekSessions.forEach(function(item) { sessions.push(item); });
      });
    var students = dbFind('Students', 'class_id', class_id);
    if (!sessions.length || !students.length) {
      return { ok: true, saved: 0, sessions: sessions.length, students: students.length };
    }

    var sheet = getSheet('Attendance');
    var data = sheet.getDataRange().getValues();
    var headers = data[0];
    var sidCol = headers.indexOf('student_id');
    var subjCol = headers.indexOf('subject_id');
    var dateCol = headers.indexOf('date');
    var periodCol = headers.indexOf('period');
    var statusCol = headers.indexOf('status');
    var updByCol = headers.indexOf('updated_by');
    var updAtCol = headers.indexOf('updated_at');
    var idCol = headers.indexOf('attendance_id');
    if ([sidCol, subjCol, dateCol, periodCol, statusCol, updByCol, updAtCol, idCol].some(function(col) { return col < 0; })) {
      throw new Error('โครงสร้างตาราง Attendance ไม่ถูกต้อง');
    }

    var existingByKey = {};
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][subjCol]) !== String(subject_id)) continue;
      var existingDate = normalizeISODate(data[i][dateCol]);
      existingByKey[String(data[i][sidCol]) + '|' + existingDate + '|' + Number(data[i][periodCol])] = i;
    }

    var now = new Date().toISOString();
    var modifiedRows = {};
    var appendedRows = [];
    students.forEach(function(student) {
      sessions.forEach(function(item) {
        var key = String(student.student_id) + '|' + item.date + '|' + item.period;
        var existingIndex = existingByKey[key];
        if (existingIndex !== undefined) {
          if (String(data[existingIndex][statusCol] || '').trim() !== '') return;
          data[existingIndex][statusCol] = '/';
          data[existingIndex][updByCol] = session.user_id;
          data[existingIndex][updAtCol] = now;
          modifiedRows[existingIndex] = data[existingIndex];
          return;
        }
        var newRow = headers.map(function() { return ''; });
        newRow[idCol] = generateId('att');
        newRow[sidCol] = student.student_id;
        newRow[subjCol] = subject_id;
        newRow[dateCol] = item.date;
        newRow[periodCol] = item.period;
        newRow[statusCol] = '/';
        newRow[updByCol] = session.user_id;
        newRow[updAtCol] = now;
        appendedRows.push(newRow);
      });
    });

    var modifiedIndexes = Object.keys(modifiedRows).map(function(index) { return Number(index); })
      .sort(function(a, b) { return a - b; });
    var runStart = null;
    var runRows = [];
    function flushModifiedRun() {
      if (runStart === null || !runRows.length) return;
      sheet.getRange(runStart + 1, 1, runRows.length, headers.length).setValues(runRows);
      runStart = null;
      runRows = [];
    }
    modifiedIndexes.forEach(function(index) {
      if (runStart === null) {
        runStart = index;
      } else if (index !== runStart + runRows.length) {
        flushModifiedRun();
        runStart = index;
      }
      runRows.push(modifiedRows[index]);
    });
    flushModifiedRun();

    if (appendedRows.length) {
      var appendStart = sheet.getLastRow() + 1;
      sheet.getRange(appendStart, dateCol + 1, appendedRows.length, 1).setNumberFormat('@');
      sheet.getRange(appendStart, 1, appendedRows.length, headers.length).setValues(appendedRows);
    }
    result = {
      ok: true,
      saved: modifiedIndexes.length + appendedRows.length,
      sessions: sessions.length,
      students: students.length
    };
  } finally {
    lock.releaseLock();
  }

  appendAuditLog(session.user_id, 'Attendance', subject_id, null, {
    action: 'mark_semester_present', class_id: class_id, subject_id: subject_id,
    semester: requestedTerm.semester, academic_year: requestedTerm.academic_year,
    cells_saved: result.saved, sessions: result.sessions, students: result.students
  });
  return result;
}

// Returns the first Monday of the academic year based on SchoolInfo.academic_year
// academic_year format: "2567" (Thai year) or "2024"
// Thai academic year starts in mid-May; we use May 13 as the anchor
function getAttendanceConfig() {
  try {
    var row = getSchoolInfo();
    var configuredStart = parseISODate(row.semester_start_date);
    var requiredDays = parseInt(row.required_attendance_days, 10) || 200;
    if (configuredStart) return { start_date: configuredStart, required_days: requiredDays };
    if (row.academic_year) {
      var year = parseInt(String(row.academic_year));
      // Convert Thai year to CE year if needed
      if (year > 2500) year = year - 543;
      // Find the first Monday on or after May 13 of this year
      var anchor = new Date(year, 4, 13); // May 13
      var day = anchor.getDay(); // 0=Sun, 1=Mon
      var daysToMon = day === 0 ? 1 : (day === 1 ? 0 : (8 - day));
      anchor.setDate(anchor.getDate() + daysToMon);
      return { start_date: anchor, required_days: requiredDays };
    }
  } catch (e) {}
  return { start_date: new Date(2024, 4, 13), required_days: 200 };
}

function parseISODate(value) {
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }
  var s = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  var parts = s.split('-');
  var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (isNaN(d.getTime()) ||
      d.getFullYear() !== Number(parts[0]) ||
      d.getMonth() !== Number(parts[1]) - 1 ||
      d.getDate() !== Number(parts[2])) return null;
  return d;
}

function normalizeISODate(value) {
  var date = parseISODate(value);
  return date ? formatDateISO(date) : '';
}

function buildAttendanceDates(startDate, requiredDays) {
  var dates = [];
  buildAttendanceWeeks(startDate, requiredDays, getHolidayDateSet()).forEach(function(weekDates) {
    weekDates.forEach(function(date) {
      dates.push(date);
    });
  });
  return dates;
}

// Week 1 begins on the semester opening date and contains weekdays through
// Friday. Every following week contains Monday through Friday. Saturdays and
// Sundays are excluded. The last week may be shorter when requiredDays is reached.
function buildAttendanceWeeks(startDate, requiredDays, holidaySet, endDate) {
  var weeks = [];
  var dates = [];
  var cursor = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  var parsedLimit = parseInt(requiredDays, 10);
  var hasEnd = endDate && !isNaN(endDate.getTime());
  var limit = Number.isSafeInteger(parsedLimit) && parsedLimit > 0
    ? Math.max(1, Math.min(parsedLimit, 260))
    : (hasEnd ? 260 : 200);
  var total = 0;
  holidaySet = holidaySet || {};

  while (total < limit && (!hasEnd || cursor.getTime() <= endDate.getTime())) {
    var day = cursor.getDay();
    var iso = formatDateISO(cursor);
    if (day !== 0 && day !== 6 && !holidaySet[iso]) {
      dates.push(new Date(cursor.getTime()));
      total++;
    }
    var isEndOfWeek = day === 0;
    cursor.setDate(cursor.getDate() + 1);
    if ((isEndOfWeek || total === limit || (hasEnd && cursor.getTime() > endDate.getTime())) && dates.length > 0) {
      weeks.push(dates);
      dates = [];
    }
  }
  return weeks;
}

// Format a Date as YYYY-MM-DD
function formatDateISO(dt) {
  if (!dt || isNaN(dt.getTime())) return '';
  var y = dt.getFullYear();
  var m = String(dt.getMonth() + 1).padStart(2, '0');
  var d = String(dt.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + d;
}
